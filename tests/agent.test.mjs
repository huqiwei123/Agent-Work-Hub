import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { AgentData } from '../backend/agentData.ts'
import { cliChat, cliModels, cliSkills, codexImage, codexPrograms, detect } from '../backend/agentCli.ts'
import { chat } from '../backend/assistant.ts'
import { planReply } from '../backend/planDraft.ts'
import { finishSteps, recordStep, savedSteps } from '../packages/shared/chatActivity.ts'
import { apiModels, forTurn, newConnection, endpoint } from '../packages/shared/agent.ts'

test('model selection belongs to a turn and cannot change the provider defaults', () => {
  const api = { ...newConnection(), model: 'test', additionalModels: 'fast, test， deep, fast, ' }
  assert.deepEqual(apiModels(api), ['test', 'fast', 'deep'])
  assert.equal(forTurn(api, 'fast').model, 'fast')
  assert.equal(forTurn(api, 'fast', 'high').effort, 'high')
  assert.equal(forTurn(api, 'fast').effort, undefined)
  assert.equal(api.effort, undefined)
  assert.throws(() => forTurn(api, 'fast', 'max'), /强度/)
  assert.equal(forTurn(api, 'deep').model, 'deep')
  assert.equal(api.model, 'test')
  assert.throws(() => forTurn(api, 'removed'), /移除/)
  const cli = { ...api, kind: 'codex' }
  assert.equal(forTurn(cli, '').model, '')
  assert.equal(forTurn(cli, 'gpt-6.3-astra').model, 'gpt-6.3-astra')
  assert.throws(() => forTurn(cli, '--flag'), /无效/)
  assert.throws(() => forTurn(cli, 'other', '--flag'), /强度/)
  assert.throws(() => forTurn({ ...cli, kind: 'claude' }, 'sonnet', 'none'), /强度/)
})

test('API bases preserve gateways and full URLs are not expanded twice', () => {
  const config = newConnection()
  for (const suffix of ['', '/', '/chat/completions', '/chat/completions/']) {
    config.url = 'https://example.org/gateway/v1' + suffix + '?version=1'
    assert.equal(endpoint(config), 'https://example.org/gateway/v1/chat/completions?version=1')
  }
  config.full = true
  config.url = 'https://example.org/custom'
  assert.equal(endpoint(config), config.url)
  config.url = 'http://example.org'
  assert.throws(() => endpoint(config), /HTTPS/)
})

test('conversation history and CLI sessions are isolated by workspace', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'awh-agent-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const device = join(root, 'device')
  const files = join(root, 'other')
  mkdirSync(device)
  mkdirSync(files)
  const db = new AgentData(':memory:', device, root)
  db.save({ id: 'a', messages: [], title: '历史' })
  db.set('thread:a', 'local-session')
  const other = new AgentData(':memory:', device, files)
  assert.deepEqual(other.history(), [])
  assert.equal(other.get('thread:a'), undefined)
  assert.equal(db.history()[0].title, '历史')
  const chat = { id: 'a', connection: 'one', model: 'fast', effort: 'high', messages: [{ ask: '你好' }] }
  db.save(chat)
  db.save({ ...chat, model: 'deep', effort: 'medium' })
  assert.throws(() => db.save({ ...chat, connection: 'two' }), /固定提供商/)
  assert.throws(() => db.checkConnection('a', 'two'), /固定提供商/)
  assert.equal(db.history()[0].effort, 'medium')
  db.remove('a')
  assert.equal(db.get('thread:a'), undefined)
  assert.deepEqual(db.history(), [])
  db.close()
  other.close()
})

test('activity preserves event order, stops timers and keeps summaries out of saved history', () => {
  const steps = []
  recordStep(steps, { type: 'thinking' })
  recordStep(steps, { type: 'summary', text: '摘' })
  recordStep(steps, { type: 'summary', text: '要' })
  const tool = { type: 'tool', name: 'Read', id: 'a', state: 'running' }
  recordStep(steps, tool, 4)
  recordStep(steps, { ...tool, state: 'done' }, 4)
  recordStep(steps, { type: 'thinking' }, 4)
  finishSteps(steps)
  assert.deepEqual(steps.map(s => s.offset), [0, 4, 4])
  assert.equal(steps[1].state, 'done')
  assert.ok(steps[0].seconds >= 0 && steps[2].seconds >= 0)
  assert.doesNotMatch(JSON.stringify(savedSteps(steps)), /摘要/)
  assert.equal(steps[0].summary, '摘要')
})

