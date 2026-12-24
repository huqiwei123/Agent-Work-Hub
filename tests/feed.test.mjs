import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { connection, findAuthor, readPosts, download, publicTimeline, publicVideos } from '../backend/feedClient.ts'
import { username, timeline, xAuthor, profileImage, publicHosts, publicId } from '../packages/shared/feed.ts'
import { initial, mergePosts, snapshot, matches, restore, seedSubscriptions, refreshDue, translationBytes, clearTranslations, cacheTranslation } from '../apps/x-feed/state.ts'
import { avatarTiles, topics, findTopics } from '../apps/x-feed/discovery.ts'

test('built-in X discovery lists distinct public handles and searches within a topic', () => {
  const accounts = topics.flatMap(t => t.accounts)
  const handles = new Set(accounts.map(a => publicId(a.handle)))
  assert.ok(handles.size >= 200)
  assert.equal(handles.size, accounts.length)
  assert.equal(new Set(avatarTiles.values()).size, accounts.length)
  for (const tile of avatarTiles.values()) assert.ok(Number.isInteger(tile) && tile >= 0 && tile < 16 * 16)
  assert.equal(new Set(topics.map(t => t.title)).size, topics.length)
  for (const { title, accounts } of topics) {
    assert.ok(title.length <= 32 && accounts.length)
    for (const a of accounts) {
      assert.equal(username(a.handle), a.handle)
      assert.ok(a.name && a.hint && a.group === title)
    }
  }
  const state = initial()
  seedSubscriptions(state)
  assert.ok(state.authors.every(a => handles.has(a.id)))
  assert.equal(findTopics('Codex  @THSOTTIAUX', 'Harness 工程')[0].accounts[0].handle, 'thsottiaux')
  assert.equal(findTopics('中文 宝玉')[0].accounts[0].handle, 'dotey')
  assert.deepEqual(findTopics('宝玉', '具身智能'), [])
  assert.deepEqual(findTopics('unknown-account-1234'), [])
})

test('reader accepts public profile names and only trusted source URL shapes', () => {
  for (const text of [
    '@orbit_lab',
    'orbit_lab',
    'x.com/orbit_lab',
    'https://x.com/orbit_lab?s=1',
    'https://twitter.com/orbit_lab/',
  ])
    assert.equal(username(text), 'orbit_lab')
  for (const text of [
    '',
    '@one/two',
    'https://x.com.evil/abc',
    'https://x.com/a/status/2',
    'a'.repeat(16),
  ])
    assert.throws(() => username(text))
  for (const url of [
    'http://x.com',
    'file:///etc/hosts',
    'https://pass@host',
    'https://url.test/#secret',
    'data:text/html,1',
  ])
    assert.throws(() => connection('rss', url, ''))
  assert.throws(() => connection('custom', 'https://api.test/?key=a', 'x'))
  assert.equal(connection('official', 'https://untrusted.test', 'x').url, 'https://api.x.com/2')
  assert.equal(connection('rss', 'http://127.0.0.1:8000/posts.xml', 'secret').key, '')
  assert.equal(
    xAuthor({ id: '8', username: 'abc', profile_image_url: 'https://pbs.twimg.com.example/1.jpg' })
      .avatar,
    undefined
  )
})

test('public timelines only send a validated handle to a fixed RSS provider without credentials', async t => {
  const signal = new AbortController().signal
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(options.headers.Authorization, undefined)
    assert.equal(options.redirect, 'error')
    return new Response('<rss/>')
  })
  for (const host of publicHosts) {
    assert.equal(await publicTimeline(host, 'https://x.com/Author?private=test', signal), '<rss/>')
    assert.equal(calls.at(-1), 'https://' + host + '/Author/rss')
  }
  assert.throws(() => publicTimeline('localhost', 'Author', signal))
  assert.throws(() => publicTimeline(publicHosts[0], '../private', signal))
  assert.equal(calls.length, publicHosts.length)
})

