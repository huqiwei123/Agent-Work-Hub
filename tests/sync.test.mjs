import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Github } from '../backend/githubSync.ts'
import { Workspace } from '../backend/workspace.ts'
import { WorkspaceSync } from '../backend/sync.ts'
import { SyncData } from '../backend/syncData.ts'
import { FileCenter } from '../backend/fileCenter.ts'
import { AgentData } from '../backend/agentData.ts'
import { syncDefaults } from '../packages/shared/sync.ts'
import { initialFitness } from '../apps/fitness/fitness.ts'
import { mergeRecord } from '../backend/syncMerge.ts'

const password = 'test-sync-passphrase'
const client = () => new Github('someone/awh', 'mock-pat')
const options = { ...syncDefaults, automatic: false, appearance: true }

// A private GitHub remote with compare-and-swap ref updates. No network or real credentials.
function remote(t) {
  const git = { head: '', private: true, offline: false, blobs: {}, trees: {}, commits: {}, lfs: {} }
  const save = (store, value) => { const key = randomUUID(); store[key] = value; return key }
  const encoded = text => Buffer.from(text).toString('base64')
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (git.offline) throw Error('offline')
    if (url.startsWith('https://test.invalid/')) {
      assert.ok(!JSON.stringify(init.headers || {}).includes('mock-pat'))
      if (init.method === 'PUT') git.lfs[url] = init.body
      return new Response(git.lfs[url])
    }
    const body = init.body && JSON.parse(init.body)
    if (url.endsWith('/objects/batch')) {
      const item = body.objects[0]
      return Response.json({ objects: [{ ...item, actions: { [body.operation]: { href: 'https://test.invalid/' + item.oid } } }] })
    }
    const route = url.slice('https://api.github.com/repos/someone/awh'.length)
    const id = route.split('/').at(-1)
    const response = value => Response.json(value)
    if (!route) return response({ id: 23, private: git.private, default_branch: 'main' })
    if (route.startsWith('/branches')) return response(git.head ? [{}] : [])
    if (route === '/contents/awh-sync.json') {
      const sha = save(git.blobs, body.content)
      const tree = save(git.trees, [{ path: id, type: 'blob', sha }])
      git.head = save(git.commits, { tree })
      return response({})
    }
    if (route === '/git/ref/heads/main') return response({ object: { sha: git.head } })
    if (route.startsWith('/compare/')) return response({ status: git.rewritten ? 'diverged' : 'ahead' })
    if (route.startsWith('/git/blobs/')) return response({ content: git.blobs[id] })
    if (route === '/git/blobs') return response({ sha: save(git.blobs, encoded(body.content)) })
    if (route.startsWith('/git/trees/')) return response({ tree: git.trees[id] })
    if (route === '/git/trees') {
      const rows = body.tree.map(row => ({ ...row, sha: row.sha || save(git.blobs, encoded(row.content)) }))
      return response({ sha: save(git.trees, rows) })
    }
    if (route.startsWith('/git/commits/')) return response({ tree: { sha: git.commits[id].tree } })
    if (route === '/git/commits') return response({ sha: save(git.commits, body) })
    if (route === '/git/refs/heads/main') {
      assert.equal(body.force, false)
      if (git.race) {
        const run = git.race
        git.race = undefined
        await run()
      }
      if (git.commits[body.sha].parents[0] !== git.head) return new Response('', { status: 422 })
      git.head = body.sha
      return response({})
    }
    throw Error(route)
  })
  return git
}

