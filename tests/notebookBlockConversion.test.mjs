import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema, Node } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { EditorState, NodeSelection } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { convertBlock, editableSource } from '../apps/notebook/blockConversion.ts'
import { Columns } from '../apps/notebook/columns.ts'

const schema = getSchema([StarterKit, Details.configure({ persist: true }), DetailsContent, DetailsSummary,
  TaskList, TaskItem.configure({ nested: true }), TableKit, Columns,
  Node.create({ name: 'callout', group: 'block', content: 'block+', addAttributes: () => ({ name: { default: 'Note' } }) }),
  Node.create({ name: 'photo', group: 'block', atom: true, addAttributes: () => ({ src: { default: '' } }) }),
])
const p = text => schema.node('paragraph', null, text ? schema.text(text, [schema.mark('bold')]) : undefined)
function stateWith(node, from = 0) {
  const doc = schema.node('doc', null, [node, p('下一个块')])
  return EditorState.create({ doc, selection: NodeSelection.create(doc, from), plugins: [history()] })
}
function turn(state, action, chosen) {
  const tr = convertBlock(state, state.selection, action, chosen)
  assert.ok(tr)
  const next = state.apply(tr)
  next.doc.check()
  assert.equal(next.doc.lastChild.textContent, '下一个块')
  return next
}

test('转换中间一项只拆分选中位置，保留编号、嵌套块和行内标记，一次撤销恢复', () => {
  const item = (text, ...more) => schema.node('listItem', null, [p(text), ...more])
  const nested = schema.node('bulletList', null, item('子项'))
  const first = item('甲')
  const list = schema.node('orderedList', { start: 7 }, [first, item('乙', nested), item('丙')])
  const initial = stateWith(list, first.nodeSize + 1)
  for (const key of ['h2', 'task', 'details', 'callout:Tip', 'quote', 'paragraph', 'columns']) {
    const next = turn(initial, key)
    const before = next.doc.firstChild
    const after = next.doc.child(next.doc.childCount - 2)
    assert.equal(before.attrs.start, 7)
    assert.equal(before.textContent, '甲')
    assert.equal(after.attrs.start, 9)
    assert.equal(after.textContent, '丙')
    assert.equal(next.doc.textContent, '甲乙子项丙下一个块')
    assert.ok(next.doc.rangeHasMark(before.nodeSize, before.nodeSize + next.doc.child(1).nodeSize, schema.marks.bold))
    assert.ok(undo(next, tr => assert.ok(next.apply(tr).doc.eq(initial.doc))))
  }
})

test('折叠块可直接转换成其他格式，正文和图片不会消失', () => {
  const photo = schema.node('photo', { src: 'lake' })
  const details = schema.node('details', null, [
    schema.node('detailsSummary', null, schema.text('摘要')), schema.node('detailsContent', null, [p('内容'), photo]),
  ])
  assert.equal(editableSource(details), '摘要')
  for (const key of ['paragraph', 'h1', 'bullet', 'number', 'task', 'quote', 'callout:Info', 'table', 'columns', 'code']) {
    const { doc } = turn(stateWith(details), key)
    assert.equal(doc.textContent.replace(/\n/g, ''), '摘要内容下一个块')
    let found = false
    doc.descendants(node => { if (node.eq(photo)) found = true })
    assert.ok(found)
  }
})

test('表格转代码去掉未填写的行和尾列，异步选择不覆盖已变化的块', () => {
  const state = stateWith(p('示例'))
  const table = turn(state, 'table').doc.firstChild
  assert.equal(turn(stateWith(table), 'code').doc.firstChild.textContent, '示例')
  const picked = [{ type: 'photo', attrs: { src: 'lake' } }]
  const changed = turn(state, 'image', picked)
  assert.equal(changed.doc.child(1).textContent, '示例')
  assert.equal(convertBlock(changed, state.selection, 'image', picked), undefined)
})