test('未能交付的协作草稿不能继续显示等待确认', () => {
  const steps = []
  recordStep(steps, { type: 'tool', name: 'notebook_edit', id: 'proposal-0', state: 'waiting' })
  finishSteps(steps, 'failed')
  assert.equal(steps[0].state, 'failed')
})

test('对话接收纯图片、图文和流式图片，保留安全链接并拒绝本地文件', async t => {
  const base64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const url = 'data:image/png;base64,' + base64
  const image = { type: 'image_url', image_url: { url } }
  const remote = 'https://example.org/a.png'
  const messages = [
    { content: null, images: [image] },
    { content: [{ type: 'text', text: '结果' }, image] },
    { content: '![截图](' + url + ')' },
    { content: '![图片](' + remote + ')' },
    { images: [{ image_url: { url: 'file:///tmp/local.png' } }] },
    { images: [{ image_url: { url: 'https://localhost/a' } }] },
    { images: [{ b64_json: Buffer.from('<svg/>').toString('base64') }] },
  ]
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const message = messages.shift()
    if (message) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message }] }))
      return
    }
    assert.equal(JSON.parse(body).messages.at(-1).content[1].image_url.url, url)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const delta of [{ content: '示例' }, { images: [image] }, { content: [image] }])
      res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const api = { ...newConnection(), model: 'demo', url: 'http://127.0.0.1:' + server.address().port }
  const ask = () => chat(api, '图片')
  assert.deepEqual(await ask(), { text: '', images: [url] })
  assert.deepEqual(await ask(), { text: '结果', images: [url] })
  assert.deepEqual(await ask(), { text: '', images: [url] })
  assert.deepEqual(await ask(), { text: '', images: [remote] })
  await assert.rejects(ask(), /图片/)
  await assert.rejects(ask(), /公网/)
  await assert.rejects(ask(), /图片/)
  const chunks = []
  const result = await chat(api, '看图', '', { active: 'bot', tools: [], images: [url], delta: s => chunks.push(s) })
  assert.deepEqual(result, { text: '示例', images: [url] })
  assert.deepEqual(chunks, ['示例'])
})

test('快速模式独立于推理强度，只为启用的 GPT 请求发送优先级', async t => {
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const api = { ...newConnection(), model: 'gpt-6.3-astra', url: 'http://127.0.0.1:' + server.address().port }
  for (const fast of [true, false, undefined])
    await chat(forTurn(api, api.model, 'high', fast), '测试')
  assert.deepEqual(requests.map(r => r.service_tier), ['priority', undefined, undefined])
  assert.ok(requests.every(r => r.reasoning_effort === 'high'))
  assert.throws(() => forTurn({ ...api, model: 'other' }, 'other', undefined, true), /快速模式/)
  assert.throws(() => forTurn({ ...api, kind: 'claude' }, 'sonnet', undefined, true), /快速模式/)
  assert.throws(() => forTurn(api, api.model, undefined, 'true'), /快速模式/)
})

