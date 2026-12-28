import assert from 'node:assert/strict'
import test from 'node:test'
import { getSchema } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { foldKey, foldPlugin, toggleSection } from '../apps/notebook/folding.ts'

const schema = getSchema([StarterKit])
const heading = (level, text) => schema.node('heading', { level }, schema.text(text))
const p = text => schema.node('paragraph', null, schema.text(text))
const doc = schema.node('doc', null, [
  heading(1, '第一章'), p('引言'), heading(2, '小节'), p('内容'), heading(2, '结尾'), p('总结'),
  heading(1, '第二章'), p('下篇'), heading(1, '空章'),
])
const at = []
doc.forEach((_, pos) => at.push(pos))
const initial = EditorState.create({ doc, plugins: [history(), foldPlugin] })
const folds = state => foldKey.getState(state)
const hidden = state => folds(state).decorations.find().filter(d => d.type.attrs?.class === 'section-hidden')
  .map(d => state.doc.nodeAt(d.from).textContent)

test('按标题层级收起到下一章，展开后保留子标题折叠，不修改正文或撤销记录', () => {
  let state = initial.apply(toggleSection(initial, at[2]))
  assert.deepEqual(hidden(state), ['内容'])
  state = state.apply(toggleSection(state, at[0]))
  assert.deepEqual(hidden(state), ['引言', '小节', '内容', '结尾', '总结'])
  state = state.apply(toggleSection(state, at[0]))
  assert.deepEqual(hidden(state), ['内容'])
  assert.equal(toggleSection(state, at[8]), undefined)
  assert.equal(state.doc, doc)
  assert.equal(undo(state), false)
})

test('收起时移出隐藏光标，编辑后折叠位置跟随标题，跳转选区只展开目标章节', () => {
  let state = initial.apply(initial.tr.setSelection(TextSelection.create(doc, at[3] + 1)))
  state = state.apply(toggleSection(state, at[2]))
  assert.equal(state.selection.head, at[3] - 1)
  state = state.apply(toggleSection(state, at[6]))
  state = state.apply(state.tr.insertText('序', at[1] + 1))
  assert.deepEqual(folds(state).folded, [at[2] + 1, at[6] + 1])
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at[3] + 2)))
  assert.deepEqual(hidden(state), ['下篇'])
})
