import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat, planInstructions, readToolCall } from '../backend/assistant.ts'
import { planReply } from '../backend/planDraft.ts'
import { planTools } from '../packages/shared/model.ts'
import { applyChange, availableTools, findTasks, proposeChange, taskFields } from '../packages/shared/planActions.ts'
import { localPlan } from '../packages/shared/localPlan.ts'
import { schedule } from '../packages/shared/schedule.ts'

const day = '2026-12-15'
const meeting = { title: '会议', date: day, time: '17:00', end: '18:00' }
const create = { name: 'plan_create_task', args: meeting }
const lines = ['今天下午2点到3点 AWH项目开发', '下午3点到5点 年终述职准备', '晚上7点到9点半 AWH项目开发']
const tasks = [
  { title: 'AWH项目开发', date: day, time: '14:00', end: '15:00' },
  { title: '年终述职准备', date: day, time: '15:00', end: '17:00' },
  { title: 'AWH项目开发', date: day, time: '19:00', end: '21:30' },
]
const batch = { name: 'plan_create_tasks', args: { tasks } }

test('multiple local intervals stay ordered and keep repeats, dates and distinct IDs', () => {
  for (const separator of ['\n', '；', '，']) assert.deepEqual(localPlan(lines.join(separator), day), batch)
  const tomorrow = localPlan('明天下午2点到3点开发\n下午3点到5点述职\n后天上午9点到10点开会', day)
  assert.deepEqual(tomorrow.args.tasks.map(t => t.date), ['2026-12-16', '2026-12-16', '2026-12-17'])
  assert.equal(localPlan(lines[0] + '\n删除会议', day), undefined)
  assert.equal(localPlan(lines[0] + '\n剩下再说', day), undefined)
  const rows = applyChange([], proposeChange([], batch, 'hash'))
  assert.equal(new Set(rows.map(t => t.id)).size, 3)
  assert.deepEqual(rows.map(taskFields), tasks)
  assert.ok(rows.every(t => !t.done))
})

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

