import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { StarterKit } from '@tiptap/starter-kit'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { BlockIndent, blockTab } from '../apps/notebook/blockIndent.ts'

const schema = getSchema([StarterKit, TaskItem.configure({ nested: true }), TaskList, TableKit, BlockIndent])
const node = (type, ...children) => schema.node(type, null, children)
const p = value => node('paragraph', schema.text(value))
function setup(doc, selection) {
  const view = {
    state: EditorState.create({ doc, selection, plugins: [history()] }),
    dispatch(tr) { this.state = this.state.apply(tr) },
    tab(shiftKey = false) { return blockTab(this, { key: 'Tab', shiftKey }) },
  }
  return view
}

for (const list of ['orderedList', 'bulletList', 'taskList']) {
  test(list + ' 首项单独缩进，普通项嵌套和提升时保持内容及光标', () => {
    const item = list === 'taskList' ? 'taskItem' : 'listItem'
    const first = node(item, p('第一项'))
    const second = node(item, p('第二项'))
    const doc = node('doc', node(list, first, second))
    const view = setup(doc, TextSelection.create(doc, 4))
    assert.ok(view.tab())
    assert.equal(view.state.selection.from, 4)
    assert.equal(view.state.selection.$from.node(-1).attrs[item === 'taskItem' ? 'blockIndent' : 'bulletIndent'], 1)
    assert.ok(view.tab(true))
    assert.ok(view.state.doc.eq(doc))
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, first.nodeSize + 4)))
    assert.ok(view.tab())
    assert.equal(view.state.selection.$from.depth, 5)
    assert.equal(view.state.selection.$from.parentOffset, 1)
    assert.ok(view.tab(true))
    assert.ok(view.state.doc.eq(doc))
  })
}

test('多段选区整体缩进，不重复缩进子块，一次撤销恢复', () => {
  const doc = node('doc', node('heading', schema.text('标题')), node('blockquote', p('引用')), p('末段'))
  const view = setup(doc, TextSelection.create(doc, 1, doc.content.size - 1))
  assert.ok(view.tab())
  view.state.doc.forEach(n => assert.equal(n.attrs.blockIndent, 1))
  assert.equal(view.state.doc.child(1).firstChild.attrs.blockIndent, 0)
  assert.ok(undo(view.state, tr => view.dispatch(tr)))
  assert.ok(view.state.doc.eq(doc))
})

test('单元格内保留换格，选中整表、分隔线时按块缩进', () => {
  const table = node('table', node('tableRow', node('tableCell', p('内容'))))
  const doc = node('doc', table, node('horizontalRule'))
  assert.equal(setup(doc, TextSelection.create(doc, 4)).tab(), false)
  for (const pos of [0, table.nodeSize]) {
    const view = setup(doc, NodeSelection.create(doc, pos))
    assert.ok(view.tab())
    assert.equal(view.state.doc.nodeAt(pos).attrs.blockIndent, 1)
    assert.ok(view.tab(true))
    assert.ok(view.state.doc.eq(doc))
  }
})
