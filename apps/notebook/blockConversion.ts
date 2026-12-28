import type { JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node, type Schema } from '@tiptap/pm/model'
import { Selection, type EditorState, type NodeSelection } from '@tiptap/pm/state'
import { markdownTable } from './markdownTable.ts'

export type BlockTarget = Pick<NodeSelection, 'from' | 'node'>
export type BlockChoice = { text: string; accept: (nodes: JSONContent[]) => boolean }

const lists: Record<string, string> = { task: 'taskList', bullet: 'bulletList', number: 'orderedList' }

export function blockType(selection: NodeSelection) {
  const { node, $from } = selection
  if (node.type.name === 'heading') return 'h' + node.attrs.level
  const name = $from.parent.type.isInGroup('list') ? $from.parent.type.name : node.type.name
  return Object.keys(lists).find(key => lists[key] === name) ?? ({
    blockquote: 'quote', codeBlock: 'code', horizontalRule: 'line', photo: 'image',
  } as Record<string, string>)[name] ?? name
}

export function sourceText(node: Node): string {
  if (node.isText) return node.text!
  if (node.type.name === 'hardBreak') return '\n'
  if (node.isLeaf) return node.attrs.source ?? node.attrs.caption ?? node.attrs.name ?? ''
  const separator = node.inlineContent ? '' : node.type.name === 'tableRow' ? '\t' : '\n'
  return node.children.map(sourceText).join(separator)
}

// Remove only the outer container. Nested lists, media and tables remain intact.
function contents(schema: Schema, node: Node): Node[] {
  switch (node.type.name) {
    case 'details': {
      const [title, body] = node.children
      const blocks = body.children
      if (!title.content.size) return [...blocks]
      const summary = schema.node('paragraph', null, title.content)
      return blocks.length === 1 && empty(blocks[0]) ? [summary] : [summary, ...blocks]
    }
    case 'listItem': case 'taskItem': case 'blockquote': case 'callout':
      return [...node.children]
    case 'columns': return node.children.flatMap(column => column.children)
    default: return [node]
  }
}

const empty = (n: Node) => n.isTextblock && !n.content.size
const sourceBlock = (n: Node) => n.type.name === 'mermaid' || n.type.name === 'blockMath'

// Dialog-based conversions replace only the first editable line of a container.
export function editableSource(node: Node) {
  const first = contents(node.type.schema, node)[0]
  return first.isTextblock || sourceBlock(first) ? sourceText(first) : ''
}

function tableLines(table: Node) {
  return table.children.flatMap(row => {
    const cells = row.children.map(cell => cell.children.filter(n => !empty(n)))
    if (!cells.every(cell => cell.length <= 1 && (!cell.length || cell[0].type.name === 'paragraph')))
      return cells.flat()
    while (cells.length && !cells.at(-1)!.length) cells.pop()
    if (!cells.length) return []
    const schema = table.type.schema
    const content = cells.flatMap((cell, i) => [...(i ? [schema.text('\t')] : []), ...cell[0]?.children ?? []])
    return [schema.node('paragraph', null, content)]
  })
}

