import { TextSelection, type EditorState } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'

export function writingTarget({ doc, selection }: EditorState, action: string) {
  const { $from, $to, empty } = selection
  const continuation = action === '继续写作'
  const from = empty && $from.parent.isTextblock ? $from.start() : selection.from
  const to = empty && $to.parent.isTextblock && !continuation ? $to.end() : selection.to
  let text = doc.textBetween(from, to, '\n', node => node.type.name === 'hardBreak' ? '\n' : '')
  if (continuation && empty && !text.trim()) text = doc.textBetween(Math.max(0, from - 1800), from, '\n')
  // A plain-text rewrite must never erase an embedded block or merge different columns.
  let replace = !continuation && !!text.trim() && ($from.sameParent($to) && $from.parent.isTextblock ||
    $from.depth <= 1 && $to.depth <= 1)
  if (replace) doc.nodesBetween(from, to, node => {
    if (node.isBlock && !node.isTextblock) replace = false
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
  const code = (language: string) => schema.nodes.codeBlock.create({ language }, schema.text(output))
  let end = after
  if (action === '生成 Frontmatter') {
    end = 0
    tr.insert(0, code('yaml'))
  } else if (action === '转为表格') tr.insert(after, code('markdown'))
  else if (action === '转为列表') {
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
