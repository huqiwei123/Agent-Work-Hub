import test from 'node:test'
import assert from 'node:assert/strict'
import { getSchema, Node } from '@tiptap/core'
import { Highlight } from '@tiptap/extension-highlight'
import { StarterKit } from '@tiptap/starter-kit'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { history, undo } from '@tiptap/pm/history'
import { Annotation, InlineCode, addAnnotation, readAnnotations, updateAnnotation } from '../apps/notebook/annotations.ts'
import { notebookContent } from '../apps/notebook/context.ts'

const Photo = Node.create({ name: 'photo', group: 'block', addAttributes: () => ({ src: { default: '' } }) })
const schema = getSchema([StarterKit.configure({ code: false }), InlineCode, Highlight, Photo, Annotation])
const p = (...children) => schema.node('paragraph', null, children)
const doc = schema.node('doc', null, [
  p(schema.text('湖边'), schema.text('日出', [schema.mark('bold')])),
  p(schema.text('ISO', [schema.mark('code')]), schema.text(' 调整')),
  schema.node('photo', { src: 'lake' }),
])
const first = { id: 'first', comment: '记得带滤镜' }

test('跨段、加粗、行内代码共用一条批注，位置随编辑变化，删除批注保留正文格式', () => {
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 10), plugins: [history()] })
  state = state.apply(addAnnotation(state, first))
  assert.deepEqual(readAnnotations(state.doc).get(first.id), { ...first, from: 3, to: 10, text: '日出\nISO' })
  state = state.apply(state.tr.insertText('清晨', 1))
  assert.equal(readAnnotations(state.doc).get(first.id).from, 5)
  state = state.apply(updateAnnotation(state, first.id, '核对参数'))
  assert.equal(readAnnotations(state.doc).get(first.id).comment, '核对参数')
  state = state.apply(updateAnnotation(state, first.id))
  assert.equal(readAnnotations(state.doc).size, 0)
  assert.ok(state.doc.eq(EditorState.create({ doc }).tr.insertText('清晨', 1).doc))
  undo(state, tr => { state = state.apply(tr) })
  assert.equal(readAnnotations(state.doc).get(first.id).comment, '核对参数')
})

test('重叠批注按原文排序，可独立删除，删掉原文后不会留下错误定位', () => {
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 5) })
  state = state.apply(addAnnotation(state, first))
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)))
  state = state.apply(addAnnotation(state, { id: 'second', comment: '' }))
  assert.deepEqual(Array.from(readAnnotations(state.doc).keys()), ['second', 'first'])
  state = state.apply(updateAnnotation(state, 'second'))
  assert.equal(readAnnotations(state.doc).get(first.id).text, '日出')
  state = state.apply(state.tr.delete(3, 5))
  assert.equal(readAnnotations(state.doc).size, 0)
})

test('图片和文字批注随文档保存，不进入笔记助手上下文', async () => {
  const pos = doc.content.size - 1
  let state = EditorState.create({ doc, selection: NodeSelection.create(doc, pos) })
  state = state.apply(addAnnotation(state, first))
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 3)))
  state = state.apply(addAnnotation(state, { id: 'second', comment: '查找机位' }))
  const saved = state.doc.toJSON()
  const entries = readAnnotations(schema.nodeFromJSON(saved))
  assert.equal(entries.get(first.id).photo, 'lake')
  assert.equal(entries.get(first.id).comment, first.comment)
  const context = await notebookContent('计划', '', [{ id: 'n', title: '拍照', body: saved }],
    new Map(), undefined, async src => src, () => true)
  assert.doesNotMatch(JSON.stringify(context), /记得带滤镜|查找机位/)
  state = state.apply(updateAnnotation(state, first.id))
  assert.ok(state.doc.lastChild.eq(doc.lastChild))
})
