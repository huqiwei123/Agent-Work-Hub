import test from 'node:test'
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { newNote } from '../apps/notebook/book.ts'
import { createTaskIndex, filterTasks, taskPage } from '../apps/notebook/taskList.ts'

const item = (text, checked = false) => ({
  type: 'taskItem', attrs: { checked },
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})
const list = content => ({ type: 'taskList', content })
const note = (title, folder, rows) => ({
  ...newNote(folder), title, body: { type: 'doc', content: [list(rows)] },
})

test('任务跨笔记分页，长清单每页最多 20 项，跨页检索使用原文序号', () => {
  const notes = [note('第一篇', '', [item('起点')]),
    note('开发计划', 'lab', Array.from({ length: 41 }, (_, i) => item('Task ' + i)))]
  const groups = createTaskIndex()(notes)
  const all = filterTasks(groups, 'todo', '')
  assert.equal(all.pages, 3)
  const pages = [1, 2, 3].map(p => taskPage(all.matches, p).flatMap(g => g.rows))
  assert.deepEqual(pages.map(rows => rows.length), [20, 20, 2])
  assert.deepEqual(pages.flat().slice(1).map(row => row.index), Array.from({ length: 41 }, (_, i) => i))
  const hits = filterTasks(groups, 'todo', ' TASK 40 ')
  assert.deepEqual(hits.counts, { todo: 1, done: 0, all: 1 })
  assert.equal(hits.matches[0].rows[0].index, 40)
  assert.equal(filterTasks(groups, 'all', '开发').counts.all, 41)
})

test('按文件夹与状态筛选，嵌套任务勾选后同步原文，正文替换后刷新', () => {
  const parent = item('验收')
  parent.content.push(list([item('测试', true), item('测试')]))
  const source = reactive(note('产品', 'lab', [parent]))
  const other = note('会议', '', [item('测试')])
  const index = createTaskIndex()
  const groups = index([source, other])
  const scope = new Set(['top', 'lab'])
  const result = filterTasks(groups, 'todo', '测试', scope)
  assert.deepEqual(result.counts, { todo: 1, done: 1, all: 2 })
  const row = result.matches[0].rows[0]
  assert.equal(row.index, 2)
  row.node.attrs.checked = true
  assert.equal(source.body.content[0].content[0].content[1].content[1].attrs.checked, true)
  assert.equal(filterTasks(index([source, other]), 'done', '测试', scope).counts.done, 2)
  assert.equal(filterTasks(groups, 'todo', '测试', new Set([''])).counts.todo, 1)
  source.body = note('产品', 'lab', [item('发布')]).body
  assert.equal(filterTasks(index([source]), 'all', '测试').matches.length, 0)
})
