import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat } from '../backend/assistant.ts'
import { cliHistory, historyKey, historyMessages } from '../backend/chatHistory.ts'
import { historyPair } from '../packages/shared/chatHistory.ts'
import { proposalState, savedSteps } from '../packages/shared/chatActivity.ts'

const prior = Array.from({ length: 14 }, (_, i) => ({ ask: '问题' + i, answer: '回复' + i }))
const local = historyPair({
  ask: '查询今天的任务', status: 'local', answer: '本地任务列表', tool: 'plan_find_tasks', toolState: 'done',
  steps: [
    { type: 'tool', name: 'Read', detail: '私有文件名', state: 'done', offset: 0, id: 'file:123' },
    { type: 'thought', summary: '公开摘要', offset: 0, start: 10, seconds: 3 },
  ],
})

test('API replays ordered roles beyond twelve turns, pairing each tool with a safe status', async t => {
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const data of req) raw += data
    requests.push(JSON.parse(raw))
    if (requests.length === 1) return res.writeHead(400).end()
    res.end(JSON.stringify({ choices: [{ message: { content: '完成' } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await chat({ url: 'http://127.0.0.1:' + server.address().port, model: 'test' }, '然后呢', '角色指令',
    { active: 'bot', tools: [], history: [...prior, local] })
  assert.equal(requests.length, 2)
  const messages = requests[0].messages
  assert.equal(messages[0].role, 'system')
  assert.match(messages[0].content, /^角色指令/)
  assert.deepEqual(messages.slice(1, 29).map(m => m.content), prior.flatMap(m => [m.ask, m.answer]))
  assert.deepEqual(messages.slice(-6).map(m => m.role), ['user', 'assistant', 'tool', 'assistant', 'tool', 'user'])
  assert.equal(messages.at(-1).content, '然后呢')
  for (const i of [30, 32]) assert.equal(messages[i].tool_calls[0].id, messages[i + 1].tool_call_id)
  assert.notEqual(messages[30].tool_calls[0].id, messages[32].tool_calls[0].id)
  assert.equal(messages[32].tool_calls[0].function.name, 'plan_find_tasks')
  assert.match(messages[33].content, /已完成/)
  assert.equal(requests[0].tools, undefined)
  assert.match(requests[1].messages.at(-2).content, /plan_find_tasks.*已完成/)
  assert.doesNotMatch(JSON.stringify(requests), /本地任务列表|私有文件名|公开摘要|file:123/)
})

test('handoffs retain their position, expired drafts stay inert and later state changes invalidate stale CLI sessions', () => {
  const steps = [
    { type: 'tool', name: '阅读助手', id: 'assistant-0', state: 'done', offset: 0 },
    { type: 'tool', name: '白板画师', id: 'assistant-1', state: 'done', offset: 4 },
    { type: 'tool', name: 'whiteboard_create', id: 'proposal-0', state: 'waiting', offset: 4 },
  ]
  const row = { ask: '概括文章，@白板画师 画图', answer: '文章重点', status: 'chat', steps }
  const waiting = historyPair(row)
  const data = JSON.parse(cliHistory([waiting], 4096).split('\n')[1])
  assert.deepEqual(data.map(m => m.role), ['user', 'assistant', 'tool', 'assistant', 'tool', 'assistant', 'tool'])
  assert.equal(data[3].content, '文章重点')
  assert.match(data[6].content, /等待用户确认/)
  assert.equal(savedSteps(steps).at(-1).state, 'expired')
  assert.equal(steps.at(-1).state, 'waiting')
  proposalState(steps, 0, 'cancelled')
  const cancelled = historyPair(row)
  assert.notEqual(historyKey([waiting]), historyKey([cancelled]))
  assert.match(cliHistory([cancelled], 4096), /已取消/)
  assert.equal(cliHistory([cancelled], 100), '')
  assert.deepEqual(historyMessages([cancelled, prior[0]], 100), historyMessages([prior[0]], 100))
})
