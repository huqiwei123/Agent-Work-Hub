import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { CodexRpc, codexBinary } from '../backend/codexRpc.ts'

export async function fixture() {
  mkdirSync('test-results', { recursive: true })
  const root = mkdtempSync(resolve('test-results/codex-'))
  const cwd = join(root, 'Agent Work Hub')
  const home = join(root, 'profile')
  mkdirSync(cwd)
  mkdirSync(home)
  writeFileSync(join(root, 'workspace.txt'), root)
  process.env.CODEX_HOME = home
  const prompts = []
  const server = createServer(async (req, res) => {
    if (!req.url.endsWith('/responses')) { res.writeHead(404).end(); return }
    let payload = ''
    for await (const chunk of req) payload += chunk
    prompts.push(payload)
    const n = prompts.length
    const id = 'msg_' + n
    const reply = '已检查项目目录。\n\n- 保留现有文件\n- 已完成第 ' + n + ' 次检查\n\n' + '\x60\x60\x60ts\nconst ready = true\n\x60\x60\x60'
    const message = { id, type: 'message', role: 'assistant', content: [] }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = (type, fields) => res.write('event: response.' + type + '\ndata: ' +
      JSON.stringify({ type: 'response.' + type, ...fields }) + '\n\n')
    send('created', { response: { id: 'resp_' + n, status: 'in_progress' } })
    send('output_item.added', { output_index: 0, item: message })
    send('output_text.delta', { output_index: 0, item_id: id, content_index: 0, delta: reply })
    if (payload.includes('AWH_INTERRUPT_TEST')) return
    await new Promise(resolve => setTimeout(resolve, 350))
    send('output_item.done', { output_index: 0, item: { ...message, content: [{ type: 'output_text', text: reply }] } })
    send('completed', { response: { id: 'resp_' + n, status: 'completed' } })
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  writeFileSync(join(home, 'config.toml'), [
    'model_provider = "testlocal"', 'model = "gpt-6.3-astra"', 'model_reasoning_effort = "xhigh"',
    '[model_providers.testlocal]', 'name = "AWH fixture"', 'wire_api = "responses"',
    'base_url = "http://127.0.0.1:' + server.address().port + '/v1"',
  ].join('\n'))
  const binary = await codexBinary()
  let complete
  const client = await new CodexRpc(binary, () => {}, () => {}).initialize()
  const writer = await new CodexRpc(binary, event => {
    if (event.method === 'turn/completed') complete?.(event.params.turn)
  }, () => {}).initialize()
  async function append(threadId, text) {
    await writer.call('thread/resume', { threadId, cwd, excludeTurns: true, sandbox: 'read-only' })
    const finished = new Promise(resolve => { complete = resolve })
    await writer.call('turn/start', { threadId, input: [{ type: 'text', text }] })
    const turn = await Promise.race([finished, new Promise((_, reject) =>
      setTimeout(() => reject(Error('Fixture did not finish')), 20000).unref())])
    if (turn.error) throw Error(turn.error.message)
  }
  return { root, cwd, binary, client, prompts, append, release() { writer.close() },
    close() { writer.close(); client.close(); server.close(); server.closeAllConnections() } }
}
