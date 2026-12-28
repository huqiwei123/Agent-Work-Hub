import assert from 'node:assert/strict'
import test from 'node:test'
import { getSchema } from '@tiptap/core'
import { EditorState } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { references } from '../apps/notebook/book.ts'
import { blocks, describe, excerpt, exportBlocks, pinBlock, queryAt } from '../apps/notebook/wiki.ts'
import { Anchors } from '../apps/notebook/wikiNodes.ts'

const p = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const heading = text => ({ ...p(text), type: 'heading', attrs: { level: 2 } })
const doc = (...content) => ({ type: 'doc', content })

test('wiki syntax distinguishes a document, section, block and embed', () => {
  assert.equal(queryAt('参见 [[人工智能发展史]]').title, '人工智能发展史')
  assert.equal(queryAt('[[发展史#大模型时代]').closed, false)
  assert.equal(queryAt('[[发展史#大模型时代]]').search, '大模型时代')
  assert.equal(queryAt('![[项目#^进度').sync, true)
  assert.equal(queryAt('![[项目#^进度').blocksOnly, true)
  assert.equal(queryAt('[[旧链接]] 后文'), undefined)
  assert.equal(queryAt('[[不能\n跨行'), undefined)
})

test('anchors survive preceding edits and renames, and never substitute another block after deletion', () => {
  const note = { id: 'src', title: '史', changed: 10, body: doc(heading('第一章'), p('相同'), heading('第二章'), p('相同')) }
  const id = pinBlock(note, blocks(note.body)[1])
  assert.equal(note.changed, 10)
  assert.equal(excerpt(note, note.body.content[0]), '相同')
  note.body.content.unshift(p('新增段落'))
  note.title = '发展史'
  note.body.content[2].content[0].text = '新进展'
  assert.equal(describe(note, id).caption, '发展史 › 新进展')
  note.body.content.splice(2, 1)
  assert.ok(describe(note, id).missing)
  assert.ok(describe(undefined, id).missing)
})

test('pinning inside a live editor keeps the saved body and editor in agreement', () => {
  const schema = getSchema([StarterKit, Anchors])
  const note = { body: doc(p('开头'), p('原文')) }
  const editor = { state: EditorState.create({ doc: schema.nodeFromJSON(note.body) }) }
  editor.view = { dispatch(tr) {
    assert.equal(tr.getMeta('addToHistory'), false)
    assert.equal(tr.getMeta('preventUpdate'), true)
    editor.state = editor.state.apply(tr)
  } }
  const id = pinBlock(note, blocks(note.body)[1], editor)
  assert.ok(id)
  assert.equal(editor.state.doc.child(1).attrs.anchor, id)
  assert.equal(pinBlock(note, blocks(note.body)[1], editor), id)
})

test('sync blocks store references, resolve the current table once and respect note visibility', () => {
  const table = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('项目')] }] }] }
  const source = { id: 'source', body: doc(table) }
  const blockId = pinBlock(source, blocks(source.body)[0])
  const attrs = { id: source.id, blockId }
  const ref = { type: 'syncBlock', attrs }
  const body = doc(ref)
  assert.ok(references(body, source.id))
  assert.ok(references(doc({ type: 'paragraph', content: [{ type: 'wikiLink', attrs }] }), source.id))
  assert.equal(exportBlocks(body, []).content[0], ref)
  table.content[0].content[0].content.push(ref)
  assert.equal(exportBlocks(body, [source]).content[0], table)
  assert.deepEqual(Object.keys(ref.attrs), ['id', 'blockId'])
})
