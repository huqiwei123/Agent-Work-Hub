import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../backend/workspace.ts'
import { defaultPolicy, toolsForApp } from '../packages/shared/planActions.ts'
import { candidates } from '../packages/shared/collaboration.ts'
import { requiresApproval, toolName } from '../packages/shared/assistantPolicy.ts'
import { readToolCall } from '../backend/assistant.ts'
import { guides } from '../frontend/src/toolGuides.ts'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'awh-policies-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const builtin = join(root, 'builtin')
  for (const id of ['plan', 'routine', 'notebook', 'reader', 'browser', 'x-feed', 'pdf', 'whiteboard', 'xmind']) {
    const dir = join(builtin, id)
    mkdirSync(dir, { recursive: true })
    copyFileSync(join('apps', id, 'manifest.json'), join(dir, 'manifest.json'))
    writeFileSync(join(dir, 'main.js'), 'void 0')
  }
  const ws = new Workspace(root, builtin, root)
  assert.deepEqual(ws.scan().issues, [])
  return ws
}

test('九个助手的提示词按工作空间保存，十五个工具的示例符合真实协议', t => {
  const ws = setup(t)
  const all = []
  for (const { info } of ws.bundles.values()) {
    const policy = defaultPolicy(info)
    const tools = ws.assistantTools(info.id, info.hash)
    for (const tool of tools) {
      const name = toolName(tool)
      all.push(name)
      assert.equal(policy.tools[name].approval, name !== 'plan_find_tasks')
      readToolCall([{ type: 'function', function: { name, arguments: JSON.stringify(guides[name][2]) } }], tools)
    }
    policy.prompt = '新角色 ' + info.id
    ws.saveAssistant(info.id, info.hash, policy)
    assert.equal(ws.assistantContext(info.id, info.hash, true).prompt, policy.prompt)
  }
  assert.equal(all.length, 15)
  assert.deepEqual(all.sort(), Object.keys(guides).sort())
  const other = join(ws.root, 'other')
  mkdirSync(other)
  const second = new Workspace(other, ws.builtin, ws.root)
  for (const app of second.scan().apps) assert.equal(app.policy, undefined)
  for (const app of ws.scan().apps) {
    assert.equal(ws.assistantContext(app.id, app.hash).prompt, '新角色 ' + app.id)
    ws.saveAssistant(app.id, app.hash, defaultPolicy(app), app.policyRevision)
    assert.equal(ws.assistantContext(app.id, app.hash).prompt, app.assistantPrompt)
  }
  assert.deepEqual(ws.assistantContext('bot'), { prompt: '', tools: [] })
})

test('工具按来源重新校验，关闭邀请不影响本应用，换包重置自动执行', t => {
  const ws = setup(t)
  const { info } = ws.app('notebook')
  const save = policy => ws.saveAssistant(info.id, info.hash, policy, info.policyRevision)
  const policy = defaultPolicy(info)
  for (const prompt of ['  ', '文'.repeat(2001)]) assert.throws(() => save({ ...policy, prompt }), /提示词/)
  policy.tools.notebook_delete.scope = 2
  assert.throws(() => save(policy), /工具配置/)
  policy.tools.notebook_delete.scope = 0
  policy.tools.notebook_create.approval = false
  policy.prompt = '保留用户角色'
  save(policy)
  const auto = { revision: info.policyRevision }
  ws.checkExecution('notebook', 'notebook_create', 'notebook_create', true, auto)
  assert.throws(() => ws.checkExecution('notebook', 'notebook_delete', 'notebook_delete', false, auto))
  assert.throws(() => ws.checkExecution('notebook', 'notebook_edit', 'notebook_edit', false, auto))
  assert.deepEqual(toolsForApp(info, true).map(toolName), ['notebook_create', 'notebook_edit'])
  policy.tools.notebook_edit.scope = 1
  save(policy)
  assert.deepEqual(toolsForApp(info, true).map(toolName), ['notebook_create'])
  policy.invitations = false
  save(policy)
  assert.throws(() => ws.assistantContext(info.id, info.hash, true))
  assert.throws(() => ws.checkExecution('notebook', 'notebook_create', 'notebook_create', false, auto))
  assert.deepEqual(candidates([info], 'plan'), [])
  assert.equal(ws.assistantTools(info.id, info.hash).length, 2)
  policy.enabled = false
  save(policy)
  assert.throws(() => ws.assistantContext(info.id, info.hash))
  assert.deepEqual(toolsForApp(info), [])
  assert.throws(() => ws.saveAssistant(info.id, info.hash, policy, auto.revision), /变化/)
  writeFileSync(join(ws.builtin, info.id, 'main.js'), 'void 1')
  ws.scan()
  const upgraded = ws.app(info.id).info.policy
  assert.equal(upgraded.enabled, false)
  assert.equal(upgraded.prompt, policy.prompt)
  assert.equal(upgraded.tools.notebook_create.approval, true)
  assert.equal(upgraded.tools.notebook_delete.scope, 0)
})

test('取消日程取依赖范围交集，并同时检查请求与最终操作的审批', t => {
  const ws = setup(t)
  const { info } = ws.app('plan')
  const policy = defaultPolicy(info)
  policy.tools.plan_cancel_task.approval = false
  policy.tools.plan_reopen_task.approval = false
  policy.tools.plan_delete_task.scope = 1
  ws.saveAssistant('plan', info.hash, policy)
  assert.ok(!ws.planTools(true).includes('plan_cancel_task'))
  assert.ok(ws.planTools().includes('plan_cancel_task'))
  assert.equal(requiresApproval(info, 'plan_cancel_task', 'plan_delete_task'), true)
  assert.equal(requiresApproval(info, 'plan_cancel_task', 'plan_reopen_task'), false)
  const auto = { revision: info.policyRevision }
  assert.throws(() => ws.checkExecution('plan', 'plan_cancel_task', 'plan_delete_task', false, auto))
  ws.checkExecution('plan', 'plan_cancel_task', 'plan_reopen_task', false, auto)
  policy.tools.plan_reopen_task.scope = 0
  ws.saveAssistant('plan', info.hash, policy, info.policyRevision)
  assert.ok(!ws.planTools().includes('plan_cancel_task'))
})