test('connected task creation uses the corrected sentence and accepts only a validated card', async (t) => {
  const input = '创建一个任务死一点今天晚上十一点到十一点半进行一个会议'
  const normalized = '今天晚上十一点到十一点半开会'
  const today = '2026-12-20'
  const fields = { title: '会议', date: today, time: '23:00', end: '23:30' }
  assert.equal(localPlan(normalized, day, false), undefined)
  assert.equal(localPlan('搜索会议', day, false).name, 'plan_find_tasks')
  const requests = []
  let content = JSON.stringify({ newTask: normalized })
  const server = createServer(async (req, res) => {
    let data = ''
    for await (const chunk of req) data += chunk
    requests.push(JSON.parse(data))
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const config = { kind: 'api', url: 'http://127.0.0.1:' + server.address().port, model: 'test', key: '' }
  const signal = AbortSignal.timeout(5000)
  const first = await chat(config, input, '用户偏好', { active: 'plan', tools: planTools, planMode: planInstructions(planTools), today })
  assert.match(requests[0].messages[0].content, /newTask/)
  assert.match(requests[0].messages[0].content, /今晚11点到11点半的会议取消/)
  const cancel = requests[0].tools.find(t => t.function.name === 'plan_cancel_task').function
  assert.match(cancel.description, /未完成则提议删除，已完成则只撤销完成标记/)
  assert.deepEqual(cancel.parameters.properties.reference.enum, ['last', 'current', 'next'])
  assert.ok(!requests[0].tools.some(t => t.function.name.startsWith('plan_create_')))
  const draft = (text = first.text) => planReply(text, planTools, today, config, '', signal)
  content = JSON.stringify({ plan_create_task: fields })
  assert.deepEqual(await draft(), { normalized, action: { name: create.name, args: fields } })
  assert.deepEqual(requests[1].tools.map(t => t.function.name), [create.name])
  assert.deepEqual(requests[1].messages.slice(1), [{ role: 'user', content: normalized }])
  assert.doesNotMatch(JSON.stringify(requests[1]), /死一点|用户偏好/)
  for (const text of ['你想安排几点？', '好的，已取消。', '普通回答', '示例 ' + first.text])
    assert.deepEqual(await draft(text), { text })
  await assert.rejects(planReply(first.text, planTools, today, config, '', AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(requests.length, 2)
  content = JSON.stringify({ question: '请确认会议日期。' })
  assert.deepEqual(await draft(), { text: '请确认会议日期。' })
  for (content of ['已添加到工作规划', '{"plan_schedule_today":{}}',
    JSON.stringify({ plan_create_task: { ...fields, end: '11:30' } }),
    JSON.stringify({ plan_create_task: { ...fields, id: 'unsafe' } })])
    await assert.rejects(draft())

  const many = JSON.stringify({ newTask: lines })
  content = JSON.stringify({ plan_create_tasks: { tasks } })
  assert.deepEqual(await draft(many), { normalized: lines.join('\n'), action: batch })
  assert.deepEqual(requests.at(-1).tools.map(t => t.function.name), [batch.name])
  assert.deepEqual(requests.at(-1).messages.slice(1), [{ role: 'user', content: lines.join('\n') }])
  assert.doesNotMatch(requests.at(-1).messages[0].content, /一次一项|只生成一项/)
  await assert.rejects(draft(content), /不可用/)
  await assert.rejects(planReply(many, [create.name], today, config, '', signal), /不可用/)
  for (const invalid of [[], [''], [lines[0], 1]]) await assert.rejects(draft(JSON.stringify({ newTask: invalid })))
  for (const invalid of [tasks.slice(0, 2), [...tasks, fields], [tasks[0], tasks[1], { ...tasks[2], end: '18:00' }],
    [tasks[0], tasks[1], { ...tasks[2], date: '2026-02-29' }], [tasks[0], tasks[1], { ...tasks[2], id: 'unsafe' }]]) {
    content = JSON.stringify({ plan_create_tasks: { tasks: invalid } })
    await assert.rejects(draft(many))
  }
})

test('offline task commands distinguish deleting, completing and undoing completion', () => {
  const args = { title: '会议', date: day, time: '17:00' }
  assert.deepEqual(localPlan('把今天下午五点的会议标记为已完成', day), { name: 'plan_complete_task', args })
  assert.deepEqual(localPlan('请将今天 17:00 的「会议」恢复为未完成', day), { name: 'plan_reopen_task', args })
  assert.deepEqual(localPlan('删除今天17:00的会议', day), { name: 'plan_delete_task', args })
  assert.equal(localPlan('取消完成会议', day).name, 'plan_reopen_task')
  assert.equal(localPlan('取消会议的完成标记', day).name, 'plan_reopen_task')
  assert.equal(localPlan('把会议标记为未完成', day).name, 'plan_reopen_task')
  assert.equal(localPlan('取消会议', day).name, 'plan_cancel_task')
  for (const text of ['取消', '取消完成', '取消操作', '今晚11点的会议别取消', '不要删除会议', '删除今天的日程', '删除所有会议', '会议完成了吗？'])
    assert.equal(localPlan(text, day), undefined)
  assert.equal(localPlan('删除会议', day, false), undefined)
})

test('cancelling a meeting uses the full time range and stored status, never an inferred completion', () => {
  const now = new Date(day + 'T22:30:00')
  const args = { title: '会议', date: day, time: '23:00', end: '23:30' }
  const action = { name: 'plan_cancel_task', args }
  for (const text of ['今晚11点到11点半的会议取消。', '取消今晚十一点到十一点半的会议', '请把今晚11:00–11:30的会议取消掉'])
    assert.deepEqual(localPlan(text, day, false), action)
  const item = { ...args, id: 'a', done: false, body: '保留备注' }
  const other = { ...item, id: 'b', end: '23:45' }
  const done = { ...item, done: true }
  const remove = proposeChange([item, other], action, 'hash', now)
  assert.equal(remove.operation.name, 'plan_delete_task')
  assert.deepEqual(applyChange([item, other], remove), [other])
  assert.throws(() => applyChange([done, other], remove), /变化/)
  const reopen = proposeChange([done, other], action, 'hash', now)
  assert.equal(reopen.operation.name, 'plan_reopen_task')
  const reopened = applyChange([done, other], reopen)
  assert.deepEqual(reopened, [{ ...item, changed: reopened[0].changed }, other])
  assert.equal(proposeChange([{ ...item, title: '开会' }], action, 'hash', now).original.id, item.id)
  assert.throws(() => proposeChange([other], action, 'hash', now), /没有找到/)
  assert.throws(() => proposeChange([item], { name: 'plan_reopen_task', args }, 'hash', now), /已经是未完成/)
  assert.equal(proposeChange([done], { name: 'plan_delete_task', args }, 'hash', now).operation.name, 'plan_delete_task')
})

test('relative task references use the local clock and the last unique result in this session', () => {
  const now = new Date(day + 'T17:30:00')
  const a = { ...meeting, id: 'a', done: true }
  const b = { ...meeting, id: 'b', time: '18:00', end: '18:30', done: false }
  const c = { ...meeting, id: 'c', time: '19:00', end: '19:30', done: false }
  const rows = [c, a, b]
  const current = localPlan('取消正在进行的会议', day, false)
  const next = localPlan('下一场会议取消', day, false)
  const last = localPlan('把刚才那个取消', day, false)
  assert.equal(proposeChange(rows, current, 'hash', now).operation.name, 'plan_reopen_task')
  const remove = proposeChange(rows, next, 'hash', now)
  assert.equal(remove.original.id, b.id)
  assert.deepEqual(applyChange(rows, remove), [c, a])
  assert.throws(() => proposeChange([...rows, { ...b, id: 'dup' }], next, 'hash', now), /多个/)
  assert.throws(() => proposeChange(rows, last, 'hash', now, findTasks(rows, {}).taskId), /上一项/)
  const id = findTasks([c], { keyword: '会议' }).taskId
  assert.equal(proposeChange(rows, last, 'hash', now, id).original.id, c.id)
  assert.throws(() => proposeChange([a, b], last, 'hash', now, id), /没有找到/)
})

test('API and text-only plan tools validate one explicit target before changing local data', async () => {
  const original = { ...meeting, id: 'a', tag: 'team', priority: 'urgent', body: '保留', done: false }
  const other = { ...original, id: 'b', time: '19:00', end: '20:00' }
  const rows = [original, other]
  const args = { title: meeting.title, date: day, time: meeting.time }
  const call = (name, target) => [{ type: 'function', function: { name, arguments: JSON.stringify(target) } }]
  const fromText = (name, allowed = planTools) =>
    planReply(JSON.stringify({ [name]: args }), allowed, day, {}, '', AbortSignal.timeout(5000))
  for (const name of ['plan_cancel_task', 'plan_complete_task', 'plan_reopen_task', 'plan_delete_task']) {
    const action = readToolCall(call(name, args), planTools)
    assert.deepEqual(await fromText(name), { action })
    await assert.rejects(fromText(name, ['plan_find_tasks']), /不可用/)
    for (const target of [{}, { date: day }, { time: '17:00' }, { ...args, id: 'a' },
      { ...args, done: true }, { ...args, date: '2026-02-29' }, { ...args, time: '25:00' },
      { ...args, end: '16:30' }, { title: '会议', end: '18:00' }, { reference: 'any' }])
      assert.throws(() => readToolCall(call(name, target), planTools))
    assert.throws(() => proposeChange(rows, { name, args: { title: '会议', date: day } }, 'hash'), /多个/)
    assert.throws(() => proposeChange(rows, { name, args: { title: '会' } }, 'hash'), /没有找到/)
  }
  const complete = proposeChange(rows, { name: 'plan_complete_task', args }, 'hash')
  const completed = applyChange(rows, complete)
  assert.equal(original.done, false)
  assert.deepEqual(completed, [{ ...original, done: true, changed: completed[0].changed }, other])
  assert.throws(() => applyChange(completed, complete), /变化/)
  assert.throws(() => proposeChange(completed, complete.operation, 'hash'), /已经完成/)
  const reopen = proposeChange(completed, { name: 'plan_reopen_task', args }, 'hash')
  const reopened = applyChange(completed, reopen)
  assert.deepEqual(reopened, [{ ...original, changed: reopened[0].changed }, other])
  const remove = proposeChange(reopened, { name: 'plan_delete_task', args: { date: day, time: '17:00' } }, 'hash')
  assert.throws(() => applyChange([...reopened, { ...original, id: 'new' }], remove), /多个/)
  assert.throws(() => applyChange([{ ...original, body: '更新' }, other], remove), /变化/)
  assert.deepEqual(applyChange(reopened, remove), [other])
  assert.throws(() => applyChange([other], remove), /变化/)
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
  for (const missing of ['plan_delete_task', 'plan_reopen_task']) {
    const tools = availableTools({ ...app, permissions: ['storage.read', 'storage.write'],
      assistantTools: planTools.filter(t => t !== missing) })
    assert.ok(!tools.includes('plan_cancel_task'))
  }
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
    assert.equal(requests[0].tools.length, planTools.length)
    assert.equal(requests[1].tools, undefined)
    await chat(config, '连接测试')
    assert.deepEqual(requests[2], { model: 'test', messages: [{ role: 'user', content: '连接测试' }], stream: false })
  } finally {
    server.close()
  }
})
