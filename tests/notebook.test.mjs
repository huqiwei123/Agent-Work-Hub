import test from 'node:test'
import assert from 'node:assert/strict'
import { firstBook, folderTree, label, moveFolder, newNote, plain, readBook, references, removeFolder, reorderNotes, tasks } from '../apps/notebook/book.ts'
import { notebookStorage, unlockFolder } from '../apps/notebook/privateFolder.ts'
import { annualReview, wallGrid } from '../apps/notebook/annual.ts'
import { splitEdge } from '../packages/ui/splitEdge.ts'
import { countCharacters } from '../apps/notebook/statistics.ts'
import { rulerLabels } from '../apps/notebook/ruler.ts'

test('大纲尺按文档位置排布标题，密集章节错开并且保留当前章节', () => {
  const marks = Array.from({ length: 100 }, (_, i) => ({ top: i * 40, text: '标题' + i }))
  for (const active of [0, 50, 99]) {
    const rows = rulerLabels(marks, active, 460, 5000)
    assert.equal(rows.find(row => row.current)?.index, active)
    assert.ok(rows[0].y >= 10 && rows.at(-1).y <= 450)
    assert.ok(rows.slice(1).every((row, i) => row.y - rows[i].y >= 20))
  }
  const apart = [marks[0], marks[25], marks[75]]
  const rows = rulerLabels(apart, 0, 820, 4000)
  assert.equal(rows[1].y, 210)
  assert.equal(rows[2].y, 610)
})

test('正文字数忽略空白，标点、英文和非 BMP 字符各计一字', () => {
  assert.equal(countCharacters(' 甲\t乙　A 1。\n🌊𠮷'), 7)
  assert.equal(countCharacters(' \t\n'), 0)
})

test('笔记与工作台标签页按相对距离分栏，中间、越界和无尺寸区域不分栏', () => {
  const box = { x: 180, y: 60, width: 800, height: 400 }
  const at = (clientX, clientY) => splitEdge({ clientX, clientY }, box)
  assert.equal(at(380, 260), 'left')
  assert.equal(at(780, 260), 'right')
  assert.equal(at(580, 160), 'top')
  assert.equal(at(580, 360), 'bottom')
  assert.equal(at(240, 110), 'left')
  assert.equal(at(580, 260), undefined)
  assert.equal(at(179, 260), undefined)
  assert.equal(splitEdge({ clientX: 180, clientY: 60 }, { ...box, width: 0 }), undefined)
})

test('年度卡片墙按视口取行，快速跳转和缩放都能看到最后一张卡', () => {
  const count = 10_003
  for (const width of [320, 960, 1920]) {
    const height = 720
    const grid = wallGrid(count, width, height)
    const { cols, step, top, fullHeight } = grid
    assert.equal(grid.range(grid.rowAt(0)).start, 0)
    for (const offset of [0, 60, fullHeight / 2, fullHeight - height, fullHeight * 2]) {
      const { start, end } = grid.range(grid.rowAt(offset))
      const y = Math.min(offset, fullHeight - height)
      assert.ok(start === 0 || top + start / cols * step <= y)
      assert.ok(end === count || top + end / cols * step >= y + height)
      assert.ok(end > start && end - start <= (Math.ceil(height / step) + 5) * cols)
    }
    assert.equal(grid.range(grid.rowAt(fullHeight - height)).end, count)
  }
  const small = wallGrid(3, 960, 720)
  assert.equal(small.fullHeight, 720)
  assert.deepEqual(small.range(0), { start: 0, end: 3 })
})

