import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../backend/workspace.ts'
import { schedule } from '../packages/shared/schedule.ts'
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'awh-test-'))
  const builtin = join(root, 'builtin')
  mkdirSync(builtin)
  const w = new Workspace(root, builtin, root)
  return { root, builtin, w }
}
function add(base, id, permissions = ['storage.read', 'storage.write']) {
  const dir = join(base, id)
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ id, name: id, version: '1.0.0', apiVersion: 1, permissions, entry: 'main.js' })
  )
  writeFileSync(join(dir, 'main.js'), 'throw new Error("Unexpected execution")')
  return dir
}
test('collection never runs scripts, approval binds app contents and uninstall keeps data', () => {
  const { w, root, builtin } = setup()
  const dir = add(w.appsDir, 'local')
  const [a] = w.scan().apps
  assert.equal(a.enabled, false)
  assert.throws(() => w.storage(a.id, false))
  w.enable(a.id, a.hash, true)
  w.storage(a.id, true, [1])
  const fresh = new Workspace(root, builtin, root)
  assert.equal(fresh.scan().apps[0].enabled, true)
  fresh.enable(a.id, a.hash, false)
  fresh.enable(a.id, a.hash, true)
  assert.deepEqual(fresh.storage(a.id, false), [1])
  writeFileSync(join(dir, 'main.js'), '// changed')
  assert.equal(fresh.scan().apps[0].enabled, false)
  assert.throws(() => fresh.enable(a.id, a.hash, true))
})
test('invalid manifests, partial copies and duplicate IDs are isolated', () => {
  const { w, builtin } = setup()
  add(builtin, 'plan')
  add(w.appsDir, 'plan')
  mkdirSync(join(w.appsDir, 'partial'))
  add(w.appsDir, 'other', ['node'])
  const { apps, issues } = w.scan()
  assert.equal(issues.length, 3)
  assert.equal(apps.length, 1)
  assert.equal(apps[0].builtin, true)
})
test('storage requires separate grant and is isolated across workspaces', () => {
  const { w, builtin } = setup()
  add(w.appsDir, 'readonly', ['storage.read'])
  add(builtin, 'plan')
  const local = w.scan().apps.find((a) => !a.builtin)
  w.enable(local.id, local.hash, true)
  assert.throws(() => w.storage('readonly', true, []))
  w.storage('plan', true, [42])
  const { root } = setup()
  const fresh = new Workspace(root, builtin, root)
  fresh.scan()
  assert.notDeepEqual(fresh.storage('plan', false), [42])
})
test('local planner skips conflicts, finished and already scheduled tasks', () => {
  const day = '2026-12-14'
  const tasks = ['Review', 'Report', 'Draft'].map((title, i) => ({ title, date: day, done: i === 1 }))
  const events = [{ title: 'Review', date: day, time: '09:15', end: '10:00' }]
  const result = schedule(tasks, events, day, new Date(day + 'T09:00:00'))
  assert.equal(result.length, 1)
  assert.equal(result[0].title, 'Draft')
  assert.equal(result[0].time, '10:00')
  assert.equal(schedule(tasks, events, day, new Date(day + 'T22:00:00')).length, 0)
})