function device(t, auth, scope = options) {
  const root = mkdtempSync(join(tmpdir(), 'awh-sync-test-'))
  const builtin = join(root, 'apps')
  mkdirSync(builtin)
  for (const id of ['plan', 'notebook', 'fitness', 'ideas', 'vault', 'reader', 'whiteboard', 'video-player']) {
    const dir = join(builtin, id)
    mkdirSync(dir)
    const permissions = ['storage.read', 'storage.write']
    if (id === 'fitness') permissions.push('video.import')
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: 1, entry: 'main.js', permissions }))
    writeFileSync(join(dir, 'main.js'), 'window.awh.ready()')
  }
  const ws = new Workspace(root, builtin, root)
  ws.scan()
  const agent = new AgentData(ws.historyPath(), root, root)
  const files = new FileCenter(root, root)
  const data = new SyncData(ws, agent, files)
  data.prefs = { general: '', appearance: '' }
  const opened = []
  function restart() {
    const sync = new WorkspaceSync(data, root, event => {
      if (event === 'sync-check') sync.views(opened)
    })
    sync.setup({ auth, options: scope, paused: false })
    return sync
  }
  const sync = restart()
  t.after(() => { agent.close(); files.close(); rmSync(root, { recursive: true, force: true }) })
  return { sync, root, ws, agent, files, data, restart, opened }
}
async function run(sync, choices, download) {
  const state = await sync.run(choices, download)
  assert.equal(state.error, '')
  return state
}

function reader(id, last, note = '') {
  return {
    version: 1,
    feeds: [{ id, url: 'https://example.org/feed', name: 'News', group: 'AI', last, error: '' }],
    items: [{ id: 'item-' + id, feed: id, key: 'article', title: 'News', blocks: [],
      read: false, later: false, favorite: false, note }],
  }
}

test('文件中心视频与内置播放器的续播位置只在本机保留', async t => {
  remote(t)
  const { ws, files, data } = device(t, await client().connect(true, password))
  ws.storage('video-player', true, { version: 1, positions: [{ version: 'a'.repeat(64), time: 14 }] })
  const { added: [clip] } = await files.upload([{ name: '本地片段.mp4', bytes: Buffer.from('0000ftypisom') }])
  const snapshot = data.snapshot({ ...options, apps: true, files: true })
  assert.equal(Object.hasOwn(snapshot, 'app:video-player'), false)
  assert.equal(Object.hasOwn(snapshot, 'file:' + clip.id), false)
  assert.equal(data.includes('app:video-player', { ...options, apps: true }), false)
  assert.equal(ws.storage('video-player', false).positions[0].time, 14)
})

test('同一订阅按网址和文章键合并，不让刷新时间、随机 ID 或当前白板反复触发同步', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, auth)
  const first = reader('a', 1), second = reader('b', 2)
  first.feeds[0].star = true
  second.items[0].read = true
  function save(d, value, current) {
    const records = {
      'app:reader': JSON.stringify(value),
      'app:whiteboard': JSON.stringify({ version: 1, boards: [{ id: 'one' }, { id: 'two' }], current }),
    }
    d.data.apply(records, Object.keys(records), options)
  }
  save(a, first, 'one')
  save(b, second, 'two')
  await run(a.sync)
  assert.deepEqual((await run(b.sync)).conflicts, [])
  const head = git.head
  for (const [d, id, current, last] of [[a, 'a', 'one', 1], [b, 'b', 'two', 2]]) {
    assert.deepEqual((await run(d.sync)).conflicts, [])
    const snapshot = d.data.snapshot(options)
    const { feeds, items } = JSON.parse(snapshot['app:reader'])
    assert.equal(feeds.length, 1)
    assert.equal(feeds[0].id, id)
    assert.equal(feeds[0].star, true)
    assert.equal(feeds[0].last, last)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'item-' + id)
    assert.equal(items[0].feed, id)
    assert.equal(items[0].read, true)
    assert.equal(JSON.parse(snapshot['app:whiteboard']).current, current)
    feeds[0].last += 100
    save(d, { version: 1, feeds, items }, current)
    assert.deepEqual((await run(d.sync)).conflicts, [])
    assert.equal(git.head, head)
  }
  await b.sync.pull()
  const restored = b.data.snapshot(options)
  assert.equal(JSON.parse(restored['app:whiteboard']).current, 'one')
  assert.equal(JSON.parse(restored['app:reader']).feeds[0].id, 'a')
  assert.equal(git.head, head)
})

test('两台设备的笔记访问顺序不同时保留本机顺序，不产生正文冲突', () => {
  const book = (...recentIds) => JSON.stringify([{ notes: [{ id: 'a' }, { id: 'b' }], folders: [], recentIds }])
  const conflicts = []
  const result = mergeRecord('app:notebook', '笔记本', book(), book('a', 'b'), book('b', 'a'), conflicts, {})
  assert.deepEqual(conflicts, [])
  assert.deepEqual(JSON.parse(result)[0].recentIds, ['a', 'b'])
})

