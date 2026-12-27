import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import { markdownTable } from './markdownTable.ts'

export function writingTarget({ doc, selection }: EditorState, action: string) {
  const { $from, $to, empty } = selection
  const continuation = action === '继续写作'
  const from = empty && $from.parent.isTextblock ? $from.start() : selection.from
  const to = empty && $to.parent.isTextblock && !continuation ? $to.end() : selection.to
  let text = doc.textBetween(from, to, '\n', node => node.type.name === 'hardBreak' ? '\n' : '')
  if (continuation && empty && !text.trim()) text = doc.textBetween(Math.max(0, from - 1800), from, '\n')
  // A plain-text rewrite must never erase an embedded block or merge different columns.
  const table = action === '转为表格'
  let replace = !continuation && !!text.trim() && (table || $from.sameParent($to) && $from.parent.isTextblock ||
    $from.depth <= 1 && $to.depth <= 1)
  if (replace) doc.nodesBetween(from, to, node => {
    if (table) {
      if (node.type.name === 'table' || node.isAtom && !node.isText && node.type.name !== 'hardBreak') replace = false
    } else if (node.isBlock && !node.isTextblock) replace = false
    return replace
  })
  const after = $to.parent.isTextblock ? $to.after() : selection.to
  return { doc, from, to, after, text, replace, scope: empty ? (continuation ? '光标前文' : '当前段落') : '选中文字' }
}

export function writingTransaction(state: EditorState, target: ReturnType<typeof writingTarget>,
  action: string, output: string, replace: boolean) {
  const { doc, from, to, after } = target
  if (state.doc !== doc || (replace && !target.replace)) throw Error('笔记内容已变化，请重新生成。')
  const tr = closeHistory(state.tr).setMeta('notebookAI', true)
  const { schema } = state
  const lines = output.split(/\r?\n/)
  const paragraph = (s: string) => schema.nodes.paragraph.create(null, s ? schema.text(s) : null)
  let end = after
  if (action === '生成 Frontmatter') {
    end = 0
    tr.insert(0, schema.nodes.codeBlock.create({ language: 'yaml' }, schema.text(output)))
  } else if (action === '转为表格') {
    const table = markdownTable(schema, output)
    if (!table) throw Error('无法识别表格，请检查表头、分隔行和每行的列数，或重新生成。')
    if (replace) {
      const left = doc.resolve(from), right = doc.resolve(to)
      const range = left.blockRange(right, parent => !!parent.type.contentMatch.matchType(table.type))!
      // Include fully selected wrappers, but keep a single-column selection inside its column.
      let start = from
      end = to
      for (let d = left.depth; d > range.depth && start === left.start(d); d--) start = left.before(d)
      for (let d = right.depth; d > range.depth && end === right.end(d); d--) end = right.after(d)
      tr.replaceWith(start, end, table)
    } else tr.insert(after, table)
  } else if (action === '转为列表') {
    const items = lines.map(line => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean)
    tr.insert(after, schema.nodes.bulletList.create(null, items.map(s => schema.nodes.listItem.create(null, paragraph(s)))))
  } else if (replace || action === '继续写作' || (!target.text.trim() && doc.resolve(to).parent.isTextblock)) {
    end = to
    const start = replace ? from : to
    const left = doc.resolve(start), right = doc.resolve(to)
    if (left.sameParent(right) && left.parent.isTextblock && (lines.length === 1 || left.parent.type.spec.code))
      tr.insertText(output, start, to)
    else tr.replaceRange(start, to, new Slice(Fragment.from(lines.map(paragraph)),
      Number(left.parent.isTextblock), Number(right.parent.isTextblock)))
  } else tr.insert(after, lines.map(paragraph))
  return tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(end)), -1)).scrollIntoView()
}
