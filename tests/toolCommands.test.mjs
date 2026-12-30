import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chat, planInstructions, readToolCall, toolsForTurn } from '../backend/assistant.ts'
import { commandParts, toolCommand, toolOptions, slashToken } from '../frontend/src/toolCommands.ts'
import { toolsForApp } from '../packages/shared/planActions.ts'
import { planTools } from '../packages/shared/model.ts'

const plan = { id: 'plan', assistant: true, enabled: true, builtin: true, assistantTools: planTools,
  permissions: ['storage.read', 'storage.write'] }
const tasks = toolsForApp(plan)

test('highlights only current app commands and preserves the exact draft', () => {
  const options = toolOptions(plan, tasks)
  const draft = '📅 请帮我/查询任务  明天\n/plan_create_task，开会\n'
  const parts = commandParts(draft, options)
  assert.equal(parts.map(part => part.text).join(''), draft)
  assert.deepEqual(parts.filter(part => part.tool), [
    { text: '/查询任务', tool: 'plan_find_tasks' },
    { text: '/plan_create_task', tool: 'plan_create_task' },
  ])
  for (const text of ['/新建笔记', '/查询', 'https://host/查询任务', '/查询任务/abc', '2026/12/30'])
    assert.deepEqual(commandParts(text, options), [{ text }])
  assert.deepEqual(commandParts('/查询任务', options, '/查询任务'), [{ text: '/查询任务', skill: '/查询任务' }])
})

test('assistant and tool icons follow the actual recipients while keeping the raw text', () => {
  const board = { ...plan, id: 'whiteboard' }
  const x = { ...plan, id: 'x-feed' }
  const apps = [plan, board, x]
  const parts = text => commandParts(text, toolOptions(plan, tasks), undefined, apps, 'plan')
  const text = '@白板画师 /查询任务 请问 @X 观察员'
  assert.deepEqual(parts(text), [
    { text: '@白板画师', assistant: 'whiteboard' }, { text: ' ' },
    { text: '/查询任务', tool: 'plan_find_tasks' }, { text: ' 请问 ' },
    { text: '@X 观察员', assistant: 'x-feed' },
  ])
  for (const raw of ['name@白板画师', '@日程管家', '@白板', '@', '/', 'https://host/查询任务'])
    assert.deepEqual(parts(raw), [{ text: raw }])
  assert.deepEqual(commandParts('@白板画师', []), [{ text: '@白板画师' }])
})

test('slash matches a command at the cursor without hijacking paths or dates', () => {
  assert.equal(slashToken('/'), '/')
  assert.equal(slashToken('明天 /新建'), '/新建')
  assert.equal(slashToken('第一行\n/plan_'), '/plan_')
  for (const text of ['https://host/path', '2026/12/30', 'C:/tmp', '/usr/bin', 'x/y', '/查询任务 '])
    assert.equal(slashToken(text), undefined)
  assert.deepEqual(toolCommand('明天 /新建任务 开会', plan, tasks), { name: 'plan_create_task', rest: '明天 开会' })
  assert.equal(slashToken('请帮我/'), '/')
  assert.equal(toolCommand('请帮我/查询任务 明天', plan, tasks).name, 'plan_find_tasks')
  assert.equal(toolCommand('/plan_find_tasks 今天', plan, tasks).name, 'plan_find_tasks')
  assert.equal(toolCommand('/查询任务 今天', plan, tasks, '/查询任务'), undefined)
  assert.throws(() => toolCommand('/新建任务 /删除任务', plan, tasks), /一个应用工具/)
})

test('only direct, authorized tools from this app can be selected for one turn', () => {
  const note = { name: 'notebook_edit', description: '修改正文', parameters: {} }
  const notebook = { ...plan, id: 'notebook', assistantTools: [note] }
  assert.equal(toolOptions(notebook, toolsForApp(notebook))[0].name, '/编辑笔记')
  assert.equal(toolOptions({ builtin: false }, [note])[0].name, '/notebook_edit')
  assert.deepEqual(toolsForApp({ ...notebook, enabled: false }), [])
  assert.equal(toolCommand('/编辑笔记', plan, tasks), undefined)
  assert.throws(() => toolsForTurn(tasks, note.name), /不可用/)
  assert.throws(() => toolsForTurn([], 'plan_find_tasks'), /不可用/)
  assert.deepEqual(toolsForTurn([note], note.name), [note])
  const selected = toolsForTurn(tasks, 'plan_find_tasks')
  assert.deepEqual(selected, ['plan_find_tasks'])
  assert.throws(() => readToolCall([{ type: 'function', function: { name: 'plan_delete_task', arguments: '{}' } }], selected), /不可用/)
  assert.equal(toolsForTurn(tasks), tasks)
  assert.match(planInstructions(toolsForTurn(tasks, 'plan_create_tasks')), /newTask/)
})

test('native and auto-only providers stay scoped to the same selected tool', async t => {
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    requests.push(JSON.parse(raw))
    if (requests.length === 1) return res.writeHead(422).end()
    const call = { type: 'function', function: { name: 'plan_find_tasks', arguments: '{"keyword":"会议"}' } }
    res.end(JSON.stringify({ choices: [{ message: { tool_calls: [call] } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const requestedTool = 'plan_find_tasks'
  const config = { url: 'http://127.0.0.1:' + server.address().port, model: 'test', key: '' }
  const result = await chat(config, '/查询任务 会议', '', {
    active: 'plan', requestedTool, tools: toolsForTurn(tasks, requestedTool),
  })
  assert.deepEqual(result.action, { name: requestedTool, args: { keyword: '会议' } })
  assert.deepEqual(requests.map(r => r.tool_choice), [{ type: 'function', function: { name: requestedTool } }, 'auto'])
  for (const r of requests) assert.deepEqual(r.tools.map(t => t.function.name), [requestedTool])
})