test('同一篇文章的笔记存在真实冲突时仍需选择，选择远端可解决', () => {
  const conflicts = []
  const merge = choices => mergeRecord('app:reader', '信息订阅', JSON.stringify(reader('a', 1)),
    JSON.stringify(reader('b', 2, '本机笔记')), JSON.stringify(reader('a', 3, '远端笔记')), conflicts, choices)
  merge({})
  assert.equal(conflicts.length, 1)
  const id = conflicts.pop().id
  assert.equal(JSON.parse(merge({ [id]: 'remote' })).items[0].note, '远端笔记')
  assert.deepEqual(conflicts, [])
})

test('远端覆盖只下载已选范围，保留恢复点且重复执行不再改写', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const source = device(t, auth)
  const target = device(t, auth, { ...options, appearance: false })
  source.ws.settings({ name: 'remote' })
  target.ws.settings({ name: 'local', bio: 'local-only' })
  target.data.prefs.general = '{"keep":true}'
  await run(source.sync)
  const head = git.head
  const local = target.data.snapshot(target.sync.state.options)
  await target.sync.pull()
  assert.equal(target.ws.settings().name, 'remote')
  assert.equal(target.ws.settings().bio, undefined)
  assert.equal(target.data.prefs.general, '{"keep":true}')
  assert.equal(target.sync.state.conflicts.length, 0)
  assert.ok(target.sync.state.last)
  assert.equal(target.sync.state.history.length, 1)
  await target.sync.pull()
  assert.equal(target.sync.state.history.length, 1)
  assert.equal(git.head, head)
  await target.sync.restore(target.sync.state.history[0])
  assert.deepEqual(target.data.snapshot(target.sync.state.options), local)
})

test('远端为空、离线或应用打开时不部分覆盖本机', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const target = device(t, auth)
  target.ws.settings({ name: 'local' })
  await assert.rejects(target.sync.pull(), /没有可恢复/)
  const source = device(t, auth)
  source.ws.settings({ name: 'remote' })
  source.data.apply({ 'app:plan': '[{"id":"1","title":"remote"}]' }, ['app:plan'], options)
  await run(source.sync)
  const head = git.head
  git.offline = true
  await assert.rejects(target.sync.pull())
  git.offline = false
  target.opened.push('plan')
  await assert.rejects(target.sync.pull(), /关闭相关应用/)
  assert.equal(target.ws.settings().name, 'local')
  assert.equal(target.sync.state.history.length, 0)
  assert.equal(git.head, head)
})

test('私有仓库、口令与恢复密钥校验，拒绝覆盖已有仓库和改写历史', async t => {
  const git = remote(t)
  git.private = false
  await assert.rejects(client().connect(true, password), /私有/)
  git.private = true
  const auth = await client().connect(true, password)
  await assert.rejects(client().connect(true, password), /空私有/)
  await assert.rejects(client().connect(false, 'wrong'), /口令/)
  assert.equal((await client().connect(false, 'AWH1-' + auth.key)).key, auth.key)
  const a = device(t, auth), b = device(t, await client().connect(false, password))
  await run(b.sync)
  a.ws.settings({ name: 'secret-profile', token: 'secret-token' })
  await run(a.sync)
  git.rewritten = true
  assert.match((await b.sync.run()).error, /改写/)
  assert.equal(b.ws.settings().name, undefined)
  git.rewritten = false
  await run(b.sync)
  assert.deepEqual(b.ws.settings(), { name: 'secret-profile' })
  const raw = Object.values(git.blobs).map(blob => Buffer.from(blob, 'base64').toString()).join()
  for (const value of [password, auth.token, auth.key, 'secret-profile', 'secret-token']) assert.ok(!raw.includes(value))
})

