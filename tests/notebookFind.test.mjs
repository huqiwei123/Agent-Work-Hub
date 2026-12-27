import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { EditorState } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { findKey, findPlugin, replaceMatches } from '../apps/notebook/find.ts'

const schema = getSchema([StarterKit, TableKit])
const text = (value, mark) => schema.text(value, mark ? [schema.mark(mark)] : [])
const paragraph = (...content) => schema.node('paragraph', null, content)
function search(query, ...blocks) {
  const state = EditorState.create({ doc: schema.node('doc', null, blocks), plugins: [history(), findPlugin] })
  return state.apply(state.tr.setMeta(findKey, { query }))
}

test('文内查找按字面量跨样式匹配，跳过换行和段落边界，不修改原文', () => {
  const state = search('a+b', paragraph(text('😀A+'), text('b', 'bold'), text('a+'), schema.node('hardBreak'), text('b')),
    paragraph(text('a+')), paragraph(text('b a+b')))
  const { hits, decorations } = findKey.getState(state)
  assert.deepEqual(hits.map(({ from, to }) => state.doc.textBetween(from, to)), ['A+b', 'a+b'])
  assert.equal(decorations.find().length, 2)
  const closed = state.apply(state.tr.setMeta(findKey, { query: '' }))
  assert.equal(findKey.getState(closed).decorations.find().length, 0)
  assert.equal(closed.doc, state.doc)
  assert.equal(undo(closed), false)
})

test('单个替换跳过替换文字中的关键词，空替换可删除，编辑后同步更新位置', () => {
  let state = search('山', paragraph(text('山山山')))
  state = state.apply(state.tr.setMeta(findKey, { index: 1 }))
  state = state.apply(replaceMatches(state, '山谷', false))
  assert.equal(state.doc.textContent, '山山谷山')
  assert.equal(findKey.getState(state).index, 2)
  state = state.apply(state.tr.insertText('🌲', 1))
  state = state.apply(replaceMatches(state, '', false))
  assert.equal(state.doc.textContent, '🌲山山谷')
  assert.equal(findKey.getState(state).index, 0)
})

test('全部替换保留标题、表格、代码和行内格式，一次撤销恢复原文', () => {
  const cell = schema.node('tableCell', null, paragraph(text('灯塔', 'bold')))
  const state = search('灯塔', schema.node('heading', { level: 2 }, text('灯塔')),
    schema.node('table', null, schema.node('tableRow', null, cell)),
    schema.node('codeBlock', { language: 'js' }, text('const 灯塔 = 1')))
  let next = state.apply(replaceMatches(state, '新航标', true))
  assert.equal(findKey.getState(next).hits.length, 0)
  assert.equal(next.doc.textContent, '新航标新航标const 新航标 = 1')
  assert.equal(next.doc.firstChild.attrs.level, 2)
  assert.equal(next.doc.child(1).firstChild.firstChild.firstChild.firstChild.marks[0].type.name, 'bold')
  assert.equal(next.doc.lastChild.attrs.language, 'js')
  assert.ok(undo(next, tr => { next = next.apply(tr) }))
  assert.ok(next.doc.eq(state.doc))
  assert.equal(findKey.getState(next).hits.length, 3)
})
