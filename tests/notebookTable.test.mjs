import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import { StarterKit } from '@tiptap/starter-kit'
import { history, undo } from '@tiptap/pm/history'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { NotebookHighlight, selectedCells, toggleCellHighlight } from '../apps/notebook/tableHighlight.ts'
import { documentCount, selectionCount } from '../apps/notebook/statistics.ts'

const schema = getSchema([StarterKit, NotebookHighlight, TableKit])
const p = (...content) => schema.node('paragraph', null, content)
const header = schema.node('tableRow', null, [
  schema.node('tableHeader', null, p(schema.text('名称', [schema.mark('highlight')]))),
  schema.node('tableHeader', null, p(schema.text('备注'))),
])
const row = schema.node('tableRow', null, [
  schema.node('tableCell', null, p(schema.text('相机'))),
  schema.node('tableCell', null, p()),
])
const table = schema.node('table', null, [header, row])
const before = p(schema.text('清单'))
const doc = schema.node('doc', null, [before, table])
const start = before.nodeSize
const first = start + 2
const toggle = state => state.apply(toggleCellHighlight(state.tr, selectedCells(state.selection)))

test('字数统计只计实际选中的单元格，整表不包含表格外文字', () => {
  assert.equal(documentCount(doc), 8)
  assert.equal(selectionCount(CellSelection.create(doc, first, first + header.nodeSize)), 4)
  assert.equal(selectionCount(NodeSelection.create(doc, start)), 6)
})

test('整表高亮覆盖表头和空单元格，保留文字格式，可撤销和再次取消', () => {
  const initial = EditorState.create({ doc, selection: NodeSelection.create(doc, start), plugins: [history()] })
  const filled = toggle(initial)
  const saved = schema.nodeFromJSON(filled.doc.toJSON())
  assert.equal(selectedCells(filled.selection).highlighted, true)
  saved.lastChild.forEach((r, _, i) => r.forEach((cell, offset, j) => {
    assert.equal(cell.attrs.cellHighlight, true)
    assert.ok(cell.content.eq(table.child(i).child(j).content))
  }))
  assert.ok(toggle(filled).doc.eq(doc))
  assert.ok(undo(filled, tr => assert.ok(tr.doc.eq(doc))))
})

test('框选第一列只填充该列，混合底色的整表统一填充，选中文字不触发填充', () => {
  const selection = CellSelection.create(doc, first, first + header.nodeSize)
  const partial = toggle(EditorState.create({ doc, selection }))
  partial.doc.lastChild.forEach(r => {
    assert.equal(r.firstChild.attrs.cellHighlight, true)
    assert.equal(r.lastChild.attrs.cellHighlight, null)
  })
  const whole = partial.apply(partial.tr.setSelection(NodeSelection.create(partial.doc, start)))
  assert.equal(selectedCells(whole.selection).highlighted, false)
  assert.equal(selectedCells(toggle(whole).selection).highlighted, true)
  assert.equal(selectedCells(TextSelection.create(doc, first + 2, first + 3)), undefined)
})