test('真实 SQLite 双向同步应用、图片、资料、偏好、会话与文件，双端视频只在本机播放', async t => {
  remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, await client().connect(false, password))
  const clip = Buffer.alloc(128, 29)
  clip.write('ftypisom', 4)
  const path = join(a.root, 'training.mp4')
  writeFileSync(path, clip)
  const fitness = { version: 1, ...initialFitness() }
  const hash = a.ws.app('fitness').info.hash
  const { url } = await a.ws.importVideo('fitness', hash, path)
  fitness.entries.action[0].video = url
  fitness.entries.video.push({ id: 'film', name: 'private video', video: url })
  fitness.tags.video = ['专属标签']
  a.ws.storage('fitness', true, fitness)
  const img = Buffer.from('RIFF0000WEBPmock')
  a.ws.storage('ideas', false)
  const image = a.ws.addImage('ideas', img)
  a.ws.storage('ideas', true, { version: 1, image })
  a.ws.storage('notebook', false)
  const cover = a.ws.addImage('notebook', img)
  a.ws.storage('notebook', true, [{ notes: [{ id: '1', title: '保留笔记', cover }], folders: [], encrypted: { ciphertext: 'private' } }])
  a.ws.storage('vault', true, { version: 1, salt: 'test', iv: 'test', ciphertext: 'private' })
  a.agent.save({ id: 'thread', messages: [{ ask: '你好', answer: '你好', draft: [] }] })
  a.data.prefs.appearance = '{"theme":"深色"}'
  a.ws.settings({ favorites: ['fitness'], timelineFolded: { plan: true } })
  const { added } = await a.files.upload([{ name: '导图.txt', bytes: Buffer.from('test') },
    { name: 'hidden.bin', bytes: clip }, { name: 'clip.mov', bytes: Buffer.from('not yet') }])
  const snapshot = a.data.snapshot(options)
  assert.doesNotMatch(JSON.stringify(snapshot), /private|专属标签|awh:\/\/app\/video|hidden\.bin|clip\.mov/)
  await run(a.sync)
  await run(b.sync)
  const moved = b.ws.storage('fitness', false)
  assert.deepEqual(moved.entries.video, [])
  assert.equal(moved.entries.action[0].video, undefined)
  assert.deepEqual(b.files.list().map(file => ({ ...file })), [added[0]])
  assert.equal(b.agent.history()[0].messages[0].draft, undefined)
  assert.deepEqual(b.ws.settings().favorites, ['fitness'])
  assert.equal(b.data.prefs.appearance, a.data.prefs.appearance)
  assert.equal(b.ws.storage('notebook', false)[0].encrypted, undefined)
  assert.equal(b.ws.storage('notebook', false)[0].notes[0].cover, cover)
  assert.deepEqual(Buffer.from(b.ws.getImage('notebook', cover.split('/').at(-1))), img)
  assert.deepEqual(Buffer.from(b.ws.getImage('ideas', image.split('/').at(-1))), img)
  moved.plans['2026-01-02'] = [{ id: 'squat', sets: [{ weight: 50, reps: 10 }] }]
  b.ws.storage('fitness', true, moved)
  b.files.rename(added[0].id, '更新.txt')
  await run(b.sync)
  await run(a.sync)
  const restored = a.ws.storage('fitness', false)
  assert.deepEqual(restored.plans, moved.plans)
  assert.equal(restored.entries.video[0].video, url)
  assert.equal(restored.entries.action[0].video, url)
  assert.deepEqual(Buffer.from(a.ws.videoChunk('fitness', hash, url.split('/').at(-1), 0).bytes), clip)
  assert.equal(a.files.list().length, 3)
  assert.equal(a.files.info(added[0].id).name, '更新.txt')
})

