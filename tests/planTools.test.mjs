import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat, readToolCall } from '../backend/assistant.ts'
import { planTools } from '../packages/shared/model.ts'
import { applyChange, availableTools, proposeChange, taskFields } from '../packages/shared/planActions.ts'
import { localPlan } from '../packages/shared/localPlan.ts'
import { schedule } from '../packages/shared/schedule.ts'

const day = '2026-12-15'
const meeting = { title: '会议', date: day, time: '17:00', end: '18:00' }
const create = { name: 'plan_create_task', args: meeting }

test('offline meeting drafts honor local dates, duration, AM/PM and explicit times', () => {
  assert.deepEqual(localPlan('今天5点开一个小时的会议', day), create)
  assert.deepEqual(localPlan('今天17:00–18:00 开会', day), create)
  assert.deepEqual(localPlan('明天下午三点半开一个半小时的会', day).args,
    { title: '会议', date: '2026-12-16', time: '15:30', end: '17:00' })
  assert.equal(localPlan('后天上午五点开会', day).args.time, '05:00')
  assert.equal(localPlan('明天下午三点开一小时发布评审会', day).args.title, '发布评审会')
  assert.equal(localPlan('今天5点开会吗？', day), undefined)
  assert.equal(localPlan('今天下午五点不要开会', day), undefined)
  assert.equal(localPlan('搜索会议', day).name, 'plan_find_tasks')
  assert.deepEqual(localPlan('明天有哪些任务？', day), { name: 'plan_find_tasks', args: { date: '2026-12-16' } })
  assert.equal(localPlan('帮我安排今天的工作', day).name, 'plan_schedule_today')
  assert.throws(() => localPlan('今天23:30开一个小时的会', day))
})

test('validate model calls before proposing anything and restrict them to advertised tools', () => {
  const call = (args, name = create.name) => ({ type: 'function', function: { name, arguments: JSON.stringify(args) } })
  assert.deepEqual(readToolCall([call(meeting)], planTools), create)
  for (const calls of [
    [], [call(meeting), call(meeting)], [call(meeting, 'put')],
    [call({ ...meeting, id: 'existing' })], [call({ ...meeting, time: '25:00' })],
    [call({ ...meeting, date: '2026-02-29' })], [call({ ...meeting, title: ' ' })],
    [call({ originalTitle: '会议' }, 'plan_update_task')],
    [{ type: 'function', function: { name: create.name, arguments: '{' } }],
  ]) assert.throws(() => readToolCall(calls, planTools))
  assert.throws(() => readToolCall([call(meeting)], ['plan_find_tasks']))
  for (const end of ['16:59', '17:00', '25:01', 42]) assert.throws(() => taskFields({ ...meeting, end }))
})

test('only a declared, trusted app with matching storage permissions contributes tools', () => {
  const app = { builtin: true, enabled: true, assistant: true, id: 'plan', assistantTools: planTools, permissions: ['storage.read'] }
  assert.deepEqual(availableTools({ ...app, assistant: false }), [])
  assert.deepEqual(availableTools(app), ['plan_find_tasks'])
  for (const patch of [{ builtin: false }, { enabled: false }, { id: 'other' }, { assistantTools: undefined }, { permissions: ['storage.write'] }])
    assert.deepEqual(availableTools({ ...app, ...patch }), [])
})

test('rescheduling a unique task retains its duration and other properties and rejects stale edits', () => {
  const item = { ...meeting, id: 'one', tag: 2, body: '保留', done: true }
  const action = { name: 'plan_update_task', args: { originalTitle: '会议', time: '19:00' } }
  assert.throws(() => proposeChange([item, { ...item, id: 'two' }], action, 'hash'), /同名/)
  const proposal = proposeChange([item], action, 'hash')
  assert.throws(() => applyChange([{ ...item, title: '名称变了' }], proposal), /变化/)
  const [after] = applyChange([item], proposal)
  assert.deepEqual(after, { ...item, time: '19:00', end: '20:00', changed: after.changed })
})

test('automatic planning preserves fixed appointments and avoids overlapping them', () => {
  const rows = [{ ...meeting, id: 'meeting' }, { id: 'a', date: day }, { id: 'b', date: day }]
  const draft = schedule(rows, day, new Date(day + 'T16:30:00'))
  assert.deepEqual(draft.map(t => [t.id, t.time, t.end]), [['a','16:30','17:00'], ['b','18:00','18:30']])
})

test('text-only endpoints retry without tools and ordinary model tests stay isolated', async () => {
  const requests = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    const body = JSON.parse(text)
    requests.push(body)
    if (body.tools) return res.writeHead(400).end()
    res.end(JSON.stringify({ choices: [{ message: { content: '回答' } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const config = { url: 'http://127.0.0.1:' + server.address().port, model: 'test', key: '' }
    const reply = await chat(config, '你好', undefined, { active: 'plan', tools: planTools })
    assert.deepEqual(reply, { text: '回答' })
    assert.equal(requests[0].tools.length, 4)
    assert.equal(requests[1].tools, undefined)
    await chat(config, '连接测试')
    assert.deepEqual(requests[2], { model: 'test', messages: [{ role: 'user', content: '连接测试' }], stream: false })
  } finally {
    server.close()
  }
})
