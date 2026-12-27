import { test } from 'node:test'
import assert from 'node:assert/strict'
import { download, syncFailure } from '../backend/feedClient.ts'
import { publicHosts } from '../packages/shared/feed.ts'
import { createSources, SourceUnavailable } from '../apps/x-feed/sources.ts'

test('sync carries retry deadlines across IPC without sending the response or private address', async t => {
  const now = Date.UTC(2026, 11, 27)
  t.mock.method(Date, 'now', () => now)
  for (const [header, seconds] of [['60', 60], [new Date(now + 90000).toUTCString(), 90], ['invalid', 0]]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => new Response('private', {
      status: 429, headers: { 'Retry-After': header },
    }))
    const result = await download('https://example.org/private', new AbortController().signal).catch(syncFailure)
    assert.equal(result.feedError.status, 429)
    assert.equal(result.feedError.retryAt, seconds ? now + seconds * 1000 : 0)
    assert.doesNotMatch(JSON.stringify(result), /private/)
    mock.mock.restore()
  }
})

function mockFeed(t, respond) {
  const previous = globalThis.window
  globalThis.window = { awh: { feed: respond } }
  t.after(() => {
    if (previous) globalThis.window = previous
    else delete globalThis.window
  })
}

const failure = (status, retryAt = 0) => ({ feedError: { status, retryAt, message: 'HTTP ' + status } })

test('unavailable mirrors defer the batch, a single recovered mirror can serve it', async t => {
  let now = Date.UTC(2026, 11, 27)
  t.mock.method(Date, 'now', () => now)
  const calls = []
  const [first, second] = publicHosts
  const retryAt = now + 120000
  mockFeed(t, async (_, { host }) => {
    calls.push(host)
    if (host === first) return failure(429, retryAt)
    if (host === second) return now < retryAt - 60000 ? failure(403, now + 60000) : '<rss/>'
    return failure(503, retryAt)
  })
  const sources = createSources()
  for (let n = 0; n < 21; n++)
    await assert.rejects(sources.readPublic('test' + n), SourceUnavailable)
  assert.deepEqual(calls, publicHosts)
  assert.equal(sources.issue('public-test0').until, now + 60000)
  assert.match(sources.issue('public-test0').reason, /429.*拒绝访问.*403/)
  now += 60000
  await assert.rejects(sources.request(first, 'public', { host: first }), SourceUnavailable)
  assert.equal(await sources.request(second, 'public', { host: second }), '<rss/>')
  assert.deepEqual(calls, [...publicHosts, second])
  assert.equal(sources.issue('public-test0'), undefined)
})

test('a failed API has its own backoff and never blocks custom RSS', async t => {
  let now = Date.UTC(2026, 11, 27)
  t.mock.method(Date, 'now', () => now)
  const sources = createSources()
  const calls = []
  mockFeed(t, async (action, data) => {
    calls.push(data.id)
    return action === 'posts' ? failure(429) : data.id === 'rss-a' ? failure(503) : '<rss/>'
  })
  await assert.rejects(sources.request('api', 'posts', { id: '12' }), SourceUnavailable)
  await assert.rejects(sources.request('api', 'posts', { id: '34' }), SourceUnavailable)
  await assert.rejects(sources.request('rss-a', 'rss', { id: 'rss-a' }), SourceUnavailable)
  assert.equal(await sources.request('rss-b', 'rss', { id: 'rss-b' }), '<rss/>')
  assert.deepEqual(calls, ['12', 'rss-a', 'rss-b'])
  for (const minutes of [1, 2, 4, 8, 15, 15]) {
    assert.equal(sources.issue('34').until, now + minutes * 60000)
    now += minutes * 60000
    await assert.rejects(sources.request('api', 'posts', { id: '34' }), SourceUnavailable)
  }
  sources.reset('api')
  assert.equal(sources.issue('12'), undefined)
  assert.ok(sources.issue('rss-a'))
})

test('an individual 404 does not pause a mirror, and public requests are spaced', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 })
  const sources = createSources()
  const calls = []
  mockFeed(t, async (_, data) => {
    calls.push(data.name)
    return data.name === 'missing' ? failure(404) : '<rss/>'
  })
  await assert.rejects(sources.readPublic('missing'), /404/)
  const next = sources.request(publicHosts[0], 'public', { name: 'another' })
  t.mock.timers.tick(999)
  assert.deepEqual(calls, publicHosts.map(() => 'missing'))
  t.mock.timers.tick(1)
  assert.equal(await next, '<rss/>')
  assert.equal(sources.issue('public-missing'), undefined)
})

