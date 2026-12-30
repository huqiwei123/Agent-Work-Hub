import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'
import { readSource } from '../backend/publicSource.ts'
import { readerVideo } from '../backend/readerVideo.ts'
import { mergeFeed, parseFeed } from '../apps/reader/feeds.ts'
import { translationPlan } from '../apps/reader/translation.ts'

const article = 'https://sspai.com/post/121846?private=yes#test'
const cdn = 'https://cdnfile.sspai.com/'
const signal = new AbortController().signal
function network(t, replies) {
  t.mock.method(dns, 'lookup', async host => [{ address: host === 'private.example' ? '10.0.0.1' : '1.1.1.1', family: 4 }])
  const calls = []
  t.mock.method(https, 'get', (url, options, done) => {
    calls.push({ url: url.href, headers: options.headers })
    const [statusCode, headers, body = ''] = replies.shift()
    const response = Object.assign(Readable.from([Buffer.from(body)], { objectMode: false }), {
      statusCode, headers, setTimeout() {},
    })
    done(response)
    return response
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  return calls
}
test('reader images send at most the public article origin and reassess each redirect', async t => {
  const png = [200, { 'content-type': 'image/png' }, 'image']
  const calls = network(t, [[302, { location: 'https://other.example/out' }], png, png, png, png])
  for (const [kind, page] of [['reader', article], ['ideas', article], ['reader', 'https://a:b@sspai.com/'], ['reader', undefined]])
    assert.match(await readSource(cdn + 'photo', signal, undefined, kind, page), /^data:image\/png/)
  assert.deepEqual(calls.map(c => c.headers.Referer), ['https://sspai.com/', undefined, undefined, undefined, undefined])
  for (const { headers } of calls) assert.ok(!headers.Cookie && !headers.Authorization)
})
function request(url, range = 'bytes=2-4') {
  return new Request('awh://app/reader-video?' + new URLSearchParams({ url, article }),
    { headers: range ? { Range: range } : {} })
}
test('video streams the requested range without cookies or the original article path', async t => {
  const calls = network(t, [[302, { location: '/part.mp4' }], [206, {
    'content-type': 'video/mp4; codecs=avc1', 'content-length': '3', 'content-range': 'bytes 2-4/9', 'set-cookie': 'test',
  }, '234'], [200, { 'content-type': 'video/webm' }, 'whole']])
  const response = await readerVideo(request(cdn + 'movie'), signal)
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), 'bytes 2-4/9')
  assert.equal(response.headers.get('set-cookie'), null)
  assert.equal(await response.text(), '234')
  assert.equal(calls[1].headers.Range, 'bytes=2-4')
  assert.equal(calls[1].headers.Referer, 'https://sspai.com/')
  assert.equal(await (await readerVideo(request(cdn + 'clip', ''), signal)).text(), 'whole')
})
test('video refuses private redirects, invalid ranges, unexpected content and cancelled requests', async t => {
  const calls = network(t, [[302, { location: 'https://private.example/a' }], [200, { 'content-type': 'text/html' }],
    [206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-2/9' }]])
  assert.equal((await readerVideo(request('http://localhost/'), signal)).status, 502)
  assert.equal((await readerVideo(request(cdn, 'bytes=0-1,3-4'), signal)).status, 416)
  for (let i = 0; i < 3; i++) assert.equal((await readerVideo(request(cdn), signal)).status, 502)
  assert.equal((await readerVideo(request(cdn), AbortSignal.abort())).status, 408)
  assert.equal(calls.length, 3)
})
test('JSON feed video attachments are deduplicated, HTTPS only and excluded from translation', () => {
  const parsed = parseFeed(JSON.stringify({ title: 'Film', items: [{ title: 'Sample', attachments: [
    { url: '/demo.webm' }, { url: '/demo.webm' }, { url: 'http://a.example/video.mp4' },
    { url: '/other', mime_type: 'video/mp4' }, { url: '/music.mp3', mime_type: 'audio/mpeg' },
  ] }] }), cdn + 'feed')
  const blocks = parsed.items[0].blocks
  assert.deepEqual(blocks.map(b => b.video), [cdn + 'demo.webm', cdn + 'other'])
  assert.deepEqual(translationPlan('Sample', blocks).texts, ['Sample'])
})
test('refresh adds video to an old cached article without moving notes or replacing its text', () => {
  const feed = { id: 'feed' }
  const story = { feed: 'feed', key: 'article', title: 'A', blocks: [{ kind: 'p', text: 'Original' }],
    chinese: ['原文'], full: true, highlights: [{ index: 0, start: 0, text: 'Original' }] }
  const parsed = { items: [{ key: story.key, title: 'A', blocks: [{ kind: 'video', video: cdn + 'clip.mp4', text: '视频' }] }] }
  for (let i = 0; i < 2; i++) mergeFeed({ items: [story] }, feed, parsed)
  assert.equal(story.blocks.length, 2)
  assert.equal(story.blocks[1].video, cdn + 'clip.mp4')
  assert.equal(story.blocks[story.highlights[0].index].text, 'Original')
  assert.deepEqual(story.chinese, ['原文'])
})
