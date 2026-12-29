import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, reactive, ref } from 'vue'
import { newNote } from '../apps/notebook/book.ts'
import { useTagTasks } from '../apps/notebook/tagTasks.ts'

function setup(t, save) {
  const book = reactive({ notes: ['甲', '乙'].map(title => ({ ...newNote(), title })) })
  const requests = [], cancelled = []
  globalThis.window = { awh: { async builtin(action, request) {
    assert.equal(action, 'notebookAI')
    if (request.cancel) return cancelled.push(request.cancel)
    const { promise, resolve } = Promise.withResolvers()
    requests.push({ ...request, resolve })
    return promise
  } } }
  const scope = effectScope()
  t.after(() => { scope.stop(); delete globalThis.window })
  const api = scope.run(() => useTagTasks(book, ref(false), save))
  return { ...api, start: note => api.generate(note, book.notes, []), notes: book.notes, requests, cancelled, scope }
}

test('两篇笔记同时生成，逆序完成且分别合并手动修改，同篇不重复提交', async t => {
  const saved = []
  const { start, tasks, requests, notes: [a, b] } = setup(t, async note => !!saved.push(note.title))
  a.tags = ['旧标签']
  const first = start(a)
  const second = start(b)
  await start(a)
  assert.equal(requests.length, 2)
  assert.notEqual(requests[0].id, requests[1].id)
  a.tags = ['手动']
  requests[1].resolve('["乙主题"]')
  await second
  assert.equal(tasks.get(a).status, '生成中')
  assert.equal(tasks.get(b).status, '已完成')
  requests[0].resolve('["旧标签","甲主题"]')
  await first
  assert.deepEqual(a.tags, ['手动', '甲主题'])
  assert.deepEqual(b.tags, ['乙主题'])
  assert.deepEqual(saved, ['乙', '甲'])
})

test('取消一个任务不影响其他文章，过期结果不会覆盖重试，关闭笔记本清理任务', async t => {
  const { start, tasks, requests, cancelled, dismiss, scope, notes: [a, b] } = setup(t, async () => true)
  const first = start(a)
  const second = start(b)
  dismiss(a)
  assert.deepEqual(cancelled, [requests[0].id])
  const retry = start(a)
  requests[0].resolve('["旧结果"]')
  await first
  assert.equal(tasks.get(a).id, requests[2].id)
  assert.equal(a.tags, undefined)
  b.readOnly = true
  await nextTick()
  assert.deepEqual(cancelled, [requests[0].id, requests[1].id])
  scope.stop()
  assert.equal(cancelled.at(-1), requests[2].id)
  for (const r of requests.slice(1)) r.resolve('["迟到"]')
  await Promise.all([second, retry])
  assert.equal(tasks.size, 0)
  assert.ok(!a.tags && !b.tags)
})

test('内容变化、移入加密文件夹或保存失败时不写入生成结果', async t => {
  const { start, tasks, requests, notes } = setup(t, async () => false)
  const [a, b] = notes
  a.tags = ['原有']
  const first = start(a)
  a.title = '新标题'
  requests[0].resolve('["过期"]')
  await first
  assert.match(tasks.get(a).message, /更改/)
  const retry = start(a)
  const second = start(b)
  notes.pop()
  await nextTick()
  requests[1].resolve('["新增"]')
  requests[2].resolve('["移入加密文件夹"]')
  await Promise.all([retry, second])
  assert.equal(tasks.has(b), false)
  assert.equal(b.tags, undefined)
  assert.match(tasks.get(a).message, /保存失败/)
  assert.deepEqual(a.tags, ['原有'])
})
