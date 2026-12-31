import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { Codex } from '../backend/codex.ts'
import { displayItem, history, models, pages, project, thread } from '../backend/codexHistory.ts'

test('Codex prefers native identity, then the closest directory, without promoting scratch folders', () => {
  const outer = project({ id: 'a', name: '项目', roots: [{ path: resolve('apps') }] })
  const inner = project({ id: 'b', name: '工作台', roots: [{ path: resolve('apps/codex') }] })
  const projects = new Map([['a', outer], ['b', inner]])
  const row = { cwd: resolve('apps/codex/test'), id: 'one', preview: '你好\n第二行', section: { name: 'Pinned' } }
  assert.equal(thread(row, projects, true).project, 'b')
  const linked = thread({ ...row, projectId: 'a' }, projects, true)
  assert.equal(linked.project, 'a')
  assert.equal(linked.title, '你好')
  assert.equal(linked.pinned, true)
  assert.equal(thread({ cwd: resolve('apps2') }, projects, true).project, 'other')
  assert.equal(thread({ cwd: resolve('scratch') }, projects, true).project, 'other')
  assert.equal(projects.size, 3)
  assert.equal(thread({ cwd: resolve('workspace') }, projects).project.startsWith('local:'), true)
})
test('Codex reads every catalog page and rejects a repeated cursor', async () => {
  const call = async (_, { cursor }) => cursor ? { data: [3] } : { data: [1, 2], nextCursor: 'next' }
  assert.deepEqual(await pages({ call }, 'thread/list'), [1, 2, 3])
  await assert.rejects(pages({ call: async () => ({ data: [], nextCursor: 'stuck' }) }, 'project/list'), /刷新/)
})
test('history keeps chronological order and never exposes raw tool data to the app', async () => {
  const call = async (method, params) => {
    assert.equal(method, 'thread/turns/list')
    assert.equal(params.cursor, 'before')
    assert.equal(params.itemsView, 'full')
    return { data: [{ id: '2', items: [{ type: 'agentMessage', id: 'a', text: '好的' }] },
      { id: '1', items: [{ type: 'userMessage', id: 'u', content: [
        { type: 'text', text: '你好' }, { type: 'image', url: 'https://untrusted.invalid/track' },
      ] }, { type: 'reasoning', text: 'internal' }] }], nextCursor: 'earlier' }
  }
  const { turns, cursor } = await history({ call }, 'abc', 'before')
  assert.equal(cursor, 'earlier')
  assert.deepEqual(turns.map(t => t.id), ['1', '2'])
  assert.deepEqual(turns[0].items, [{ id: 'u', kind: 'user', text: '你好', images: [] }])
  assert.equal(displayItem({ type: 'commandExecution', aggregatedOutput: 'a'.repeat(50000) }).detail.length, 16000)
  assert.equal(displayItem({ type: 'mcpToolCall', arguments: 'secret', tool: 'lookup' }).text, 'lookup')
})
test('Codex model chooser follows the local model and reasoning settings', async () => {
  const call = async method => method === 'config/read' ? { config: { model: 'chosen', model_reasoning_effort: 'high' } } :
    { data: [{ model: 'chosen', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }, { hidden: true }] }
  const choices = await models({ call })
  assert.equal(choices.length, 1)
  assert.equal(choices[0].primary, true)
  assert.equal(choices[0].defaultEffort, 'high')
})
test('a closed app cannot reopen a session or accept an approval', async () => {
  const instance = new Codex({ binary: () => { throw Error('unexpected process') } })
  await assert.rejects(instance.run({ action: 'approve', data: { id: 'forged', accept: true } }), /失效/)
  instance.close()
  await assert.rejects(instance.run({ action: 'send', data: {} }), /已关闭/)
})