test('public video lookup only accepts the requested public post and X media', async t => {
  const signal = new AbortController().signal
  const image = 'https://pbs.twimg.com/amplify_video_thumb/333/img/cover.jpg'
  const video = 'https://video.twimg.com/amplify_video/333/vid/test.mp4?tag=1'
  const tweet = {
    id: '333', possibly_sensitive: false,
    author: { protected: false, avatar_url: 'https://pbs.twimg.com/profile_images/77/avatar.jpg' },
    media: { videos: [
      { thumbnail_url: image, url: video },
      { thumbnail_url: image, url: 'https://video.twimg.com.example/other.mp4' },
      { thumbnail_url: image, url: 'https://video.twimg.com/list.m3u8' },
      { thumbnail_url: 'https://example.org/img.jpg', url: video },
    ] },
  }
  const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.fxtwitter.com/status/333')
    assert.equal(options.headers.Authorization, undefined)
    assert.equal(options.redirect, 'error')
    return Response.json({ tweet })
  })
  await assert.rejects(publicVideos('333?secret=1', signal))
  assert.equal(request.mock.callCount(), 0)
  assert.deepEqual((await publicVideos('333', signal)).media, [{ image, video }])
  tweet.id = '444'
  await assert.rejects(publicVideos('333', signal))
  tweet.id = '333'
  tweet.possibly_sensitive = true
  await assert.rejects(publicVideos('333', signal))
  tweet.possibly_sensitive = false
  tweet.author.protected = true
  await assert.rejects(publicVideos('333', signal))
})

test('AI subscriptions are added once, preserving legacy groups, preferences and explicit removals', () => {
  const legacy = { id: '99', name: 'Existing', handle: 'Karpathy', group: '已有', star: true, alert: false }
  const data = restore({ authors: [legacy], groups: [{ name: '已有', color: 'red' }], posts: [], interval: 120 })
  seedSubscriptions(data)
  assert.deepEqual(data.authors[0], legacy)
  assert.deepEqual(data.groups.map(g => g.name), ['已有', 'LLM', 'Agent', 'Agent 应用', 'AI 前沿'])
  assert.equal(data.interval, 120)
  assert.equal(data.authors.length, 15)
  assert.equal(new Set(data.authors.map(a => a.handle.toLowerCase())).size, 15)
  for (const a of data.authors.slice(1)) {
    assert.equal(a.id, publicId(a.handle))
    assert.ok(profileImage(a.avatar))
  }
  data.authors = []
  const again = restore(snapshot(data))
  seedSubscriptions(again)
  assert.equal(again.authors.length, 0)
})

test('automatic refresh respects individual accounts, recent attempts and public RSS cache time', () => {
  const minute = 60000
  const now = 120 * minute
  const a = { id: 'public-a', synced: now - 60 * minute }
  const b = { id: 'public-b', synced: now - 15 * minute }
  assert.equal(refreshDue(a, 60, now), true)
  assert.equal(refreshDue(b, 60, now), false)
  assert.equal(refreshDue(a, 60, now, now - minute), false)
  assert.equal(refreshDue(b, 0, now), false)
  assert.equal(refreshDue(b, 5, now + 25 * minute), true)
  assert.equal(refreshDue({ ...b, id: 'rss-a' }, 15, now), true)
})

test('public feeds sort pinned posts by publication time and only start with a day of unread items', () => {
  const data = initial()
  seedSubscriptions(data)
  const author = data.authors[0]
  const recent = { id: '912', author: author.id, kind: '原创推文', text: 'latest', time: Date.now() - 100 }
  const old = { ...recent, id: '100', time: Date.now() - 86400001 }
  mergePosts(data, author, [old, recent])
  assert.deepEqual(data.posts.map(p => [p.id, p.read]), [['912', false], ['100', true]])
  data.posts[0].saved = data.posts[0].read = true
  const backfill = { ...old, id: '90' }
  assert.deepEqual(mergePosts(data, author, [recent, old, backfill]), [])
  assert.ok(data.posts[0].saved && data.posts[0].read)
  assert.equal(data.posts[2].read, true)
})

test('tweet translations survive sync and restart, stay local to a language and expire on edits', t => {
  t.mock.method(Date, 'now', () => Date.UTC(2026, 0, 1))
  const state = initial()
  const author = { id: '5', handle: 'user', name: 'User', group: 'AI' }
  state.authors.push(author)
  const post = { id: '10', author: '5', text: 'Good morning', time: 10, kind: '原创推文' }
  mergePosts(state, author, [post])
  state.posts[0].read = state.posts[0].saved = true
  const original = snapshot(state)
  const result = { id: '10', source: post.text, language: '简体中文', defaultLanguage: state.language, text: '早上好' }
  cacheTranslation(state, result)
  cacheTranslation(state, { ...result, language: '日本語', text: 'おはよう' })
  mergePosts(state, author, [post])
  const restored = restore(snapshot(state))
  assert.deepEqual(restored.posts[0].translations, { language: '日本語', texts: { 简体中文: '早上好', 日本語: 'おはよう' } })
  assert.equal(translationBytes(restored.posts), Buffer.byteLength(JSON.stringify(restored.posts[0].translations)))
  clearTranslations(restored.posts)
  assert.equal(translationBytes(restored.posts), 0)
  assert.deepEqual(snapshot(restored), original)
  mergePosts(state, author, [{ ...post, text: 'Edited' }])
  cacheTranslation(state, result)
  cacheTranslation(state, { ...result, id: '99' })
  assert.equal(translationBytes(state.posts), 0)
})

