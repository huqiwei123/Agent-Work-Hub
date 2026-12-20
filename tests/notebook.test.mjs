import test from 'node:test'
import assert from 'node:assert/strict'
import { firstBook, label, moveFolder, newNote, plain, references, tasks } from '../apps/notebook/book.ts'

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
