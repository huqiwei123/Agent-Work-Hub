import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { AgentData } from '../backend/agentData.ts'
import { cliChat, cliModels, codexPrograms, detect } from '../backend/agentCli.ts'
import { chat } from '../backend/assistant.ts'
import { apiModels, forTurn, newConnection, endpoint } from '../packages/shared/agent.ts'

test('model selection belongs to a turn and cannot change the provider defaults', () => {
  const api = { ...newConnection(), model: 'test', additionalModels: 'fast, test， deep, fast, ' }
  assert.deepEqual(apiModels(api), ['test', 'fast', 'deep'])
  assert.equal(forTurn(api, 'fast').model, 'fast')
  assert.equal(forTurn(api, 'deep').model, 'deep')
  assert.equal(api.model, 'test')
  assert.throws(() => forTurn(api, 'removed'), /移除/)
  const cli = { ...api, kind: 'codex' }
  assert.equal(forTurn(cli, '').model, '')
  assert.equal(forTurn(cli, 'gpt-6.3-astra').model, 'gpt-6.3-astra')
  assert.throws(() => forTurn(cli, '--flag'), /无效/)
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

test('file selection enforces scope, version, ranges and workspace isolation', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'awh-files-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = new AgentData(':memory:', mkdirSync(join(root, 'device'), { recursive: true }), root)
  const files = join(root, '资料')
  mkdirSync(join(files, '组一'), { recursive: true })
  mkdirSync(join(files, '.awh'))
  writeFileSync(join(files, '.awh', 'private.txt'), 'private')
  writeFileSync(join(files, 'same.md'), 'other')
  const path = '组一/same.md'
  writeFileSync(join(files, path), '开始内容结束')
  writeFileSync(join(root, 'outside.txt'), 'outside')
  if (process.platform !== 'win32') symlinkSync(root, join(files, 'outside'))
  db.bind(files)
  assert.deepEqual((await db.files()).files.sort(), ['same.md', path])
  for (const invalid of ['../outside.txt', '.awh/private.txt', 'outside/outside.txt'])
    assert.throws(() => db.preview(invalid))
  const file = { path, version: db.preview(path).version, start: 2, end: 4 }
  const prompt = db.attach('问题', [file])
  assert.match(prompt, /内容/)
  assert.doesNotMatch(prompt, /组一|其他|开始|结束|other|private/)
  const otherFile = { ...file, path: 'same.md', version: db.preview('same.md').version }
  const pair = db.attach('对照', [file, otherFile])
  assert.ok(pair.includes('same.md (1)') && pair.includes('same.md (2)'))
  assert.doesNotMatch(pair, /组一/)
  assert.throws(() => db.attach('问题', [{ ...file, end: 100 }]))
  db.bind(files)
  assert.throws(() => db.attach('问题', [file]), /已更新/)
  file.version = db.preview(path).version
  writeFileSync(join(files, path), '已替换')
  assert.throws(() => db.attach('问题', [file]), /已更新/)
  db.save({ id: 'a', messages: [], title: '历史' })
  db.set('thread:a', 'local-session')
  const other = new AgentData(':memory:', join(root, 'device'), files)
  assert.deepEqual(other.history(), [])
  assert.equal(other.get('folder'), undefined)
  assert.equal(other.get('thread:a'), undefined)
  assert.equal(db.history()[0].title, '历史')
  db.remove('a')
  assert.equal(db.get('thread:a'), undefined)
  assert.deepEqual(db.history(), [])
  db.bind('')
  assert.throws(() => db.preview(path))
  db.close()
  other.close()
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
  assert.deepEqual(await ask('/'), { text: '你好' })
  assert.deepEqual(chunks, ['你', '好'])
  assert.deepEqual(await ask('/tool'), { action: { name: 'plan_find_tasks', args: { keyword: '会议' } } })
  for (const active of ['bot', 'notes'])
    await assert.rejects(ask('/tool', { active }), /工具不可用/)
  const controller = new AbortController()
  await assert.rejects(ask('/stop', { signal: controller.signal, delta: () => controller.abort() }), {
    name: 'AbortError',
  })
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
    if (method === 'model/list') {
      const data = params.cursor ? [{model:'cli-default',isDefault:true}] :
        [{model:'other',displayName:'Other'},{model:'internal',hidden:true}]
      emit({id,result:{data,nextCursor:params.cursor?null:'next'}})
    }
    if (method === 'thread/resume' && params.threadId === 'abc' && args.includes('features.shell_tool=false')) {
      if (mode==='list') process.exit(1)
      emit({id,result:{model:params.model,thread:{id:'abc'},sandbox:{type:'readOnly'},approvalPolicy:'never'}})
    }
    if (method === 'turn/start') {
      if (mode==='unavailable') return emit({method:'turn/completed',params:{turn:{status:'failed',
        error:{message:"The model is not supported when using Codex with a ChatGPT account."}}}})
      emit({id,result:{turn:{id:'t'}}})
      emit({method:'item/agentMessage/delta',params:{delta:params.input[0].text}})
      emit({method:'turn/completed',params:{turn:{status:'completed'}}})
    }
  })
} else {
  const prompt = require('node:fs').readFileSync(0,'utf8')
  if (!args.includes('--strict-mcp-config') || args[args.indexOf('--tools')+1] !== '') process.exit(1)
  if (args.includes('--input-format')) {
    const req = JSON.parse(prompt)
    if (req.request.subtype !== 'initialize') process.exit(1)
    emit({type:'control_response',response:{request_id:req.request_id,response:{models:[
      {value:'default'}, {value:'sonnet',displayName:'Sonnet'}
    ]}}})
    return
  }
  const session_id = args[args.indexOf('--resume')+1]
  emit({type:'system',subtype:'init',session_id,tools:prompt==='reject'?['Bash']:[]})
  emit({type:'stream_event',event:{delta:{text:prompt}}})
  emit({type:'result',session_id,result:prompt})
}`
    for (const kind of ['codex', 'claude']) {
      const path = join(root, kind)
      writeFileSync(path, fake, { mode: 0o700 })
      const chunks = []
      const run = (prompt, model = '') =>
        cliChat({ kind, path, model }, prompt, root, 'abc', AbortSignal.timeout(5000), (x) => chunks.push(x))
      writeFileSync(join(root, 'mode'), 'list')
      const models = await cliModels(kind, path, root, AbortSignal.timeout(5000))
      assert.deepEqual(
        models,
        kind === 'codex'
          ? [
              { id: 'other', label: 'Other', isDefault: false },
              { id: 'cli-default', label: 'cli-default', isDefault: true },
            ]
          : [{ id: 'sonnet', label: 'Sonnet', isDefault: false }]
      )
      writeFileSync(join(root, 'mode'), 'disabled')
      const result = await run('测试 消息')
      assert.equal(result.text, '测试 消息')
      assert.equal(result.session, 'abc')
      assert.deepEqual(chunks, ['测试 消息'])
      if (kind === 'codex') {
        assert.equal(result.model, 'cli-default')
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
