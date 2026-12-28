import { DOMParser, Fragment, type Node, type Schema } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { layoutModes, type LayoutMode } from '../../packages/shared/notebookAI.ts'
import { renderNote } from './noteMarkdown.ts'

type Line = { node: Node; locked: boolean }
type Style = { kind?: string; bold?: string }
const kinds = ['h1', 'h2', 'h3', 'paragraph', 'bullet', 'ordered', 'row']

// Only plain text blocks can be split. Keep other blocks intact, including their IDs.
function sourceLines(content: Fragment) {
  const lines: Line[] = []
  content.forEach(node => {
    if (!['paragraph', 'heading'].includes(node.type.name) || node.attrs.anchor ||
        node.content.content.some(n => !n.isText && n.type.name !== 'hardBreak')) {
      lines.push({ node, locked: true })
      return
    }
    let start = 0
    node.forEach((child, offset) => {
      if (child.type.name !== 'hardBreak') return
      lines.push({ node: node.cut(start, offset), locked: false })
      start = offset + child.nodeSize
    })
    lines.push({ node: node.cut(start), locked: false })
  })
  return lines
}

export function layoutTarget({ doc, selection }: EditorState) {
  const { empty, $from, $to } = selection
  const from = empty ? 0 : selection.from
  const to = empty ? doc.content.size : selection.to
  const nested = !empty && ($from.depth > 1 || $to.depth > 1)
  const content = doc.slice(from, to, true).content
  const lines = sourceLines(content)
  const text = doc.textBetween(from, to, '\n', node => node.type.name === 'hardBreak' ? '\n' : '')
  const plain = lines.map(l => l.locked ? '〔保留块〕' : l.node.textContent.replace(/\n/g, ' ')).join('\n')
  // A partial anchored paragraph cannot be split without duplicating its anchor.
  const splitAnchor = !empty && ($from.parent.attrs.anchor && $from.parentOffset > 0 ||
    $to.parent.attrs.anchor && $to.parentOffset < $to.parent.content.size)
  const strict = !nested && !splitAnchor && lines.some(l => !l.locked && l.node.textContent.trim())
  let replace = !nested
  content.descendants(node => {
    if (node.attrs.anchor || node.isAtom && !node.isText && node.type.name !== 'hardBreak' ||
        ['taskItem', 'columns', 'codeBlock'].includes(node.type.name) ||
        node.marks.some(m => m.type.name === 'annotation' || m.type.name === 'link')) replace = false
    return replace
  })
  const start = !empty && $from.depth === 1 && !$from.parentOffset ? $from.before() : from
  const end = !empty && $to.depth === 1 && $to.parentOffset === $to.parent.content.size ? $to.after() : to
  const after = !empty && $to.depth ? $to.after(1) : to
  return { doc, content, text, plain, lines, strict, replace, start, end, after, scope: empty ? '全文' : '选中文字' }
}
export type LayoutTarget = ReturnType<typeof layoutTarget>

function styles(raw: string, lines: Line[]) {
  const invalid = Error('无法识别排版方案，请重新生成。')
  let entries
  try {
    entries = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''))
  } catch { throw invalid }
  if (!Array.isArray(entries) || entries.length > lines.length) throw invalid
  const plan = new Map<number, Style>()
  for (const entry of entries) {
    const { line, kind, bold } = entry ?? {}
    if (!Number.isInteger(line) || !lines[line - 1] || plan.has(line - 1) ||
        Object.keys(entry).some(k => !['line', 'kind', 'bold'].includes(k)) ||
        (kind !== undefined && !kinds.includes(kind)) || (bold !== undefined && typeof bold !== 'string') ||
        (!kind && !bold)) throw invalid
    plan.set(line - 1, { kind, bold })
  }
  return plan
}

function emphasize(schema: Schema, node: Node, phrase?: string) {
  if (!phrase) return node.content
  const at = node.textContent.indexOf(phrase)
  if (at < 0) return node.content
  const end = at + phrase.length
  const bold = schema.mark('bold')
  const marked = node.content.cut(at, end).content.map(n => n.mark(bold.addToSet(n.marks)))
  return node.content.cut(0, at).append(Fragment.from(marked)).append(node.content.cut(end))
}