test('streaming handles split events, validated tool calls and cancellation', async (t) => {
  const server = createServer(async (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    function event(delta) {
      const line = 'data: ' + JSON.stringify({ choices: [{ delta }] }) + '\r\n\r\n'
      res.write(line.slice(0, 13))
      res.write(line.slice(13))
    }
    if (req.url === '/tool') {
      event({
        tool_calls: [
          { index: 0, type: 'function', function: { name: 'plan_find_tasks', arguments: '{"keyword":' } },
        ],
      })
      event({ tool_calls: [{ index: 0, function: { arguments: '"会议"}' } }] })
    } else {
      event({ reasoning_summary: '公开摘要', reasoning_content: '内部内容' })
      event({ content: '你' })
      if (req.url === '/stop') return
      event({ content: '好' })
    }
    res.end('data: [DONE]\n\n')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const url = 'http://127.0.0.1:' + server.address().port
  const chunks = []
  const ask = (path, extra) =>
    chat({ url: url + path, key: '', model: 'test' }, '测试', '', {
      tools: ['plan_find_tasks'],
      active: 'plan',
      delta: (v) => chunks.push(v),
      ...extra,
    })
  const activity = []
  assert.deepEqual(await ask('/', { report: event => activity.push(event) }), { text: '你好' })
  assert.deepEqual(activity, [{ type: 'summary', text: '公开摘要' }])
  assert.deepEqual(chunks, ['你', '好'])
  assert.deepEqual(await ask('/tool'), { action: { name: 'plan_find_tasks', args: { keyword: '会议' } } })
  for (const active of ['bot', 'notes'])
    await assert.rejects(ask('/tool', { active }), /工具不可用/)
  const controller = new AbortController()
  await assert.rejects(ask('/stop', { signal: controller.signal, delta: () => controller.abort() }), {
    name: 'AbortError',
  })
})

test('text-only API receives current app tool definitions and can propose one validated action', async (t) => {
  const tools = ['add_note', 'rename_note'].map(name => ({
    name, description: name === 'add_note' ? '添加便签' : '改名',
    parameters: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'], additionalProperties: false },
  }))
  const requests = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    requests.push(body)
    if (body.tools) return res.writeHead(422).end()
    const content = JSON.stringify({ rename_note: { title: '会议提纲' } })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const config = { url: 'http://127.0.0.1:' + server.address().port, model: 'test', key: '' }
  const result = await chat(config, '改名为会议提纲', '', { active: 'notes', tools })
  assert.equal(requests[0].tool_choice, 'auto')
  assert.equal(requests[1].tools, undefined)
  assert.ok(requests[1].messages[0].content.includes(JSON.stringify(tools)))
  assert.deepEqual(result, { action: { tool: 'rename_note', args: { title: '会议提纲' } } })
})

test(
  'Codex discovery ranks compatible installs, deduplicates links and respects a chosen path',
  { skip: process.platform === 'win32' },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'awh-codex-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    function install(dir, version, help = 'stdio') {
      mkdirSync(join(root, dir), { recursive: true })
      const path = join(root, dir, 'codex')
      writeFileSync(
        path,
        `#!/bin/sh
if [ "$1" = "--version" ]; then echo "codex-cli ${version}"; else echo "${help}"; fi
`,
        { mode: 0o700 }
      )
      return path
    }
    const npm = install('node_modules/old', '0.99.0')
    const desktop = install('ChatGPT.app/Contents', '0.167.0-alpha.4.1')
    const stable = install('stable', '0.167.0')
    const broken = install('broken', '1.0.0', 'incompatible')
    symlinkSync(npm, join(root, 'codex'))
    const entries = await codexPrograms(npm, [broken, join(root, 'codex'), desktop, npm, stable])
    assert.deepEqual(
      entries.map((p) => p.path),
      [stable, desktop, npm]
    )
    assert.equal(entries[1].source, 'ChatGPT 内置')
    assert.equal(entries[2].source, 'npm')
    assert.equal((await detect('codex', npm)).path, npm)
    assert.deepEqual(await codexPrograms('', [broken]), [])
  }
)