function converted(schema: Schema, node: Node, action: string, chosen?: JSONContent[]): Node[] {
  const blocks = contents(schema, node)
  const [first, ...rest] = blocks
  const paragraph = () => schema.node('paragraph')
  if (chosen) {
    const result = chosen.map(json => {
      const target = schema.nodeFromJSON(json)
      return target.isInline ? schema.node('paragraph', null, target) : target
    })
    // A picked file or reference has no text field. Keep the previous content below it.
    if (action === 'page') return result
    if (['image', 'attachment', 'card', 'whiteboard', 'syncBlock'].includes(action))
      return empty(first) && !rest.length ? result : [...result, ...blocks]
    return first.isTextblock || sourceBlock(first) ? [...result, ...rest] : [...result, ...blocks]
  }
  if (action === 'quote') return [schema.node('blockquote', null, blocks)]
  if (action.startsWith('callout:')) return [schema.node('callout', { name: action.slice(8) }, blocks)]
  if (action === 'details') {
    const title = ['paragraph', 'heading'].includes(first.type.name)
    const body = title ? rest : blocks
    return [schema.node('details', { open: true }, [
      schema.node('detailsSummary', null, title ? first.content : undefined),
      schema.node('detailsContent', null, body.length ? body : [paragraph()]),
    ])]
  }
  if (action === 'columns') return [schema.node('columns', null, [
    schema.node('column', null, first), schema.node('column', null, rest.length ? rest : [paragraph()]),
  ])]
  if (action === 'line') return [schema.node('horizontalRule'), ...blocks.filter(n => !empty(n))]
  if (action === 'table') {
    const parsed = blocks.length === 1 && first.isTextblock && markdownTable(schema, sourceText(first))
    if (parsed) return [parsed]
    const row = (content: Node[], header: boolean) => schema.node('tableRow', null,
      [content, [paragraph()], [paragraph()]].map(cell => schema.node(header ? 'tableHeader' : 'tableCell', null, cell)))
    return [schema.node('table', null, [row(blocks, true), row([paragraph()], false), row([paragraph()], false)])]
  }
  const asParagraph = (n: Node) => {
    if (sourceBlock(n)) return schema.node('paragraph', null, n.attrs.source ? schema.text(n.attrs.source) : undefined)
    if (n.isTextblock) return schema.node('paragraph', n.attrs, n.content)
    return n
  }
  if (lists[action]) {
    const start = asParagraph(first)
    const body = start.isTextblock ? [start, ...rest] : [paragraph(), ...blocks]
    const item = schema.node(action === 'task' ? 'taskItem' : 'listItem', null, body)
    return [schema.node(lists[action], null, item)]
  }
  const lines = blocks.flatMap(block => block.type.name === 'table' ? tableLines(block) : [block])
  if (action === 'code') {
    const code: Node[] = []
    const extras: Node[] = []
    for (const line of lines) {
      if (sourceBlock(line)) {
        if (code.length) code.push(schema.text('\n'))
        if (line.attrs.source) code.push(schema.text(line.attrs.source))
      } else if (line.isTextblock && line.children.every(child => child.isText || child.type.name === 'hardBreak')) {
        if (code.length) code.push(schema.text('\n'))
        for (const child of line.children)
          code.push(child.isText ? child.mark(schema.nodes.codeBlock.allowedMarks(child.marks)) : schema.text('\n'))
      } else extras.push(line)
    }
    return [schema.node('codeBlock', { language: first.type.name === 'mermaid' ? 'mermaid' : null }, code), ...extras]
  }
  if (action !== 'paragraph' && !/^h[123]$/.test(action)) return []
  const text = lines.map(asParagraph)
  if (!text[0]?.isTextblock) text.unshift(paragraph())
  if (action !== 'paragraph') text[0] = schema.node('heading', { ...text[0].attrs, level: Number(action[1]) }, text[0].content)
  return text
}

export function convertBlock(state: EditorState, target: BlockTarget, action: string, chosen?: JSONContent[]) {
  const { from, node } = target
  if (from >= state.doc.content.size || state.doc.nodeAt(from) !== node) return
  const $from = state.doc.resolve(from)
  let start = from
  let end = from + node.nodeSize
  const result = converted(state.schema, node, action, chosen)
  if (!result.length) return
  const first = result[0]
  const indent = node.attrs.blockIndent || node.attrs.bulletIndent
  const changes: Record<string, unknown> = {}
  if (indent && 'blockIndent' in first.attrs) changes.blockIndent = indent
  if (node.attrs.anchor && 'anchor' in first.attrs && !first.attrs.anchor) {
    let retained = false
    Fragment.from(result).descendants(child => {
      if (child.attrs.anchor === node.attrs.anchor) retained = true
      return !retained && !child.isTextblock
    })
    if (!retained) changes.anchor = node.attrs.anchor
  }
  if (Object.keys(changes).length)
    result[0] = first.type.createChecked({ ...first.attrs, ...changes }, first.content, first.marks)

  // Split a list around the selected item in the same undo step, including nested lists.
  let cursor = start
  const list = $from.parent
  if (list.type.isInGroup('list')) {
    const index = $from.index()
    start = $from.before()
    end = $from.after()
    cursor = start
    if (index) {
      const before = list.copy(Fragment.from(list.children.slice(0, index)))
      result.unshift(before)
      cursor += before.nodeSize
    }
    if (index + 1 < list.childCount) {
      const attrs = { ...list.attrs }
      if (index) attrs.anchor = null
      if (list.type.name === 'orderedList') attrs.start = (attrs.start ?? 1) + index + 1
      result.push(list.type.createChecked(attrs, list.children.slice(index + 1)))
    }
  }
  const parent = state.doc.resolve(start)
  if (!parent.parent.canReplace(parent.index(), parent.index() + 1, Fragment.from(result))) return
  const tr = closeHistory(state.tr).replaceWith(start, end, result)
  return tr.setSelection(Selection.near(tr.doc.resolve(cursor + (first.isLeaf ? 0 : 1)))).scrollIntoView()
}
