import assert from 'node:assert/strict'
import test from 'node:test'
import { newNote, plain, readBook } from '../apps/notebook/book.ts'
import { notebookStorage, unlockFolder } from '../apps/notebook/privateFolder.ts'
import { makeTemplate, fromTemplate } from '../apps/notebook/templates.ts'

const text = (text, ...marks) => ({ type: 'text', text, marks: marks.map(type => ({ type })) })
const p = (...content) => ({ type: 'paragraph', content })
const now = new Date(2026, 0, 4, 8, 5)

test('模板保留样式，跨文本格式替换变量，创建结果与原文及模板相互独立', () => {
  const source = {
    ...newNote('原文件夹', '2025-01-01', 'hills'), title: '周报 · {{日期}}', tags: ['项目', '{{星期}}'],
    wide: false, font: '衬线', fontSize: 19, paper: '薄荷', star: true, readOnly: true, folderOrder: 2,
  }
  const cell = { type: 'tableCell', attrs: { colspan: 2, backgroundColor: '#aabbcc' },
    content: [p(text('会议 {{日', 'bold'), text('期}}，{{时间}}', 'italic'))] }
  source.body.content = [
    { type: 'table', content: [{ type: 'tableRow', content: [cell] }] },
    { type: 'callout', attrs: { name: '进度' }, content: [p(text('{{星期}} {{时间}} {{未定义}}'))] },
    p(text('{{日期}}{{星期}}{{时间}}')),
  ]
  const style = { name: '进度', color: '#abc123', image: 'scene:lake' }
  const template = makeTemplate(source, ' 例会 ', '', 16, [style, { name: '不用', color: '#aaaabc' }])
  assert.equal(template.name, '例会')
  const before = JSON.stringify(template)
  cell.attrs.colspan = 3
  style.color = '#123456'
  const copy = fromTemplate(template, '新文件夹', now)
  assert.equal(copy.title, '周报 · 2026-01-04')
  assert.deepEqual(copy.tags, ['项目', '星期日'])
  assert.equal(copy.folder, '新文件夹')
  assert.equal(copy.changed, now.getTime())
  assert.notEqual(copy.id, source.id)
  for (const key of ['cover', 'wide', 'font', 'fontSize', 'paper']) assert.equal(copy[key], source[key])
  for (const key of ['day', 'readOnly', 'star', 'folderOrder', 'name']) assert.equal(copy[key], undefined)
  assert.deepEqual(copy.calloutStyles, [{ name: '进度', color: '#abc123', image: 'scene:lake' }])
  const tableCell = copy.body.content[0].content[0].content[0]
  assert.equal(tableCell.attrs.colspan, 2)
  assert.deepEqual(tableCell.content[0].content, [text('会议 2026-01-04', 'bold'), text('，08:05', 'italic')])
  assert.equal(plain(copy.body.content[1]), '星期日 08:05 {{未定义}}')
  assert.equal(plain(copy.body.content[2]), '2026-01-04星期日08:05')
  copy.body.content.pop()
  copy.tags.push('修改')
  copy.calloutStyles[0].color = '#111111'
  assert.equal(JSON.stringify(template), before)
  assert.equal(source.body.content.length, 3)
  const second = fromTemplate(template, '', new Date(2026, 2, 1, 16, 20))
  assert.notEqual(second.id, copy.id)
  assert.equal(second.title, '周报 · 2026-03-01')
  assert.equal(plain(second.body.content[2]), '2026-03-01星期日16:20')
})

test('模板使用当前默认字体和字号，自引用指向新文档，外部同步块保留原来源', () => {
  const source = newNote()
  source.body.content = [
    p({ type: 'wikiLink', attrs: { id: source.id, blockId: 'a' } }),
    { type: 'syncBlock', attrs: { id: 'external', blockId: 'b' } },
    { ...p(text('原文')), attrs: { anchor: 'a' } },
  ]
  const template = makeTemplate(source, '链接', '宋体', 20, [])
  const book = readBook(JSON.parse(JSON.stringify({ notes: [], folders: [], current: '', templates: [template] })))
  const note = fromTemplate(book.templates[0], '')
  assert.equal(note.font, '宋体')
  assert.equal(note.fontSize, 20)
  assert.equal(note.body.content[0].content[0].attrs.id, note.id)
  assert.equal(note.body.content[1].attrs.id, 'external')
  assert.equal(note.body.content[2].attrs.anchor, 'a')
})

test('加密模板不会明文保存，移动笔记后仍可使用', async () => {
  const pass = 'notebook template test'
  const folder = await unlockFolder(pass)
  const note = newNote()
  note.title = '私人例会'
  const book = { notes: [newNote()], folders: [], current: '' }
  folder.templates = [makeTemplate(note, '秘密模板', '', 16, [])]
  const store = notebookStorage(book, async () => true)
  await store.save(folder)
  await store.transfer(folder, book.notes[0])
  assert.doesNotMatch(JSON.stringify(book), /私人例会|秘密模板/)
  const opened = await unlockFolder(pass, book.encrypted)
  assert.equal(fromTemplate(opened.templates[0], '').title, '私人例会')
})