test('large translations are evicted before original tweets or saved items', () => {
  const state = initial()
  const post = { id: '1', text: '原文', time: 2, saved: true, translations: { language: 'English', texts: { English: 't'.repeat(2000000) } } }
  state.posts = [post, { id: '2', time: 1, text: '另一条原文', read: true }]
  const copy = snapshot(state)
  assert.equal(copy.posts.length, 2)
  assert.ok(copy.posts[0].saved && copy.posts[1].read)
  assert.equal(translationBytes(copy.posts), 0)
})

test('avatars only use X profile paths and survive incomplete sync results', () => {
  const image = 'https://pbs.twimg.com/profile_images/123/abc_normal.jpg'
  assert.equal(xAuthor({ id: '8', username: 'abc', profile_image_url: image }).avatar, image)
  for (const unsafe of [
    'https://pbs.twimg.com.example/profile_images/123/abc.jpg',
    'https://pbs.twimg.com/media/post.jpg',
    'https://pbs.twimg.com/profile_images/../media/abc.jpg',
    'http://pbs.twimg.com/profile_images/123/abc.jpg',
    'data:image/svg+xml,untrusted',
  ]) assert.equal(profileImage(unsafe), undefined)
  const state = initial()
  const author = { id: 'rss-example', name: 'A', handle: 'abc', group: '', star: false, alert: false }
  state.authors.push(author)
  mergePosts(state, author, [], image)
  mergePosts(state, author, [], undefined)
  assert.equal(restore(snapshot(state)).authors[0].avatar, image)
  mergePosts(state, author, [], image.replace('abc', 'xyz'))
  assert.equal(state.authors[0].avatar, image.replace('abc', 'xyz'))
})

test('timeline normalizes quotes, ignores private media and unrelated authors', () => {
  const input = {
    data: [
      {
        id: '8',
        author_id: '9',
        note_tweet: { text: 'long' },
        referenced_tweets: [{ type: 'quoted', id: '3' }],
        attachments: { media_keys: ['v', 'bad'] },
      },
      { id: '7', author_id: '9', possibly_sensitive: true, attachments: { media_keys: ['v'] } },
      { id: '6', author_id: '19' },
    ],
    includes: {
      tweets: [{ id: '3', author_id: '4', text: 'original' }],
      users: [{ id: '4', name: 'R' }],
      media: [
        {
          media_key: 'v',
          preview_image_url: 'https://pbs.twimg.com/v',
          variants: [{ content_type: 'video/mp4', url: 'https://video.twimg.com/v.mp4' }],
        },
        { media_key: 'bad', url: 'https://example.org/1' },
      ],
    },
  }
  const posts = timeline(input, '9')
  assert.equal(posts.length, 2)
  assert.deepEqual(posts[0].quote, {
    name: 'R', text: 'original', id: '3', media: [], handle: undefined, avatar: undefined, verified: false, time: 0,
  })
  assert.equal(posts[0].kind, '引用推文')
  assert.equal(posts[0].text, 'long')
  assert.equal(posts[0].media.length, 1)
  assert.equal(posts[0].media[0].video, 'https://video.twimg.com/v.mp4')
  assert.equal(posts[1].media.length, 0)
  assert.throws(() => timeline({ errors: [{}] }, '9'))
})

