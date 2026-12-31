import test from 'node:test'
import assert from 'node:assert/strict'
import { LiveChats } from '../backend/liveChat.ts'
import { historyPair } from '../packages/shared/chatHistory.ts'

test('multiple corrections share the active Codex turn and stop addresses the original process', async () => {
  const calls = []
  const live = new LiveChats(async id => calls.push(['stop', id]), async (...args) => {
    calls.push(args)
    return true
  })
  const result = Promise.withResolvers()
  const first = live.run('1', undefined, 'chat', undefined, () => result.promise)
  const second = live.run('2', '1', 'chat', '先不要写入', assert.fail)
  await new Promise(resolve => setImmediate(resolve))
  const third = live.run('3', '2', 'chat', '只列提纲', assert.fail)
  await new Promise(resolve => setImmediate(resolve))
  await live.stop('3')
  result.resolve('done')
  await Promise.all([first, second, third])
  assert.deepEqual(calls, [['1', '2', '先不要写入'], ['1', '3', '只列提纲'], ['stop', '1']])
})

test('fallback cancels a superseded context read before it can start a model or run a tool', async () => {
  const events = []
  const live = new LiveChats(async id => events.push('stop ' + id), async () => false)
  const read = Promise.withResolvers()
  const old = live.run('1', undefined, 'note', undefined, async check => {
    await read.promise
    check()
    events.push('stale')
  })
  await live.run('2', '1', 'note', '用中文', async () => events.push('new'))
  read.resolve()
  await assert.rejects(old, /已停止/)
  assert.deepEqual(events, ['stop 1', 'new'])
})

test('a rapid third correction wins over an outstanding steer acknowledgement', async () => {
  const ack = Promise.withResolvers(), result = Promise.withResolvers()
  const live = new LiveChats(async () => result.resolve('old'), () => ack.promise)
  const first = live.run('1', undefined, 'chat', undefined, () => result.promise)
  const second = live.run('2', '1', 'chat', '红色', assert.fail)
  const third = await live.run('3', '2', 'chat', '绿色', async () => 'green')
  ack.resolve(true)
  await assert.rejects(second, /已停止/)
  await first
  assert.equal(third, 'green')
})

test('corrections preserve the request and visible partial answer without exposing local details', () => {
  const row = { ask: '做一个计划', answer: '一、预算', status: 'stopped', redirected: true,
    steps: [{ type: 'tool', name: 'Read', state: 'done', offset: 0, detail: '本地路径' }] }
  const history = historyPair(row)
  assert.equal(history.ask, row.ask)
  assert.match(history.answer, /一、预算.*\n.*中断/)
  assert.doesNotMatch(JSON.stringify(history), /本地路径/)
  assert.equal(historyPair({ ...row, redirected: false }).answer, '（上轮已停止）')
})