function table(schema: Schema, rows: Node[]) {
  if (rows.length < 2) return
  let width = 0
  const result: Node[] = []
  for (const row of rows) {
    // Include the separator in the preceding cell so even spaces and tabs survive.
    const text = row.textContent
    const ends = Array.from(text.matchAll(text.includes('\t') ? /\t/g : / {2,}/g), m => m.index + m[0].length)
    if (!ends.length || ends.length > 31 || width && width !== ends.length) return
    width = ends.length
    const cells = [...ends, text.length].map((end, i) => schema.node(result.length ? 'tableCell' : 'tableHeader', null,
      schema.node('paragraph', null, row.content.cut(ends[i - 1] ?? 0, end))))
    result.push(schema.node('tableRow', null, cells))
  }
  return schema.node('table', null, result)
}

function formatOnly(target: LayoutTarget, raw: string) {
  if (!target.strict) throw Error('请选择普通段落或标题。')
  const schema = target.doc.type.schema
  const plan = styles(raw, target.lines)
  const blocks: Node[] = []
  let group: Node[] = []
  let kind = ''
  function flush() {
    if (!group.length) return
    if (kind === 'row') {
      const grid = table(schema, group)
      if (grid) blocks.push(grid)
      else blocks.push(...group)
    } else {
      blocks.push(schema.node(kind === 'ordered' ? 'orderedList' : 'bulletList', null,
        group.map(p => schema.node('listItem', null, p))))
    }
    group = []
  }
  target.lines.forEach(({ node, locked }, i) => {
    const style = plan.get(i)
    const next = locked || !node.textContent ? '' : style?.kind ?? ''
    if (kind !== next) flush()
    kind = next
    if (locked) {
      blocks.push(node)
      return
    }
    if (!node.textContent) return // Native blocks already provide paragraph spacing.
    const content = emphasize(schema, node, style?.bold)
    if (kind.startsWith('h')) blocks.push(schema.node('heading', { ...node.attrs, level: Number(kind[1]) }, content))
    else if (!kind) blocks.push(node.copy(content))
    else {
      const paragraph = schema.node('paragraph', node.attrs, content)
      if (kind === 'paragraph') blocks.push(paragraph)
      else group.push(paragraph)
    }
  })
  flush()
  const result = Fragment.from(blocks)
  if (result.textBetween(0, result.size, '', '') !== target.content.textBetween(0, target.content.size, '', ''))
    throw Error('排版结果与原文不一致，已停止应用。')
  return result
}

export function layoutResult(target: LayoutTarget, mode: LayoutMode, raw: string) {
  if (mode === layoutModes[0]) return formatOnly(target, raw)
  const root = document.createElement('div')
  const source = raw.trim().replace(/^\x60{3}(?:markdown|md)\s*\n([\s\S]*?)\n\x60{3}$/i, '$1')
  root.innerHTML = renderNote(source)
  for (const quote of root.querySelectorAll('blockquote')) {
    const aside = document.createElement('aside')
    aside.dataset.callout = 'Note'
    aside.append(...quote.childNodes)
    quote.replaceWith(aside)
  }
  const doc = DOMParser.fromSchema(target.doc.type.schema).parse(root)
  if (!doc.textContent.trim()) throw Error('排版结果为空，请重新生成。')
  doc.check()
  return doc.content
}

export function layoutTransaction(state: EditorState, target: LayoutTarget, mode: LayoutMode, result: Fragment, replace: boolean) {
  const strict = mode === layoutModes[0]
  if (state.doc !== target.doc || (strict ? !target.strict || !replace : replace && !target.replace))
    throw Error('无法应用排版，请重新选择原文。')
  const tr = closeHistory(state.tr).setMeta('notebookAI', true)
  const { start, end, after } = target
  if (!replace) tr.insert(after, result)
  else if (result.childCount === 1 && result.firstChild?.type.name === 'paragraph' &&
      state.doc.resolve(start).sameParent(state.doc.resolve(end)) && state.doc.resolve(start).parent.isTextblock)
    tr.replaceWith(start, end, result.firstChild.content)
  else tr.replaceWith(start, end, result)
  if (strict) {
    if (tr.doc.textContent !== target.doc.textContent) throw Error('原文校验失败，已停止应用。')
    tr.setMeta('preserveNotebookText', true).setMeta('preventAutolink', true)
  }
  return tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(replace ? end : after)), -1)).scrollIntoView()
}
