import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentData } from '../backend/agentData.ts'
import { chat } from '../backend/assistant.ts'
import { apiUsage, TurnUsage } from '../backend/tokenUsage.ts'
import { ranges, summarizeUsage } from '../packages/shared/tokenUsage.ts'

const a = { id: 'a', name: '甲', kind: 'api', model: 'm1', key: 'not-stored' }
const b = { ...a, id: 'b', name: '乙' }

test('local day, Monday week across years, leap day, partial and missing totals', () => {
  assert.deepEqual(ranges(new Date(2027, 0, 1)), ['2027-01-01', '2026-12-28', '2027-01-01'])
  const bucket = { provider: a.id, source: 'chat', hour: 0, input: 8, output: 2, total: 10, calls: 1, missing: 0 }
  const report = { today: '2024-02-29', providers: [a, b], buckets: [
    ...['2024-01-31', '2024-02-01', '2024-02-25', '2024-02-26', '2024-02-29', '2024-03-01']
      .map(day => ({ ...bucket, day })),
    { ...bucket, day: '2024-02-29', source: 'app', hour: 23, calls: 2, missing: 1 },
  ] }
  const [first, second] = summarizeUsage(report, [{ ...a, name: '改名' }])
  assert.equal(first.name, '改名')
  assert.equal(second.removed, true)
  assert.deepEqual(first.periods.map(x => x.total), [20, 30, 50])
  assert.deepEqual(first.periods.map(x => x.bars.length), [24, 7, 29])
  assert.equal(first.periods[0].bars[23].missing, 1)
  assert.equal(first.periods[1].bars[0].input, 8)
  assert.equal(first.periods[2].sources.app, 10)
  assert.equal(second.periods[2].calls, 0)
})

test('CLI cumulative totals, repeated notifications and cache counts never duplicate a turn', () => {
  const events = []
  const codex = new TurnUsage(row => events.push(row))
  const snapshot = { last: { inputTokens: 8, outputTokens: 2, cachedInputTokens: 3, reasoningOutputTokens: 1 },
    total: { inputTokens: 1008, outputTokens: 102 } }
  codex.codex(snapshot)
  codex.codex(snapshot)
  codex.codex({ ...snapshot, total: { inputTokens: 1018, outputTokens: 104 } })
  codex.finish()
  codex.codex({ total: { inputTokens: 1020, outputTokens: 105 } })
  codex.finish()
  codex.finish()
  const claude = new TurnUsage(row => events.push(row))
  claude.finish({ input_tokens: 7, cache_creation_input_tokens: 2, cache_read_input_tokens: 10, output_tokens: 5 })
  for (const id of ['x', 'x', 'y']) claude.claude({ id, usage: { input_tokens: 1, output_tokens: 3 } })
  claude.finish({ input_tokens: 21, output_tokens: 11 })
  assert.deepEqual(events.map(x => x?.total), [22, 3, undefined, 24, 8])
  assert.equal(apiUsage({ total_tokens: -1 }), undefined)
  assert.deepEqual(apiUsage({ total_tokens: 42 }), { total: 42, input: 0, output: 0 })
})

test('provider isolation, SSE usage-only chunks, model switching, local persistence and no secrets', async t => {
  const root = mkdtempSync(join(tmpdir(), 'awh-tokens-'))
  const open = path => new AgentData(join(root, 'history.db'), root, path)
  let data = open(root)
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    const usage = { prompt_tokens: 16, completion_tokens: 7, total_tokens: 23 }
    if (body.stream) {
      assert.equal(body.stream_options.include_usage, true)
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')
      for (let i = 0; i < 2; i++) res.write('data: ' + JSON.stringify({ choices: [], usage }) + '\n\n')
      res.end('data: [DONE]\n\n')
    } else res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: body.model === 'm2' ? usage : undefined }))
  })
  t.after(() => { server.close(); data.close(); rmSync(root, { recursive: true, force: true }) })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  const config = c => data.tokens.track({ ...c, url }, 'chat')
  await Promise.all([
    chat(config(a), 'private-message', '', { active: 'bot', tools: [], delta() {} }),
    chat(config({ ...a, model: 'm2' }), 'private-message'),
    chat(config(b), 'private-message'),
  ])
  data.close()
  data = open(root)
  const report = data.tokens.report()
  assert.doesNotMatch(JSON.stringify(report), /private-message|not-stored|127\.0\.0\.1/)
  const [first, second] = summarizeUsage(report, [a, b])
  assert.equal(first.periods[0].total, 46)
  assert.equal(first.periods[0].calls, 2)
  assert.equal(second.periods[0].missing, 1)
  const other = open(tmpdir())
  assert.equal(other.tokens.report().buckets.length, 0)
  other.close()
  assert.doesNotThrow(() => other.tokens.track(a, 'chat').recordUsage({ total: 10, input: 8, output: 2 }))
})

test('API rejecting stream_options can still stream, with one missing usage entry', async t => {
  const requests = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    requests.push(body)
    if (body.stream_options) return res.writeHead(422).end()
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const records = []
  const result = await chat({ ...a, url, recordUsage: counts => records.push(counts) }, 'test', '',
    { active: 'bot', tools: [], delta() {} })
  assert.equal(result.text, 'ok')
  assert.deepEqual(requests.map(body => body.stream), [true, true])
  assert.deepEqual(records, [undefined])
})
