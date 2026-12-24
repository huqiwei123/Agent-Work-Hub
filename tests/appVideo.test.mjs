import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { videoResponse } from '../backend/appVideo.ts'
import { Workspace } from '../backend/workspace.ts'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'awh-video-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const builtin = join(root, 'builtin-apps')
  mkdirSync(builtin)
  const ws = new Workspace(root, builtin, root)
  function install(id, video = true) {
    const dir = join(ws.appsDir, id)
    const permissions = ['storage.read', 'storage.write']
    if (video) permissions.push('video.import')
    mkdirSync(dir)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: 1, permissions, entry: 'main.js' }))
    writeFileSync(join(dir, 'main.js'), 'window.awh.ready()')
    ws.scan()
    const hash = ws.bundles.get(id).info.hash
    ws.enable(id, hash, true)
    ws.storage(id, false)
    return hash
  }
  return { root, ws, install }
}

test('仅获授权的应用能导入、分段读取和清除自己的视频副本', async t => {
  const { root, ws, install } = setup(t)
  const first = install('first'), second = install('second'), plain = install('plain', false)
  const file = join(root, 'sample.mp4')
  writeFileSync(file, 'not a video')
  assert.throws(() => ws.importVideo('plain', plain, file), /权限/)
  assert.throws(() => ws.importVideo('first', second, file), /权限/)
  await assert.rejects(ws.importVideo('first', first, file), /视频导入失败/)
  const sample = Buffer.alloc(1024 * 1024 + 200, 25)
  sample.write('ftypisom', 4)
  sample.fill(82, 1024 * 1024)
  writeFileSync(file, sample)
  if (process.platform !== 'win32') {
    const link = join(root, 'link.mp4')
    symlinkSync(file, link)
    await assert.rejects(ws.importVideo('first', first, link))
  }
  const video = await ws.importVideo('first', first, file)
  assert.equal(video.name, 'sample.mp4')
  assert.equal(video.size, sample.length)
  assert.ok(!JSON.stringify(video).includes(root))
  ws.storage('first', true, { video })
  const key = video.url.split('/').at(-1)
  assert.equal(ws.videoChunk('second', second, key, 0), undefined)
  assert.throws(() => ws.videoChunk('plain', plain, key, 0), /权限/)
  const request = (range) => videoResponse(new Request(video.url, { headers: range ? { Range: range } : {} }),
    part => ws.videoChunk('first', first, key, part))
  const span = await request('bytes=1048570-1048600')
  assert.equal(span.status, 206)
  assert.equal(span.headers.get('Content-Range'), 'bytes 1048570-1048600/' + sample.length)
  assert.deepEqual(Buffer.from(await span.arrayBuffer()), sample.subarray(1048570, 1048601))
  assert.deepEqual(Buffer.from(await (await request()).arrayBuffer()), sample)
  assert.equal((await request('bytes=1048800-')).status, 416)
  assert.equal((await request('bytes=5-4')).status, 416)
  assert.throws(() => ws.storage('first', true, 'a'.repeat(2000001)))
  assert.ok(ws.videoChunk('first', first, key, 0))
  ws.storage('first', true, {})
  assert.equal(ws.videoChunk('first', first, key, 0), undefined)
  assert.deepEqual(readFileSync(file), sample)
  ws.enable('first', first, false)
  assert.throws(() => ws.videoChunk('first', first, key, 0), /停用/)
})

test('应用备份跨工作空间还原视频分块，备份缺块时不覆盖原有视频', async t => {
  const { exportAppData, importAppData, previewAppData } = await import('../backend/appBackup.ts')
  const { DatabaseSync } = await import('node:sqlite')
  function create() {
    const { ws, install } = setup(t)
    install('fitness')
    return ws
  }
  const source = create(), dest = create()
  const sample = Buffer.alloc(1024 * 1024 + 534, 123)
  sample.write('ftypisom', 4)
  const path = join(source.root, 'training.mp4')
  writeFileSync(path, sample)
  const hash = source.app('fitness').info.hash
  const video = await source.importVideo('fitness', hash, path)
  source.storage('fitness', true, { video })
  const file = join(source.root, 'training.awhbackup')
  exportAppData(source, file, ['fitness'])
  const key = video.url.split('/').at(-1)
  importAppData(dest, file, previewAppData(dest, file), ['fitness'])
  assert.deepEqual(dest.storage('fitness', false), { video })
  assert.deepEqual(Buffer.from(dest.videoChunk('fitness', hash, key, 1).bytes), sample.subarray(1024 * 1024))
  const db = new DatabaseSync(file)
  db.exec('DELETE FROM videos WHERE part=0')
  db.close()
  assert.throws(() => importAppData(dest, file, previewAppData(dest, file), ['fitness']), /视频/)
  assert.deepEqual(Buffer.from(dest.videoChunk('fitness', hash, key, 0).bytes), sample.subarray(0, 1024 * 1024))
})