test(
  'CLI adapters stream through stdin, resume specific IDs, and refuse extra tools',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'awh cli-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const fake = `#!/usr/bin/env node
const args = process.argv.slice(2)
const codex = process.argv[1].endsWith('codex')
const emit = value => console.log(JSON.stringify(value))
const reply = prompt => prompt.endsWith('今晚十一点开会') && prompt.includes('plan_create_task')
  ? JSON.stringify({plan_create_task:{title:'会议',date:'2026-12-20',time:'23:00'}}) : prompt
if (args.includes('--version')) console.log(codex ? 'codex-cli 1.0' : '1.0 (Claude Code)')
else if (args.includes('--help')) console.log('stdio --strict-mcp-config --tools --setting-sources --disable-slash-commands --include-partial-messages')
else if (codex && args.slice(0,3).join(' ') === 'mcp list --json') {
  emit([{name:'notes',enabled:true,transport:{token:'private-value'}},{name:'other-server',enabled:false}])
}
else if (codex) {
  const mode = require('node:fs').readFileSync('mode','utf8')
  if (!args.includes('mcp_servers={"notes"={enabled=false},"other-server"={enabled=false}}') ||
      args.some(arg => arg.includes('private-value'))) process.exit(1)
  require('node:readline').createInterface({input:process.stdin}).on('line', line => {
    const {method,params,id} = JSON.parse(line)
    if (method === 'initialize' && mode === 'image' && !params.capabilities?.experimentalApi) process.exit(1)
    if (method === 'initialize') emit({id,result:{}})
    if (method === 'config/read') emit({id,result:{config:{model:'desktop-model',mcp_servers:{
      notes:{enabled:mode==='active'},'other-server':{enabled:false}
    }}}})
    if (method === 'mcpServerStatus/list') {
      const name = params.cursor ? 'other-server' : 'notes'
      const tools = params.cursor && mode==='tools' ? {unexpected:{}} : {}
      emit({id,result:{data:[{name,tools,resources:[],resourceTemplates:[]}],nextCursor:params.cursor?null:'next'}})
    }
    if (method === 'account/read') emit({id,result:{account:{type:'chatgpt'}}})
    if (method === 'skills/list') {
      if (!params.forceReload || params.cwds.length !== 1) process.exit(1)
      emit({id,result:{data:[{cwd:params.cwds[0],skills:[
        {name:'simplify',description:'精简代码',enabled:true,path:'/private/simplify/SKILL.md'},
        {name:'disabled',description:'隐藏',enabled:false,path:'/private/disabled/SKILL.md'}
      ]}]}})
    }
    if (method === 'model/list') {
      const data = params.cursor ? [{model:'cli-default',isDefault:true}] :
        [{model:'other',displayName:'Other',defaultReasoningEffort:'medium',serviceTiers:[{id:'priority'}],
          supportedReasoningEfforts:[{reasoningEffort:'medium'},{reasoningEffort:'high'},{reasoningEffort:'unknown'}]},
          {model:'internal',hidden:true}]
      emit({id,result:{data,nextCursor:params.cursor?null:'next'}})
    }
    if ((method === 'thread/start' || method === 'thread/resume' && params.threadId === 'abc') && args.includes('features.shell_tool=false')) {
      if (mode==='list') process.exit(1)
      if (mode==='image' && (!params.ephemeral || !params.experimentalRawEvents ||
          !params.developerInstructions.includes('image_generation') || params.developerInstructions.includes('只回复文字'))) process.exit(1)
      emit({id,result:{model:params.model,thread:{id:'abc'},sandbox:{type:'readOnly'},approvalPolicy:'never'}})
    }
    if (method === 'turn/steer') {
      if (params.threadId !== 'abc' || params.expectedTurnId !== 't' || params.input[0].text !== '改成绿色') process.exit(1)
      emit({id,result:{turnId:'t'}})
      emit({method:'item/agentMessage/delta',params:{delta:'绿色'}})
      emit({method:'turn/completed',params:{turn:{status:'completed',id:'t'}}})
    }
    if (method === 'turn/start') {
      if (params.threadId !== 'abc') process.exit(1)
      if (params.effort !== (params.input[0].text === '深度思考' ? 'high' : undefined)) process.exit(1)
      if (params.serviceTierForTurn !== (params.input[0].text === '深度思考' ? 'priority' : undefined)) process.exit(1)
      if (params.input[0].text === '$simplify 测试') {
        const skill = params.input[1]
        if (skill?.type !== 'skill' || skill.name !== 'simplify' || skill.path !== '/private/simplify/SKILL.md') process.exit(1)
      }
      if (params.input[0].text === '看图' && (params.input[1]?.type !== 'image' || params.input[1].url !== 'data:image/jpeg;base64,YQ==')) process.exit(1)
      if (mode==='unavailable') return emit({method:'turn/completed',params:{turn:{status:'failed',
        error:{message:"The model is not supported when using Codex with a ChatGPT account."}}}})
      emit({id,result:{turn:{id:'t'}}})
      if (params.input[0].text === '等待修正') return emit({method:'item/agentMessage/delta',params:{delta:'原方案'}})
      if (mode==='image') {
        const type = params.input[0].text
        if (type !== 'text') emit({
          method:type === 'raw' ? 'rawResponseItem/completed' : 'item/completed',
          params:{threadId:type === 'other' ? 'other' : 'abc',turnId:'t',
            item:{type:type === 'raw' ? 'image_generation_call' : 'imageGeneration',status:'completed',result:'image-data'}}
        })
      }
      emit({method:'item/started',params:{item:{type:'reasoning'}}})
      emit({method:'item/reasoning/textDelta',params:{delta:'内部内容'}})
      emit({method:'item/reasoning/summaryTextDelta',params:{delta:'公开摘要'}})
      emit({method:'item/completed',params:{item:{type:'reasoning',summary:['公开摘要']}}})
      emit({method:'item/started',params:{item:{type:'webSearch',id:'search'}}})
      emit({method:'item/completed',params:{item:{type:'webSearch',id:'search',status:'completed'}}})
      emit({method:'item/agentMessage/delta',params:{delta:reply(params.input[0].text)}})
      emit({method:'turn/completed',params:{turn:{status:'completed'}}})
    }
  })
} else if (args.includes('协作规则')) {
  if (!args.includes('--no-session-persistence') || !args.includes('--input-format')) process.exit(1)
  let turns = 0
  require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
    const req = JSON.parse(line)
    if (req.message.content !== '协作' + ++turns) process.exit(1)
    emit({ type:'result', session_id:'abc', result:req.message.content })
  })
} else if (!args.includes('--disable-slash-commands')) {
  if (!args.includes('--strict-mcp-config') || args[args.indexOf('--tools')+1] !== '' ||
      args[args.indexOf('--setting-sources')+1] !== '' || !args.includes('{"disableAllHooks":true}')) process.exit(1)
  require('node:readline').createInterface({input:process.stdin}).on('line', line => {
    const req = JSON.parse(line)
    if (req.type === 'control_request') emit({type:'control_response',response:{request_id:req.request_id,
      response:{commands:[{name:'simplify',description:'精简代码'},{name:'clear',description:'清空会话'}]}}})
    else if (Array.isArray(req.message.content)) {
      const [text, image] = req.message.content
      if (!args.includes('--no-session-persistence') || args.includes('--resume') ||
          image.source.media_type !== 'image/png' || image.source.data !== 'Yg==') process.exit(1)
      emit({type:'result',session_id:'abc',result:text.text})
    } else emit({type:'result',session_id:'abc',result:req.message.content})
  })
} else {
  const prompt = require('node:fs').readFileSync(0,'utf8')
  if (prompt === '深度思考' ? args[args.indexOf('--effort')+1] !== 'max' : args.includes('--effort')) process.exit(1)
  if (!args.includes('--strict-mcp-config') || args[args.indexOf('--tools')+1] !== '') process.exit(1)
  if (prompt === '应用提问' && args[args.indexOf('--append-system-prompt') + 1] !== '专属助手') process.exit(1)
  if (args.includes('--input-format')) {
    const req = JSON.parse(prompt)
    if (req.type === 'user') {
      const [text, image] = req.message.content
      if (req.message.role !== 'user' || image.type !== 'image' || image.source.type !== 'base64' ||
          image.source.media_type !== 'image/jpeg' || image.source.data !== 'YQ==') process.exit(1)
      emit({ type:'result', session_id:'abc', result:text.text })
      return
    }
    if (req.request.subtype !== 'initialize') process.exit(1)
    emit({type:'control_response',response:{request_id:req.request_id,response:{models:[
      {value:'default'}, {value:'sonnet',displayName:'Sonnet',supportsEffort:true,supportedEffortLevels:['low','max','unknown']}
    ]}}})
    return
  }
  const session_id = args.includes('--resume') ? args[args.indexOf('--resume')+1] : 'new'
  emit({type:'system',subtype:'init',session_id,tools:prompt==='reject'?['Bash']:[]})
  emit({type:'stream_event',event:{type:'content_block_start',content_block:{type:'thinking'}}})
  emit({type:'stream_event',event:{type:'content_block_delta',delta:{type:'thinking_delta',thinking:'内部内容'}}})
  emit({type:'stream_event',event:{type:'content_block_stop'}})
  emit({type:'stream_event',event:{delta:{text:reply(prompt)}}})
  emit({type:'result',session_id,result:reply(prompt)})
}`
    for (const kind of ['codex', 'claude']) {
      const path = join(root, kind)
      writeFileSync(path, fake, { mode: 0o700 })
      const chunks = []
      const events = []
      const run = (prompt, model = '') =>
        cliChat({ kind, path, model, report: e => events.push(e) }, prompt, root, 'abc', AbortSignal.timeout(5000), (x) => chunks.push(x))
      writeFileSync(join(root, 'mode'), 'list')
      assert.deepEqual(await cliSkills(kind, path, root, AbortSignal.timeout(5000)), [
        { name: 'simplify', description: '精简代码' },
      ])
      const models = await cliModels(kind, path, root, AbortSignal.timeout(5000))
      assert.deepEqual(
        models,
        kind === 'codex'
          ? [
              { id: 'other', label: 'Other', isDefault: false, efforts: ['medium','high'], defaultEffort: 'medium', fast: true },
              { id: 'cli-default', label: 'cli-default', isDefault: true },
            ]
          : [{ id: 'sonnet', label: 'Sonnet', isDefault: false, efforts: ['low','max'] }]
      )
      if (kind === 'codex') {
        writeFileSync(join(root, 'mode'), 'image')
        const draw = value => codexImage({ kind, path, model: 'other' }, value, root, AbortSignal.timeout(5000))
        for (const value of ['raw', 'item']) assert.equal((await draw(value)).image.result, 'image-data')
        const response = await cliChat({ kind, path, model: 'other', acceptImages: true }, 'item', root, undefined,
          AbortSignal.timeout(5000), () => {}, [], undefined, undefined, true)
        assert.deepEqual(response.pictures, [{ result: 'image-data' }])
        for (const value of ['text', 'other']) await assert.rejects(draw(value), /模型没有生图能力/)
      }
      writeFileSync(join(root, 'mode'), 'disabled')
      const turns = []
      const multi = await cliChat({ kind, path, model: '', followUp(text) {
        turns.push(text)
        if (turns.length < 3) return '协作' + (turns.length + 1)
      } }, '协作1', root, undefined, AbortSignal.timeout(5000), () => {}, [], undefined, '协作规则', true)
      assert.deepEqual(turns, ['协作1', '协作2', '协作3'])
      assert.equal(multi.session, 'abc')
      const skillTurn = skill => cliChat({ kind, path, model: '' }, kind === 'codex' ? '$simplify 测试' : '测试',
        root, 'abc', AbortSignal.timeout(5000), () => {}, [], skill)
      assert.equal((await skillTurn('simplify')).text, (kind === 'codex' ? '$' : '/') + 'simplify 测试')
      await assert.rejects(skillTurn(kind === 'codex' ? 'disabled' : 'clear'), /技能不可用/)
      const result = await run('测试 消息')
      assert.equal(result.text, '测试 消息')
      assert.equal(result.session, 'abc')
      assert.deepEqual(chunks, ['测试 消息'])
      assert.doesNotMatch(JSON.stringify(events), /内部内容/)
      assert.deepEqual(events.map(e => e.type), kind === 'codex'
        ? ['thinking', 'summary', 'summary', 'end', 'tool', 'tool'] : ['thinking', 'end'])
      const deep = forTurn({ kind, path }, models[0].id, kind === 'codex' ? 'high' : 'max', models[0].fast)
      assert.equal((await cliChat(deep, '深度思考', root, 'abc', AbortSignal.timeout(5000), () => {})).session, 'abc')
      if (kind === 'claude') {
        const answer = await cliChat({ kind, path, model: '' }, '应用提问', root, 'abc',
          AbortSignal.timeout(5000), () => {}, [], undefined, '专属助手')
        assert.equal(answer.text, '应用提问')
        const temp = await cliChat({ kind, path, model: '' }, '附件', root, undefined,
          AbortSignal.timeout(5000), () => {}, ['data:image/png;base64,Yg=='], 'simplify', undefined, true)
        assert.equal(temp.text, '/simplify 附件')
      }
      const card = await planReply('{"newTask":"今晚十一点开会"}', ['plan_create_task'], '2026-12-20',
        { kind, path, model: '' }, root, AbortSignal.timeout(5000))
      assert.equal(card.action.name, 'plan_create_task')
      assert.equal(card.action.args.time, '23:00')
      const imageReply = await cliChat({ kind, path, model: '' }, '看图', root, 'abc', AbortSignal.timeout(5000),
        () => {}, ['data:image/jpeg;base64,YQ=='])
      assert.equal(imageReply.text, '看图')
      if (kind === 'codex') {
        assert.equal(result.model, 'cli-default')
        const parts = [[], []]
        let receiver = 0, steer, accepted
        const corrected = await cliChat({ kind, path, model: '', onSteer: fn => { steer = fn } },
          '等待修正', root, undefined, AbortSignal.timeout(5000), chunk => {
            parts[receiver].push(chunk)
            if (!receiver) accepted = steer('改成绿色', () => { receiver = 1 })
          })
        assert.equal(await accepted, true)
        assert.deepEqual(parts, [['原方案'], ['绿色']])
        assert.equal(corrected.text, '绿色')
        assert.equal((await run('指定模型', 'other')).model, 'other')
        writeFileSync(join(root, 'mode'), 'unavailable')
        await assert.rejects(run('不可用', 'old'), /old.*下拉列表/)
        writeFileSync(join(root, 'mode'), 'active')
        await assert.rejects(run('不能发送'), /无法隔离/)
        writeFileSync(join(root, 'mode'), 'tools')
        await assert.rejects(run('不能发送'), /仍提供外部 MCP/)
        assert.deepEqual(chunks, ['测试 消息', '指定模型'])
      }
      if (kind === 'claude') await assert.rejects(run('reject'), /外部工具/)
    }
  }
)
