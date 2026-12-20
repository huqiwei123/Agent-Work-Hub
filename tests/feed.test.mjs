import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { connection, findAuthor, readPosts, download } from '../backend/feedClient.ts'
import { username, timeline, xAuthor, profileImage } from '../packages/shared/feed.ts'
import { initial, mergePosts, snapshot, matches, restore } from '../local-apps/x-feed/state.ts'

test('reader accepts public profile names and only trusted source URL shapes', () => {
  for (const text of [
    '@orbit_lab',
    'orbit_lab',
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
  assert.deepEqual(posts[0].quote, { name: 'R', text: 'original', id: '3' })
  assert.equal(posts[0].kind, '引用推文')
  assert.equal(posts[0].text, 'long')
  assert.equal(posts[0].media.length, 1)
  assert.equal(posts[0].media[0].video, 'https://video.twimg.com/v.mp4')
  assert.equal(posts[1].media.length, 0)
  assert.throws(() => timeline({ errors: [{}] }, '9'))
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
