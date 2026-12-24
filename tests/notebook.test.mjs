import test from 'node:test'
import assert from 'node:assert/strict'
import { firstBook, label, moveFolder, newNote, plain, references, tasks } from '../apps/notebook/book.ts'
import { notebookStorage, unlockFolder } from '../apps/notebook/privateFolder.ts'
import { annualReview } from '../apps/notebook/annual.ts'

test('年度笔记按日记日期或本地编辑日期归档，汇总封面和分栏图片，排除最近删除', () => {
  const journal = newNote('', '2025-12-31')
  const note = newNote()
  journal.changed = note.changed = new Date(2026, 0, 1, 0, 10).getTime()
  note.title = '山行'
  note.cover = 'hills'
  note.body.content = [{ type: 'columns', content: [
    { type: 'column', content: [{ type: 'photo', attrs: { src: 'lake' } }] },
    { type: 'column', content: [{ type: 'paragraph', content: [{ type: 'text', text: '新年 好' }] }] },
  ] }]
  const notes = [journal, note, { ...note, id: 'gone', deleted: true }]
  const review = annualReview(notes, 2026)
  assert.deepEqual(review.totals, [1, 2, 3, 1])
  assert.deepEqual(review.cards.filter(c => c.image).map(c => c.image), ['hills', 'lake'])
  assert.ok(review.cards.every(c => c.id === note.id))
  assert.equal(annualReview(notes, 2025).cards[0].id, journal.id)
  assert.equal(annualReview(notes, 2024).cards.length, 0)
})

test('笔记本示例的卡片按文档标识关联，任务和高亮文本可检索', () => {
  const [main, lake, sunset] = firstBook().notes
  lake.title = '更改标题'
  assert.ok(references(main.body, lake.id))
  assert.ok(references(main.body, sunset.id))
  assert.equal(references(main.body, main.id), false)
  assert.ok(plain(main.body).includes('留给山风、湖水和日落'))
  const rows = tasks(main.body)
  assert.deepEqual(rows.map(row => row.attrs.checked), [true, false, false])
  rows[1].attrs.checked = true
  assert.equal(tasks(main.body)[1].attrs.checked, true)
})

test('重命名和删除文件夹不丢失笔记，也处理最近删除里的笔记', () => {
  const book = firstBook()
  const daily = newNote('', '2026-06-01')
  book.notes.push(daily)
  book.notes[1].deleted = true
  moveFolder(book, book.folders[0], '周末')
  assert.deepEqual(book.folders, ['周末'])
  assert.deepEqual(book.notes.map(n => n.folder), ['周末', '周末', '周末', ''])
  moveFolder(book, '周末', '')
  assert.deepEqual(book.folders, [])
  assert.deepEqual(book.notes.map(n => n.folder), ['', '', '', ''])
  assert.equal(book.notes[1].deleted, true)
  assert.match(label(daily), /6月1日/)
  assert.equal(label(newNote()), '无标题文档')
})

test('加密文件夹只持久化密文，保留图文、子页面和回收站，拒绝错误密码和损坏数据', async () => {
  const book = firstBook()
  const store = notebookStorage(book, async () => true)
  const pass = 'notebook test password'
  await assert.rejects(unlockFolder('too short'), /12/)
  const folder = await unlockFolder(pass)
  assert.equal(folder.key.extractable, false)
  const note = newNote(), child = newNote()
  note.title = '私人旅行计划'
  note.cover = 'data:image/webp;base64,personalCover'
  child.deleted = true
  note.body.content.push({ type: 'card', attrs: { id: child.id } }, { type: 'photo', attrs: { src: 'personalPhoto' } })
  folder.notes.push(note, child)
  await store.save(folder)
  const first = book.encrypted
  note.title = '新的私人计划'
  await Promise.all([store.save(folder), store.save()])
  const saved = JSON.stringify(book)
  for (const field of [pass, note.title, note.cover, note.id, child.id, 'personalPhoto']) assert.ok(!saved.includes(field))
  assert.notEqual(first.iv, book.encrypted.iv)
  const encrypted = JSON.parse(saved).encrypted
  assert.deepEqual((await unlockFolder(pass, encrypted)).notes, JSON.parse(JSON.stringify(folder.notes)))
  await assert.rejects(unlockFolder('wrong', encrypted), /不正确/)
  await assert.rejects(unlockFolder(pass, { ...encrypted, iv: first.iv }), /损坏/)
  await assert.rejects(unlockFolder(pass, { ...encrypted, version: 2 }), /损坏/)
})

test('移动文档在一次写入中完成，保存失败时保留来源，普通编辑不覆盖密文', async () => {
  const book = firstBook()
  const pass = 'move document test'
  const folder = await unlockFolder(pass)
  const note = book.notes[0]
  let saved
  let fail = true
  const store = notebookStorage(book, async rows => {
    if (fail) return false
    saved = JSON.stringify(rows)
    return true
  })
  await assert.rejects(store.transfer(folder, note), /保留/)
  assert.equal(book.notes[0], note)
  assert.equal(folder.notes.length, 0)
  fail = false
  await store.transfer(folder, note)
  assert.equal(book.notes.length, 2)
  assert.ok(!saved.includes(note.title) && !saved.includes(note.id))
  assert.equal(book.current, '')
  const encrypted = book.encrypted
  book.notes[0].title = '普通笔记'
  await store.save()
  assert.deepEqual(JSON.parse(saved)[0].encrypted, encrypted)
  const reopened = await unlockFolder(pass, encrypted)
  assert.equal(reopened.notes[0].title, note.title)
  fail = true
  await assert.rejects(store.transfer(reopened, reopened.notes[0], ''), /保留/)
  assert.equal(book.notes.length, 2)
  assert.equal(reopened.notes.length, 1)
  fail = false
  await store.transfer(reopened, reopened.notes[0], '旅行手记')
  assert.equal(book.notes[2].title, note.title)
  assert.equal(book.notes[2].folder, '旅行手记')
  assert.equal((await unlockFolder(pass, book.encrypted)).notes.length, 0)
})