test('年度笔记按日记日期或本地编辑日期归档，只统计正文和分栏内的图片，排除封面和最近删除', () => {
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
  assert.deepEqual(review.totals, [1, 1, 3, 1])
  assert.deepEqual(review.cards.filter(c => c.image).map(c => c.image), ['lake'])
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

test('旧文件夹保留名称和引用，其他归集原来未分类和找不到文件夹的文档', () => {
  const book = readBook({ current: '', folders: ['笔记/资料', '其他'], notes: [
    newNote('笔记/资料'), newNote(), newNote('其他'), newNote('已移除'),
  ] })
  assert.deepEqual(book.folders, [{ id: '笔记/资料', name: '笔记/资料' }])
  assert.deepEqual(book.notes.map(n => n.folder), ['笔记/资料', '', '', ''])
  assert.deepEqual(readBook(book), book)
})

test('拖动文件夹连同子树移动，支持移回根层，拒绝循环嵌套和同级重名', () => {
  const book = firstBook()
  const root = book.folders[0]
  const folders = book.folders
  folders.push({ id: 'a', name: '国内' }, { id: 'b', name: '山谷', parent: 'a' }, { id: 'c', name: '山谷' })
  const entry = id => folderTree(folders).find(f => f.id === id)
  assert.ok(moveFolder(folders, 'a', entry(root.id), 'inside'))
  assert.deepEqual(entry('b').ancestors.map(f => f.name), ['旅行手记', '国内'])
  assert.ok(!moveFolder(folders, root.id, entry('b'), 'inside'))
  assert.ok(!moveFolder(folders, root.id, entry('b'), 'before'))
  assert.ok(!moveFolder(folders, 'c', entry('a'), 'inside'))
  assert.ok(moveFolder(folders, 'a', entry(root.id), 'before'))
  assert.deepEqual(folderTree(folders).map(f => f.id), ['a', 'b', root.id, 'c'])
  assert.deepEqual(entry('b').ancestors.map(f => f.name), ['国内'])
  removeFolder(book, 'a')
  assert.deepEqual(folderTree(folders).map(f => f.name), ['山谷 2', '旅行手记', '山谷'])
})

test('文件夹手动排序只保存每篇笔记的位置，不修改时间，移出文件夹后清除原位置', () => {
  const book = firstBook()
  const [a, b, c] = book.notes
  const original = structuredClone(book.notes)
  reorderNotes(book.notes, c, a, false)
  assert.deepEqual(book.notes.map(n => n.folderOrder), [1, 2, 0])
  reorderNotes([c, a, b], a, b, true)
  const loaded = readBook(JSON.parse(JSON.stringify(book)))
  assert.deepEqual(loaded.notes.map(n => n.folderOrder), [2, 1, 0])
  assert.deepEqual(book.notes.map(({ folderOrder, ...n }) => n), original)
  removeFolder(loaded, a.folder)
  assert.ok(loaded.notes.every(n => n.folderOrder === undefined))
})

test('重命名和删除文件夹不丢失笔记，也处理最近删除里的笔记', () => {
  const book = firstBook()
  const daily = newNote('', '2026-06-01')
  book.notes.push(daily)
  book.notes[1].deleted = true
  const folder = book.folders[0]
  folder.name = '周末'
  assert.deepEqual(book.notes.map(n => n.folder), [folder.id, folder.id, folder.id, ''])
  removeFolder(book, folder.id)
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
  note.readOnly = true
  folder.notes.push(note, child)
  folder.recentIds = [note.id]
  folder.pinnedIds = [note.id]
  await store.save(folder)
  const first = book.encrypted
  note.title = '新的私人计划'
  await Promise.all([store.save(folder), store.save()])
  const saved = JSON.stringify(book)
  for (const field of [pass, note.title, note.cover, note.id, child.id, 'personalPhoto']) assert.ok(!saved.includes(field))
  assert.notEqual(first.iv, book.encrypted.iv)
  const encrypted = JSON.parse(saved).encrypted
  const reopened = await unlockFolder(pass, encrypted)
  assert.deepEqual(reopened.notes, JSON.parse(JSON.stringify(folder.notes)))
  assert.deepEqual(reopened.recentIds, [note.id])
  assert.deepEqual(reopened.pinnedIds, [note.id])
  await assert.rejects(unlockFolder('wrong', encrypted), /不正确/)
  await assert.rejects(unlockFolder(pass, { ...encrypted, iv: first.iv }), /损坏/)
  await assert.rejects(unlockFolder(pass, { ...encrypted, version: 2 }), /损坏/)
})

test('移动文档在一次写入中完成，保存失败时保留来源，普通编辑不覆盖密文', async () => {
  const book = firstBook()
  const pass = 'move document test'
  const folder = await unlockFolder(pass)
  const note = book.notes[0]
  note.folderOrder = 2
  book.recentIds = book.notes.map(n => n.id)
  book.pinnedIds = [note.id]
  let saved
  let fail = true
  const store = notebookStorage(book, async rows => {
    if (fail) return false
    saved = JSON.stringify(rows)
    return true
  })
  await assert.rejects(store.transfer(folder, note), /保留/)
  assert.equal(book.recentIds[0], note.id)
  assert.deepEqual(book.pinnedIds, [note.id])
  assert.equal(book.notes[0], note)
  assert.equal(folder.notes.length, 0)
  fail = false
  await store.transfer(folder, note)
  assert.deepEqual(book.pinnedIds, [])
  assert.equal(book.notes.length, 2)
  assert.ok(!saved.includes(note.title) && !saved.includes(note.id))
  assert.equal(book.current, '')
  const encrypted = book.encrypted
  book.notes[0].title = '普通笔记'
  await store.save()
  assert.deepEqual(JSON.parse(saved)[0].encrypted, encrypted)
  const reopened = await unlockFolder(pass, encrypted)
  assert.equal(reopened.notes[0].title, note.title)
  assert.equal(reopened.notes[0].folderOrder, undefined)
  reopened.pinnedIds = [note.id]
  fail = true
  await assert.rejects(store.transfer(reopened, reopened.notes[0], ''), /保留/)
  assert.equal(book.notes.length, 2)
  assert.equal(reopened.notes.length, 1)
  assert.deepEqual(reopened.pinnedIds, [note.id])
  fail = false
  await store.transfer(reopened, reopened.notes[0], '旅行手记')
  assert.deepEqual((await unlockFolder(pass, book.encrypted)).pinnedIds, [])
  assert.equal(book.notes[2].title, note.title)
  assert.equal(book.notes[2].folder, '旅行手记')
  assert.equal((await unlockFolder(pass, book.encrypted)).notes.length, 0)
})

test('批量永久删除只保存一次，拒绝跨范围、已恢复或重复项，失败时保留整组', async () => {
  const book = firstBook()
  const pass = 'notebook trash test'
  const folder = await unlockFolder(pass)
  const snapshots = []
  const store = notebookStorage(book, async ([snapshot]) => {
    snapshots.push(JSON.stringify(snapshot))
    return snapshots.length !== 1
  })
  const [first, live, last] = book.notes
  first.deleted = last.deleted = true
  folder.notes = [first, live, last].map(note => ({ ...note, title: '私密文档' }))
  const [secret, keep, other] = folder.notes
  for (const rows of [[], [first, first], [first, live], [first, secret]]) {
    await assert.rejects(store.purge(rows), /变化/)
  }
  assert.equal(snapshots.length, 0)
  await assert.rejects(store.purge([first, last]), /保留/)
  assert.deepEqual(book.notes, [first, live, last])
  await store.purge([first, last])
  assert.equal(snapshots.length, 2)
  assert.deepEqual(book.notes, [live])
  assert.deepEqual(folder.notes, [secret, keep, other])
  await store.purge([secret, other], folder)
  assert.equal(snapshots.length, 3)
  assert.ok(snapshots.every(snapshot => !snapshot.includes('私密文档')))
  assert.deepEqual((await unlockFolder(pass, book.encrypted)).notes.map(n => n.id), [keep.id])
  assert.deepEqual(book.notes, [live])
})

test('批量移动到加密文件夹只写入一次，清理最近访问，失败时整组保留', async () => {
  const book = firstBook()
  const pass = 'batch transfer test'
  const folder = await unlockFolder(pass)
  const items = book.notes.slice(0, 2)
  book.recentIds = book.notes.map(n => n.id)
  const snapshots = []
  const store = notebookStorage(book, async rows => {
    snapshots.push(JSON.stringify(rows))
    return snapshots.length !== 2
  })
  await assert.rejects(store.transfer(folder, [items[0], items[0]]), /变化/)
  await store.transfer(folder, items)
  assert.equal(snapshots.length, 1)
  assert.deepEqual(book.recentIds, [book.notes[0].id])
  assert.ok(items.every(n => !snapshots[0].includes(n.id)))
  const opened = await unlockFolder(pass, book.encrypted)
  assert.deepEqual(opened.notes.map(n => n.id), items.map(n => n.id))
  await assert.rejects(store.transfer(opened, opened.notes, 'dest'), /保留/)
  assert.equal(opened.notes.length, 2)
  assert.equal(book.notes.length, 1)
  await store.transfer(opened, opened.notes, 'dest')
  assert.equal(opened.notes.length, 0)
  assert.deepEqual(book.notes.filter(n => n.folder === 'dest').map(n => n.id), items.map(n => n.id))
})