test('a gateway page pauses the public source but missing API credentials wait for reconnection', async t => {
  const sources = createSources()
  mockFeed(t, async action => action === 'public' ? '<!doctype html><html>Unavailable</html>'
    : { feedError: { configuration: true, message: '请先连接' } })
  await assert.rejects(sources.readPublic('example'), /未提供 RSS/)
  assert.ok(Number.isFinite(sources.issue('public-example').until))
  await assert.rejects(sources.request('api', 'posts', { id: '12' }), /请先连接/)
  assert.equal(sources.issue('12').until, Infinity)
  sources.reset('api')
  assert.equal(sources.issue('12'), undefined)
  assert.ok(sources.issue('public-example'))
})

test('sync uses the API reset time and treats a network interruption as a source failure', async t => {
  const now = Date.UTC(2026, 11, 27)
  t.mock.method(Date, 'now', () => now)
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', {
    status: 429, headers: { 'x-rate-limit-reset': String(now / 1000 + 90) },
  }))
  const get = () => download('https://example.org', new AbortController().signal).catch(syncFailure)
  assert.equal((await get()).feedError.retryAt, now + 90000)
  mock.mock.mockImplementation(async () => { throw Error('unavailable') })
  assert.equal((await get()).feedError.status, 0)
})

test('a single public 403 leaves the next author free to sync, even with the other mirrors limited', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 })
  const [, second] = publicHosts
  const sources = createSources()
  const calls = []
  mockFeed(t, async (_, { host, name }) => {
    calls.push([host, name])
    if (host !== second) return failure(429, 100000)
    return name === 'restricted' ? failure(403) : '<rss/>'
  })
  await assert.rejects(sources.readPublic('restricted'), SourceUnavailable)
  assert.ok(sources.issue('public-restricted'))
  assert.equal(sources.issue('public-other'), undefined)
  t.mock.timers.tick(1000)
  assert.equal(await sources.request(second, 'public', { host: second, name: 'other' }), '<rss/>')
  assert.ok(sources.issue('public-restricted'))
  assert.deepEqual(calls, [...publicHosts.map(host => [host, 'restricted']), [second, 'other']])
})

test('manual retry probes the available mirror once without delaying the next automatic retry', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 })
  const [, second] = publicHosts
  const calls = []
  const sources = createSources()
  mockFeed(t, async (_, { host }) => {
    calls.push(host)
    return host === second ? failure(403) : failure(429, 100000)
  })
  await assert.rejects(sources.readPublic('one'), SourceUnavailable)
  t.mock.timers.tick(1000)
  await assert.rejects(sources.readPublic('two'), SourceUnavailable)
  const until = sources.issue('public-three').until
  await assert.rejects(sources.readPublic('three'), SourceUnavailable)
  assert.deepEqual(calls, [...publicHosts, second])
  t.mock.timers.tick(1000)
  await assert.rejects(sources.readPublic('three', true), SourceUnavailable)
  assert.deepEqual(calls, [...publicHosts, second, second])
  assert.equal(sources.issue('public-three').until, until)
})

test('manual retry respects server deadlines and missing credentials, but can retry a transient failure', async t => {
  const sources = createSources()
  const calls = []
  mockFeed(t, async (_, { id }) => {
    calls.push(id)
    if (id === 'rss-limited') return failure(429, Date.now() + 30000)
    if (id === 'rss-offline') return calls.length > 3 ? '<rss/>' : failure(503)
    return { feedError: { configuration: true, message: '请重新添加此 RSS 地址' } }
  })
  for (const id of ['rss-limited', 'rss-unconfigured', 'rss-offline']) {
    await assert.rejects(sources.request(id, 'rss', { id }), SourceUnavailable)
    const retry = sources.request(id, 'rss', { id }, true)
    if (id === 'rss-offline') assert.equal(await retry, '<rss/>')
    else await assert.rejects(retry, SourceUnavailable)
  }
  assert.deepEqual(calls, ['rss-limited', 'rss-unconfigured', 'rss-offline', 'rss-offline'])
})

test('a forbidden API timeline does not block another author on that connection', async t => {
  const sources = createSources()
  mockFeed(t, async (_, { id }) => id === '12' ? failure(403) : { posts: [] })
  await assert.rejects(sources.request('api', 'posts', { id: '12' }), /403/)
  assert.equal(sources.issue('34'), undefined)
  assert.deepEqual(await sources.request('api', 'posts', { id: '34' }), { posts: [] })
})