test('同时推送重试、单条冲突、关闭应用后应用、断网重启、历史恢复', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, auth)
  const task = (id, title) => ({ id, title })
  const put = (device, ...rows) => device.ws.storage('plan', true, rows)
  const get = device => device.ws.storage('plan', false)
  put(a, task('1', '初始'))
  await run(a.sync)
  await run(b.sync)
  put(a, task('1', '初始'), task('2', '第二条'))
  put(b, task('1', '修改'))
  git.race = () => run(b.sync)
  await run(a.sync)
  assert.deepEqual(get(a), [task('1', '修改'), task('2', '第二条')])
  await run(b.sync)
  put(a, task('1', '两端编辑'), task('2', '第二条'))
  put(b, task('1', '另一端'), task('2', '第二条'))
  await run(a.sync)
  const { conflicts } = await run(b.sync)
  assert.equal(conflicts.length, 1)
  assert.equal(get(b)[0].title, '另一端')
  b.opened.push('plan')
  assert.deepEqual((await run(b.sync, { [conflicts[0].id]: 'remote' })).pending, ['plan'])
  b.opened.pop()
  await run(b.sync, { [conflicts[0].id]: 'remote' })
  assert.equal(get(b)[0].title, '两端编辑')
  git.offline = true
  put(a, task('1', '两端编辑'), task('2', '离线'))
  assert.match((await a.sync.run()).error, /网络/)
  git.offline = false
  await run(a.restart())
  await run(b.sync)
  assert.equal(get(b)[1].title, '离线')
  await b.sync.restore(b.sync.state.history[0])
  assert.equal(get(b)[1].title, '第二条')
  await run(b.sync)
  await run(a.restart())
  assert.equal(get(a)[1].title, '第二条')
})

test('大附件按需下载，密文损坏时不替换本地文件', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, auth, { ...options, lazy: true })
  const bytes = randomBytes(4 * 1024 ** 2)
  await a.files.upload([{ name: 'large.bin', bytes }])
  await run(a.sync)
  assert.equal((await run(b.sync)).delayed, 1)
  assert.equal(b.files.list().length, 0)
  const url = Object.keys(git.lfs)[0]
  const original = git.lfs[url]
  git.lfs[url] = Buffer.from('broken')
  assert.match((await b.sync.run({}, true)).error, /校验失败/)
  assert.equal(b.files.list().length, 0)
  git.lfs[url] = original
  await run(b.sync, {}, true)
  assert.equal(b.files.syncFile(b.files.list()[0].id).bytes, bytes.toString('base64'))
})

test('笔记冲突支持保留两份，未开启加密同步时本地密文不会被覆盖', async t => {
  remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, auth)
  const put = (d, title, privateText) => d.ws.storage('notebook', true, [
    { notes: title ? [{ id: 'note', title }] : [], folders: [], encrypted: { ciphertext: privateText } },
  ])
  const get = d => d.ws.storage('notebook', false)[0]
  put(a, '初始', 'A')
  await run(a.sync)
  await run(b.sync)
  put(b, '乙', 'B')
  put(a, '甲', 'A2')
  await run(a.sync)
  const state = await run(b.sync)
  assert.equal(state.conflicts[0].duplicate, true)
  await run(b.sync, { [state.conflicts[0].id]: 'both' })
  await run(a.sync)
  assert.deepEqual(get(a).notes, get(b).notes)
  assert.deepEqual(get(a).notes.map(row => row.title), ['乙', '甲（远端副本）'])
  assert.equal(get(a).encrypted.ciphertext, 'A2')
  assert.equal(get(b).encrypted.ciphertext, 'B')
  b.sync.configure({ ...options, apps: false }, false, false)
  put(b, '不再同步', 'B2')
  await run(b.sync)
  await run(a.sync)
  assert.equal(get(a).notes.length, 2)
})