test('quote links, long text and media belong to the referenced post', () => {
  const image = 'https://pbs.twimg.com/ext_tw_video_thumb/42/img/cover.jpg'
  const video = 'https://video.twimg.com/42.mp4'
  const [post] = timeline({
    data: [{
      id: '8', text: '正文 https://t.co/site https://t.co/quoted', referenced_tweets: [{ type: 'quoted', id: '3' }],
      entities: { urls: [
        { url: 'https://t.co/site', expanded_url: 'https://example.org/path', display_url: 'example.org/…' },
        { url: 'https://t.co/quoted', expanded_url: 'https://x.com/other/status/3' },
      ] },
    }],
    includes: {
      tweets: [{ id: '3', author_id: '4', note_tweet: { text: '第一段\n\n第二段' }, attachments: { media_keys: ['v'] } }],
      users: [{ id: '4', name: 'Other', username: 'other', verified: true }],
      media: [{ media_key: 'v', preview_image_url: image, variants: [{ content_type: 'video/mp4', url: video }] }],
    },
  }, '9')
  assert.equal(post.text, '正文 example.org/…')
  assert.equal(post.links[0].href, 'https://example.org/path')
  assert.deepEqual(post.media, [])
  assert.equal(post.quote.text, '第一段\n\n第二段')
  assert.equal(post.quote.handle, 'other')
  assert.deepEqual(post.quote.media, [{ image, video }])
  assert.ok(matches(post, { ...initial(), mediaOnly: true }))
})

test('incremental sync preserves local state and compares large IDs exactly', () => {
  const state = initial()
  const author = { id: '9', name: 'Orbit', handle: 'orbit', group: '', star: false, alert: false }
  state.authors.push(author)
  const post = { id: '1890999999999999999', author: '9', kind: '原创推文', time: 10, text: 'first' }
  const later = { ...post, time: 11, id: '1891000000000000000' }
  mergePosts(state, author, [post])
  state.posts[0].saved = true
  state.posts[0].read = true
  assert.equal(mergePosts(state, author, [later, later, { ...post, text: 'new' }]).length, 1)
  assert.equal(author.since, later.id)
  assert.deepEqual(
    state.posts.map((p) => p.text),
    ['first', 'new']
  )
  assert.equal(state.posts[1].read, true)
  assert.equal(state.posts[1].saved, true)
  state.mediaOnly = true
  assert.equal(matches(post, state), false)
  state.posts.unshift({ ...later, id: '92', text: 'x'.repeat(1900000) })
  const restored = restore(snapshot(state))
  assert.equal(restored.posts.length, 2)
  assert.ok(restored.posts[1].saved)
  assert.deepEqual(restore(null), initial())
  assert.deepEqual(restore([]), initial())
  assert.throws(() => restore({}))
})

test('API pagination keeps the cursor and never forwards credentials to redirects', async (t) => {
  const paths = []
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost')
    paths.push(u)
    if (u.pathname === '/redirect') {
      res.writeHead(302, { location: '/target' }).end()
      return
    }
    if (u.pathname === '/fail') {
      res.writeHead(401).end('PRIVATE')
      return
    }
    assert.equal(req.headers.authorization, 'Bearer test')
    if (u.pathname.endsWith('/locked')) {
      res.end(JSON.stringify({ data: { protected: true } }))
      return
    }
    const next = u.searchParams.get('pagination_token')
    res.end(
      JSON.stringify({
        data: [{ id: next ? '6' : '7', author_id: '9' }],
        includes: { users: [
          { id: '3', profile_image_url: 'https://pbs.twimg.com/profile_images/3/other.jpg' },
          { id: '9', profile_image_url: 'https://pbs.twimg.com/profile_images/9/own.jpg' },
        ] },
        meta: next ? {} : { next_token: 'page2' },
      })
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const c = connection('custom', base + '/2/', 'test')
  const signal = new AbortController().signal
  const first = await readPosts(c, '9', undefined, signal)
  assert.equal(first.posts.length, 1)
  assert.equal(first.avatar, 'https://pbs.twimg.com/profile_images/9/own.jpg')
  assert.ok(paths[0].searchParams.get('expansions').split(',').includes('author_id'))
  assert.ok(paths[0].searchParams.get('expansions').split(',').includes('referenced_tweets.id.attachments.media_keys'))
  assert.ok(paths[0].searchParams.get('tweet.fields').split(',').includes('entities'))
  assert.deepEqual(
    (await readPosts(c, '9', '5', signal)).posts.map((p) => p.id),
    ['7', '6']
  )
  assert.equal(paths[2].searchParams.get('since_id'), '5')
  assert.equal(paths[0].searchParams.get('max_results'), '20')
  await assert.rejects(findAuthor(c, '@locked', signal), /公开账号/)
  await assert.rejects(readPosts(c, '../admin', undefined, signal))
  await assert.rejects(download(base + '/redirect', signal, 'test'), /无法连接/)
  assert.equal(
    paths.some((p) => p.pathname === '/target'),
    false
  )
  await assert.rejects(download(base + '/fail', signal, 'test'), /授权失效/)
})
