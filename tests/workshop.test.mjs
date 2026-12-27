import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../backend/workspace.ts'
import { Workshop } from '../backend/workshop.ts'
import { decodeDraft, developApplication } from '../backend/workshopAgent.ts'
import { builtinError } from '../packages/shared/workshop.ts'

const response = {
  manifest: { name: '饮水记录', permissions: ['storage.read', 'storage.write'],
    settings: [{ key: 'goal', label: '目标', type: 'number', default: 2000 }] },
  js: 'const data = await window.awh.read(); window.awh.ready()', css: 'body { color: blue }',
  compatible: true, bump: 'minor',
}
const art = {
  icon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  light: 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  dark: 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
}
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'awh-workshop-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const builtin = join(root, 'builtin')
  const dir = join(builtin, 'plan')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
    id: 'plan', name: '工作规划', version: '1.0.0', apiVersion: 1, entry: 'main.js', permissions: [],
  }))
  writeFileSync(join(dir, 'main.js'), 'official')
  const ws = new Workspace(root, builtin, root)
  const studio = new Workshop(ws)
  const draft = decodeDraft(JSON.stringify(response))
  const { id } = studio.publish(undefined, draft, art)
  return { ws, studio, draft, id, app: ws.bundles.get(id).info }
}
test('workshop accepts local code above 4 MiB and checks the byte limit before publishing', t => {
  const { studio, draft, app } = setup(t)
  const css = '/*' + '字'.repeat(2 * 1024 ** 2) + '*/'
  const update = { ...draft, manifest: { ...draft.manifest, version: '2.0.0' }, css }
  assert.throws(() => studio.publish(app, { ...update, css: css.repeat(6) }, art), /32 MiB/)
  const { catalog } = studio.publish(app, update, art)
  assert.deepEqual(catalog.issues, [])
  assert.equal(studio.source(catalog.apps.find(item => item.id === app.id)).css, css)
})
test('workshop rejects official targets at every boundary and before model access', async t => {
  const { ws, studio, draft } = setup(t)
  const plan = ws.bundles.get('plan').info
  const blocked = { message: builtinError }
  for (const action of [() => studio.source(plan), () => studio.previous(plan),
    () => studio.publish(plan, draft, art), () => studio.restore(plan, true),
    () => studio.publish(undefined, { ...draft, manifest: { ...draft.manifest, id: 'plan' } }, art),
    () => studio.guard('请修改「工作规划」的界面')]) assert.throws(action, blocked)
  await assert.rejects(developApplication(studio, null, '', null, { input: '换图标', target: plan }), blocked)
  assert.equal(readFileSync(join(ws.builtin, 'plan', 'main.js'), 'utf8'), 'official')
})
test('draft generation cannot choose app identity, request builtin privileges or bypass validation', t => {
  const { studio, app, draft } = setup(t)
  const original = studio.source(app)
  const update = (manifest, other = {}) => decodeDraft(JSON.stringify({ ...response, manifest, ...other }), original)
  assert.equal(update({ id: 'plan' }).manifest.id, app.id)
  const edits = [{ file: 'css', before: 'blue', after: 'green' }]
  const patched = update({}, { js: undefined, css: undefined, edits })
  assert.match(patched.css, /green/)
  assert.equal(patched.js, original.js)
  assert.throws(() => update({}, { edits: [{ ...edits[0], before: 'unknown' }] }), /唯一匹配/)
  assert.throws(() => update({ permissions: ['source.read'] }))
  assert.throws(() => update({ settings: [{ key: 'goal', type: 'number', label: '目标', default: '0' }] }))
  assert.throws(() => update({}, { js: 'if ( ; awh.ready()' }))
  assert.throws(() => update({}, { js: 'window.awh.builtin("a"); awh.ready()' }))
  assert.throws(() => update({}, { compatible: false }))
  assert.throws(() => studio.publish(undefined, draft, art))
  assert.throws(() => studio.publish({ ...app, hash: 'stale' }, draft, art), /已变化/)
})
test('stable ID, reauthorization, backups and distinct data restore choices', t => {
  const { ws, studio, app, id } = setup(t)
  assert.equal(app.enabled, false)
  assert.ok(app.iconImage && app.cardImages.dark && app.cardImages.light)
  ws.enable(id, app.hash, true)
  ws.storage(id, true, { secret: 'PRIVATE_RECORD' })
  assert.deepEqual(ws.localOptions(id, app.hash), { goal: 2000 })
  assert.throws(() => ws.localOptions(id, app.hash, { goal: 'bad' }))
  ws.localOptions(id, app.hash, { goal: 2500 })
  const original = studio.source(app)
  assert.ok(!JSON.stringify(original).includes('PRIVATE_RECORD'))
  const update = decodeDraft(JSON.stringify({ ...response, js: 'window.awh.ready()' }), original)
  studio.publish(app, update, {})
  const next = ws.bundles.get(id).info
  assert.equal(next.enabled, false)
  assert.equal(next.version, '1.1.0')
  assert.equal(studio.previous(next), '1.0.0')
  assert.equal(next.iconImage, app.iconImage)
  assert.throws(() => studio.restore(app, true), /已变化/)
  ws.enable(id, next.hash, true)
  assert.deepEqual(ws.storage(id, false), { secret: 'PRIVATE_RECORD' })
  assert.deepEqual(ws.localOptions(id, next.hash), { goal: 2500 })
  ws.storage(id, true, { newer: true })
  studio.restore(next, true)
  assert.equal(ws.bundles.get(id).info.enabled, false)
  ws.enable(id, app.hash, true)
  assert.deepEqual(ws.storage(id, false), { secret: 'PRIVATE_RECORD' })
  studio.restore(app, false)
  ws.enable(id, next.hash, true)
  assert.deepEqual(ws.storage(id, false), { secret: 'PRIVATE_RECORD' })
  ws.removeApp(id, next.hash, true, true)
  assert.ok(!existsSync(join(ws.root, '.awh', 'workshop', 'backup', id)))
})
test('failed update does not replace the installed app', t => {
  const { ws, studio, app, id } = setup(t)
  ws.enable(id, app.hash, true)
  const update = decodeDraft(JSON.stringify(response), studio.source(app))
  symlinkSync(ws.builtin, join(ws.appsDir, id, 'unexpected'), 'junction')
  assert.throws(() => studio.publish(app, update, art), /链接/)
  assert.equal(ws.app(id).info.hash, app.hash)
  assert.equal(studio.previous(app), undefined)
})
