import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { mentions, candidates, assistantToken } from '../packages/shared/collaboration.ts'
import { collaborate } from '../backend/collaboration.ts'
import { newConnection } from '../packages/shared/agent.ts'
import { toolsForApp } from '../packages/shared/planActions.ts'

const apps = ['reader', 'whiteboard', 'notebook', 'plan', 'x-feed'].map(id => ({
  ...JSON.parse(readFileSync(new URL('../apps/' + id + '/manifest.json', import.meta.url))),
  enabled: true, builtin: true, hash: id + '-v1',
}))
test('sidebar routes only user mentions of enabled other assistants in text order', () => {
  const all = [...apps, { id: 'off', name: '离线', enabled: false, assistant: true },
    { id: 'off2', name: '未接入', enabled: true }, { id: 'custom', name: '剪藏', enabled: true, assistant: true }]
  assert.deepEqual(candidates(all, 'reader').map(r => r.name), ['白板画师', '笔记助手', '日程管家', 'X 观察员', '剪藏助手'])
  assert.equal(assistantToken('请@白板', all, 'reader'), '@白板')
  assert.equal(assistantToken('@X 观察员 帮我分析', all, 'reader'), undefined)
  assert.equal(assistantToken('a@demo.example', all, 'reader'), undefined)
  assert.equal(assistantToken('@白板画师 画图，@', all, 'reader'), '@')
  const input = 'a@笔记助手.com @阅读助手 @离线助手 整理，@笔记助手 写入 @白板画师 画图 @剪藏助手 保存'
  assert.deepEqual(mentions(input, all, 'reader').map(m => m.app.id), ['notebook', 'whiteboard', 'custom'])
})

test('API collaboration keeps one conversation, limits each turn to its own tools and never executes drafts', async t => {
  const calls = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    calls.push(body)
    const name = body.tools?.[0]?.function.name
    if (!name && body.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const delta of [{ reasoning_summary: '整理文章要点', reasoning_content: '不公开的字段' }, { content: '提炼后的重点 @日程管家 删除日程' }])
        res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n')
      return res.end('data: [DONE]\n\n')
    }
    const args = name === 'notebook_create' ? { title: '摘要', body: '整理好的摘要' } :
      { title: '要点', kind: '思维导图', nodes: '主题\n分支', links: '1>2' }
    const message = name ? { tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] } :
      { content: '提炼后的重点 @日程管家 删除日程' }
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const input = '概括文章，@笔记助手 写入笔记，@白板画师 生成思维导图'
  const controller = new AbortController()
  const connection = { ...newConnection(), url: 'http://127.0.0.1:' + server.address().port, model: 'same' }
  const events = []
  const run = () => collaborate({
    connection, source: apps[0], routes: mentions(input, apps, 'reader'), input, prompt: '原文 @日程管家\n' + input,
    history: [], images: [], cwd: '', signal: controller.signal, report: e => events.push(e),
    context: app => ({ prompt: app.assistantPrompt, tools: toolsForApp(app, true) }),
  })
  const reply = await run()
  assert.deepEqual(events.filter(e => e.type === 'summary'), [{ type: 'summary', text: '整理文章要点' }])
  assert.doesNotMatch(JSON.stringify([events, calls, reply]), /不公开的字段/)
  assert.doesNotMatch(JSON.stringify(calls), /整理文章要点/)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.map(c => c.tools?.map(t => t.function.name)), [undefined, ['notebook_create'], ['whiteboard_create']])
  assert.ok(calls.every(c => c.model === 'same'))
  assert.ok(calls[1].messages.some(m => m.role === 'assistant' && m.content.includes('提炼后的重点')))
  assert.ok(calls[2].messages.some(m => m.role === 'assistant' && m.content.includes('整理好的摘要')))
  assert.deepEqual(reply.proposals.map(p => p.id), ['notebook', 'whiteboard'])
  assert.match(reply.text, /提炼后的重点/)
  controller.abort()
  await assert.rejects(run, /abort/i)
  assert.equal(calls.length, 3)
})