test('同步模型偏好时剔除地址、密钥及程序路径，接收应用包必须手动导入、授权后才可访问数据', async t => {
  remote(t)
  const auth = await client().connect(true, password)
  const scope = { ...options, packages: true, local: ['my-tool'] }
  const a = device(t, auth, scope), b = device(t, auth, scope)
  const dir = join(a.ws.appsDir, 'my-tool')
  mkdirSync(dir)
  const manifest = { id: 'my-tool', name: '本地工具', version: '1.0.0', apiVersion: 1, entry: 'main.js',
    permissions: ['storage.read', 'storage.write', 'video.import'] }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  writeFileSync(join(dir, 'main.js'), 'window.awh.ready()')
  a.ws.scan()
  const hash = a.ws.bundles.get('my-tool').info.hash
  a.ws.enable('my-tool', hash, true)
  a.ws.storage('my-tool', true, { data: 3 })
  const model = { id: randomUUID(), name: '测试', model: 'model', additionalModels: '', kind: 'api' }
  a.data.models = [{ ...model, path: '/private', url: 'https://private', key: 'secret' }]
  assert.doesNotMatch(JSON.stringify(a.data.snapshot(scope)), /private|secret/)
  await run(a.sync)
  const state = await run(b.sync)
  assert.equal(b.ws.bundles.has('my-tool'), false)
  assert.deepEqual(b.ws.settings().syncModels, [model])
  assert.equal(state.packages.length, 1)
  b.sync.importPackage(state.packages[0].id)
  assert.equal(b.ws.bundles.get('my-tool').info.enabled, false)
  await run(b.sync)
  assert.throws(() => b.ws.storage('my-tool', false))
  b.ws.enable('my-tool', hash, true)
  await run(b.sync)
  assert.deepEqual(b.ws.storage('my-tool', false), { data: 3 })
  a.ws.storage('my-tool', true, { video: 'awh://app/video/' + randomUUID() })
  assert.equal(a.data.snapshot(scope)['local:my-tool:' + hash], undefined)
  await run(a.sync)
  await run(b.sync)
  assert.deepEqual(b.ws.storage('my-tool', false), { data: 3 })
})

test('删除与离线修改冲突，写入中断后回滚，下一轮可重新应用', async t => {
  remote(t)
  const auth = await client().connect(true, password)
  const a = device(t, auth), b = device(t, auth)
  a.ws.storage('plan', true, [{ id: '1', title: '待办' }])
  a.ws.settings({ name: '旧资料' })
  await run(a.sync)
  await run(b.sync)
  a.ws.storage('plan', true, [])
  b.ws.storage('plan', true, [{ id: '1', title: '离线编辑' }])
  a.ws.settings({ name: '新资料' })
  await run(a.sync)
  const apply = b.data.apply.bind(b.data)
  let interrupted = true
  b.data.apply = (...args) => {
    apply(...args)
    if (interrupted) {
      interrupted = false
      throw Error('写入中断')
    }
  }
  assert.match((await b.sync.run()).error, /写入中断/)
  assert.equal(b.ws.settings().name, '旧资料')
  const { conflicts } = await run(b.sync)
  assert.equal(b.ws.settings().name, '新资料')
  assert.equal(conflicts.length, 1)
  assert.equal(b.ws.storage('plan', false)[0].title, '离线编辑')
  await run(b.sync, { [conflicts[0].id]: 'remote' })
  assert.deepEqual(b.ws.storage('plan', false), [])
})

test('确认过的密文随工作空间加密同步，暂停期间可继续保存，恢复后自动补发', async t => {
  const git = remote(t)
  const auth = await client().connect(true, password)
  const scope = { ...options, sealed: true }
  const a = device(t, auth, scope), b = device(t, auth, scope)
  const sealed = { version: 1, iv: 'sample', salt: 'salt', ciphertext: 'local-ciphertext' }
  a.ws.storage('vault', true, sealed)
  a.ws.storage('notebook', true, [{ notes: [], folders: [], encrypted: sealed }])
  const head = git.head
  a.sync.configure({ ...scope, automatic: true }, true, false)
  a.sync.dirty()
  assert.equal(git.head, head)
  assert.ok(a.sync.state.dirty)
  a.sync.configure({ ...scope, automatic: true }, false, false)
  const finished = Promise.withResolvers()
  const original = a.sync.notify
  a.sync.notify = (type, data) => {
    original(type, data)
    if (type === 'sync-state' && !data.busy && data.last) finished.resolve()
  }
  const timeout = setTimeout(() => finished.reject(Error('自动同步未完成')), 5500)
  try { await finished.promise } finally {
    clearTimeout(timeout)
    a.sync.configure(scope, true, false)
  }
  await run(b.sync)
  assert.deepEqual(b.ws.storage('vault', false), sealed)
  assert.deepEqual(b.ws.storage('notebook', false)[0].encrypted, sealed)
  assert.ok(!Object.values(git.blobs).some(bytes => Buffer.from(bytes, 'base64').toString().includes(sealed.ciphertext)))
})
