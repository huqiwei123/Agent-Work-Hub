import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appHash } from '../backend/appHash.ts'
import { Workspace } from '../backend/workspace.ts'
import { dayKey } from '../packages/shared/model.ts'
import { schedule } from '../packages/shared/schedule.ts'
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'awh-test-'))
  const builtin = join(root, 'builtin-apps')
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
test('script upload creates an unapproved workspace copy with independent data', () => {
  const { root, builtin, w } = setup()
  const file = join(root, '我的便签.js')
  const script = 'throw new Error("must not run during upload")'
  writeFileSync(file, script)
  writeFileSync(join(root, 'styles.css'), 'unrelated')
  const { id, catalog } = w.importApp(file)
  const [app] = catalog.apps
  assert.equal(app.name, '我的便签')
  assert.equal(app.enabled, false)
  assert.equal(app.builtin, false)
  assert.throws(() => w.app(id))
  assert.deepEqual(readdirSync(builtin), [])
  assert.deepEqual(readdirSync(w.data), [])
  const folder = join(w.appsDir, id)
  assert.deepEqual(readdirSync(folder).sort(), ['main.js', 'manifest.json'])
  assert.throws(() => w.importApp(file), /未覆盖/)
  w.enable(id, app.hash, true)
  w.storage(id, true, { text: '内容' })
  assert.ok(existsSync(join(w.data, 'local-' + id, 'data.db')))
  renameSync(folder, join(root, 'moved'))
  const again = w.importApp(file)
  assert.equal(again.id, id)
  assert.equal(again.catalog.apps[0].enabled, false)
  writeFileSync(file, '// changed')
  w.enable(id, app.hash, true)
  assert.equal(w.app(id).js.toString(), script)
  assert.deepEqual(w.storage(id, false), { text: '内容' })
  w.enable(id, app.hash, false, { removeFiles: true, removeData: true })
  assert.equal(readFileSync(file, 'utf8'), '// changed')
  assert.deepEqual(readdirSync(w.appsDir), [])
  assert.deepEqual(readdirSync(w.data), [])
})
test('package upload copies only declared resources and respects the manifest permissions', () => {
  const { root, w } = setup()
  const source = add(root, 'local-photo', ['storage.read'])
  const file = join(source, 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  manifest.cardBackground = { light: 'photo.webp', dark: '../outside.webp' }
  const image = readFileSync(new URL('../apps/plan/card.webp', import.meta.url))
  writeFileSync(file, JSON.stringify(manifest))
  writeFileSync(join(source, 'photo.webp'), image)
  writeFileSync(join(root, 'outside.webp'), image)
  writeFileSync(join(source, 'styles.css'), 'body{color:red}')
  writeFileSync(join(source, 'data.db'), 'private')
  const { id, catalog } = w.importApp(file)
  const [app] = catalog.apps
  assert.equal(id, manifest.id)
  assert.equal(app.enabled, false)
  assert.equal(app.cardImages.light, 'data:image/webp;base64,' + image.toString('base64'))
  assert.equal(app.cardImages.dark, undefined)
  assert.deepEqual(readdirSync(join(w.appsDir, id)).sort(), ['main.js', 'manifest.json', 'photo.webp', 'styles.css'])
  assert.deepEqual(readdirSync(w.appsDir), [id])
  w.enable(id, app.hash, true)
  assert.equal(w.app(id).css.toString(), 'body{color:red}')
  assert.throws(() => w.storage(id, true, []), /权限/)
})
test('only supported countdown widget declarations are imported and require installation', () => {
  const { root, w } = setup()
  const file = join(add(root, 'my-timer'), 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const widget = { type: 'countdown', size: 'medium', previewSeconds: 1500 }
  for (const patch of [{ size: 'large' }, { type: 'unknown' }, { previewSeconds: 0 }, { html: 'test' }]) {
    writeFileSync(file, JSON.stringify({ ...manifest, widget: { ...widget, ...patch } }))
    assert.throws(() => w.importApp(file), /清单/)
  }
  writeFileSync(file, JSON.stringify({ ...manifest, widget }))
  const { catalog } = w.importApp(file)
  assert.deepEqual(catalog.apps[0].widget, widget)
  assert.equal(catalog.apps[0].enabled, false)
})
test('package icons survive import and rescan without changing the manifest', () => {
  const { root, w } = setup()
  const source = add(root, 'with-icon')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')
  writeFileSync(join(source, 'icon.png'), png)
  const { catalog } = w.importApp(join(source, 'manifest.json'))
  const expected = 'data:image/png;base64,' + png.toString('base64')
  assert.equal(catalog.apps[0].iconImage, expected)
  assert.equal(w.scan().apps[0].iconImage, expected)
  const other = add(root, 'no-icon')
  writeFileSync(join(other, 'icon.png'), 'invalid')
  w.importApp(join(other, 'manifest.json'))
  assert.equal(existsSync(join(w.appsDir, 'no-icon', 'icon.png')), false)
  writeFileSync(join(w.appsDir, 'with-icon', 'icon.png'), Buffer.alloc(512 * 1024 + 1))
  assert.ok(w.scan().apps.every(app => !app.iconImage))
})
test('invalid imports and collisions leave no partial app or overwritten files', () => {
  const { root, builtin, w } = setup()
  add(builtin, 'plan')
  const source = add(root, 'new-local')
  const file = join(source, 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  mkdirSync(join(source, 'styles.css'))
  assert.throws(() => w.importApp(file), /资源类型/)
  for (const id of ['plan', 'market', '../other']) {
    writeFileSync(file, JSON.stringify({ ...manifest, id }))
    assert.throws(() => w.importApp(file), /冲突|清单/)
  }
  const script = join(source, 'main.js')
  for (const contents of ['   ', Buffer.from([255]), Buffer.alloc(4194305)]) {
    writeFileSync(script, contents)
    assert.throws(() => w.importApp(script), /脚本|过大/)
  }
  assert.throws(() => w.importApp(join(root, 'random.json')), /请选择/)
  const missingEntry = join(root, 'manifest.json')
  writeFileSync(missingEntry, '{')
  assert.throws(() => w.importApp(missingEntry), /manifest.json 格式错误/)
  writeFileSync(missingEntry, JSON.stringify(manifest))
  assert.throws(() => w.importApp(missingEntry), /main.js/)
  assert.deepEqual(readdirSync(w.appsDir), [])
  assert.equal(w.scan().apps[0].builtin, true)
})
test('widget preferences persist independently of tabs and other workspaces', () => {
  const { root, builtin, w } = setup()
  const file = join(w.config, 'layout.json')
  writeFileSync(file, JSON.stringify({ tabs: ['home'] }))
  assert.equal(w.widgets().length, 2)
  w.widgets([])
  assert.deepEqual(new Workspace(root, builtin, root).widgets(), [])
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { tabs: ['home'], widgets: [] })
  assert.equal(setup().w.widgets().length, 2)
  assert.throws(() => w.widgets([{ id:'plan:agenda', slot:-1 }]))
  assert.deepEqual(w.widgets(), [])
})
test('widget images follow their widget across layout changes and reset independently', () => {
  const { root, builtin, w } = setup()
  const image = 'data:image/webp;base64,UklGRggAAABXRUJQVlA4IA=='
  const layout = [...w.widgets(), { id: 'plan:today', slot: 3 }]
  const images = { 'plan:today': image, 'plan:month': image }
  w.widgets(layout, images)
  w.widgets([])
  assert.deepEqual(new Workspace(root, builtin, root).widgetLayout(), { widgets: [], backgrounds: images })
  assert.throws(() => w.widgets(layout, { 'plan:month': 'https://example.com/image' }))
  assert.deepEqual(w.widgets(), [])
  w.widgets(layout, { 'plan:today': image })
  assert.deepEqual(w.widgetLayout().backgrounds, { 'plan:today': image })
  assert.deepEqual(setup().w.widgetLayout().backgrounds, {})
})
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
test('built-ins survive legacy uninstalls without overwriting tasks or re-seeding cleared data', () => {
  const { w, root, builtin } = setup()
  add(builtin, 'plan')
  w.scan()
  const samples = w.storage('plan', false)
  assert.ok(samples.length > 0 && samples.every((row) => row.id.startsWith('sample-')))
  const tasks = [...samples, { id: 'mine', title: '自建任务' }]
  w.storage('plan', true, tasks)
  writeFileSync(w.stateFile, '[]')
  const fresh = new Workspace(root, builtin, root)
  fresh.scan()
  assert.deepEqual(fresh.storage('plan', false), tasks)
  renameSync(join(w.data, 'plan'), join(root, 'old-plan'))
  const cleared = new Workspace(root, builtin, root)
  cleared.scan()
  assert.deepEqual(cleared.storage('plan', false), [])
})
test('deleting data prevents old and new generated checklists from restoring starter rows', () => {
  for (const legacy of [true, false]) {
    const { w, root, builtin } = setup()
    const id = 'my-abc12345'
    const dir = add(w.appsDir, id)
    const rows = [{ title: '出差行程' }]
    if (legacy) writeFileSync(join(dir, 'main.js'), 'globalThis.initialChecklist=' + JSON.stringify(rows) + ';')
    else w.initializeChecklist(id, rows)
    const [app] = w.scan().apps
    w.enable(id, app.hash, true)
    if (legacy) w.storage(id, true, rows)
    assert.deepEqual(w.storage(id, false), rows)
    w.enable(id, app.hash, false, { removeFiles: false, removeData: true })
    assert.equal(existsSync(join(w.data, 'local-' + id)), false)
    const fresh = new Workspace(root, builtin, root)
    fresh.enable(id, app.hash, true)
    assert.deepEqual(fresh.storage(id, false), legacy ? [] : null)
    fresh.storage(id, true, ['new'])
    assert.deepEqual(fresh.storage(id, false), ['new'])
  }
})
test('local application files and data can be retained independently on uninstall', () => {
  for (const removeFiles of [false, true]) {
    for (const removeData of [false, true]) {
      const { w } = setup()
      const dir = add(w.appsDir, 'travel')
      const other = add(w.appsDir, 'other')
      const app = w.scan().apps.find((item) => item.id === 'travel')
      w.enable(app.id, app.hash, true)
      w.storage(app.id, true, ['saved'])
      const result = w.enable(app.id, app.hash, false, { removeFiles, removeData })
      assert.deepEqual(result.failed, [])
      assert.equal(existsSync(dir), !removeFiles)
      assert.equal(existsSync(join(w.data, 'local-travel')), !removeData)
      assert.ok(existsSync(join(other, 'main.js')))
      assert.equal(result.apps.find((item) => item.id === app.id)?.enabled, removeFiles ? undefined : false)
      assert.throws(() => w.storage(app.id, false))
      if (removeFiles) add(w.appsDir, 'travel')
      w.enable(app.id, app.hash, true)
      assert.deepEqual(w.storage(app.id, false), removeData ? null : ['saved'])
    }
  }
})
test('market removal revokes installed apps and also removes uninstalled packages', () => {
  for (const installed of [true, false]) {
    for (const removeData of [true, false]) {
      const { root, builtin, w } = setup()
      const file = join(root, '便签.js')
      writeFileSync(file, 'window.awh.ready()')
      const { id, catalog } = w.importApp(file)
      const { hash } = catalog.apps[0]
      w.enable(id, hash, true)
      w.storage(id, true, ['保留内容'])
      if (!installed) w.enable(id, hash, false)
      assert.throws(() => w.removeApp(id, hash, !installed, true), /状态已变化/)
      const result = w.removeApp(id, hash, installed, removeData)
      assert.deepEqual(result.failed, [])
      assert.deepEqual(result.apps, [])
      assert.ok(existsSync(file))
      assert.ok(!existsSync(join(w.appsDir, id)))
      assert.equal(existsSync(join(w.data, 'local-' + id)), !removeData)
      assert.throws(() => w.app(id))
      assert.ok(!Object.hasOwn(JSON.parse(readFileSync(w.trusted, 'utf8')), id))
      const fresh = new Workspace(root, builtin, root)
      assert.deepEqual(fresh.scan().apps, [])
      assert.equal(fresh.importApp(file).catalog.apps[0].enabled, false)
      fresh.enable(id, hash, true)
      assert.deepEqual(fresh.storage(id, false), removeData ? null : ['保留内容'])
    }
  }
})
test('uninstall protects built-in resources and rejects stale or redirected removals', () => {
  const { w, builtin, root } = setup()
  const planDir = add(builtin, 'plan')
  const dir = add(w.appsDir, 'travel')
  const { apps } = w.scan()
  const plan = apps.find((item) => item.id === 'plan')
  const local = apps.find((item) => item.id === 'travel')
  const both = { removeData: true, removeFiles: true }
  w.storage(plan.id, true, ['saved'])
  for (const options of [undefined, { removeData: true, removeFiles: false }, both])
    assert.throws(() => w.enable(plan.id, plan.hash, false, options), /内置应用/)
  assert.throws(() => w.removeApp(plan.id, plan.hash, true, true), /内置应用/)
  assert.deepEqual(w.storage(plan.id, false), ['saved'])
  assert.ok(existsSync(join(planDir, 'main.js')))
  assert.throws(() => w.enable(local.id, local.hash, false, both))
  w.enable(local.id, local.hash, true)
  const outside = join(root, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(w.data, 'local-travel'), 'junction')
  assert.throws(() => w.removeApp(local.id, local.hash, true, true))
  assert.throws(() => w.enable(local.id, local.hash, false, both))
  assert.ok(existsSync(outside))
  writeFileSync(join(dir, 'main.js'), '// changed')
  assert.throws(() => w.removeApp(local.id, local.hash, false, false), /应用已变化/)
  assert.throws(() => w.enable(local.id, local.hash, false, { removeFiles: true }))
  assert.ok(existsSync(dir))
})
test('market covers come from the app package and optional images can fall back', () => {
  const { w } = setup()
  const dir = add(w.appsDir, 'photos')
  const manifestPath = join(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const image = readFileSync(new URL('../apps/plan/card.webp', import.meta.url))
  const dark = readFileSync(new URL('../packages/checklist/card.webp', import.meta.url))
  writeFileSync(join(dir, 'light.webp'), image)
  writeFileSync(join(dir, 'dark.webp'), dark)
  const cover = (light, dark) => {
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, cardBackground: { light, dark } }))
    return w.scan().apps[0].cardImages
  }
  const images = cover('light.webp', 'dark.webp')
  assert.equal(images.light, 'data:image/webp;base64,' + image.toString('base64'))
  assert.equal(images.dark, 'data:image/webp;base64,' + dark.toString('base64'))
  assert.equal(cover('light.webp', 'absent.webp').light, images.light)
  writeFileSync(join(w.appsDir, 'outside.webp'), image)
  assert.equal(cover('../outside.webp').light, undefined)
  writeFileSync(join(dir, 'large.webp'), Buffer.concat([image, Buffer.alloc(512 * 1024)]))
  assert.equal(cover('large.webp').light, undefined)
  writeFileSync(join(dir, 'invalid.png'), 'not an image')
  assert.equal(cover('invalid.png').light, undefined)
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
test('app tools require opt-in, the matching bundle and the declared arguments', () => {
  const { w, builtin } = setup()
  const tool = {
    name: 'add_note', description: '新增便签',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: { title: { type: 'string' }, priority: { type: 'integer' } }, required: ['title'],
    },
  }
  const file = join(add(w.appsDir, 'notes'), 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const set = assistantTools => writeFileSync(file, JSON.stringify({ ...manifest, assistant: true, assistantTools }))
  for (const invalid of [
    ['plan_create_task'], [{ ...tool, name: 'plan_create_task' }], [tool, { ...tool, description: '重复' }],
    [{ ...tool, parameters: { ...tool.parameters, required: ['unknown'] } }],
    [{ ...tool, parameters: { ...tool.parameters, additionalProperties: true } }],
  ]) {
    set(invalid)
    assert.equal(w.scan().issues.length, 1)
  }
  set([tool])
  const [app] = w.scan().apps
  assert.throws(() => w.assistantTools('notes', app.hash), /停用/)
  w.enable(app.id, app.hash, true)
  const another = join(add(builtin, 'another'), 'manifest.json')
  writeFileSync(another, JSON.stringify({ ...JSON.parse(readFileSync(another, 'utf8')), assistant: true }))
  const other = w.scan().apps.find(a => a.id === 'another')
  assert.deepEqual(w.assistantTools('bot'), [])
  assert.deepEqual(w.assistantTools('another', other.hash), [])
  assert.deepEqual(w.assistantTools('notes', app.hash), [tool])
  const call = { tool: tool.name, args: { title: '复盘', priority: 2 } }
  assert.deepEqual(w.confirmAppTool('notes', app.hash, call), call)
  assert.throws(() => w.confirmAppTool('another', other.hash, call))
  assert.throws(() => w.confirmAppTool('notes', 'stale', call))
  for (const args of [{}, { title: 1 }, { title: '复盘', priority: 2.5 }, { title: '复盘', id: 'plan' }])
    assert.throws(() => w.confirmAppTool('notes', app.hash, { ...call, args }))
  for (const assistant of [false, undefined]) {
    writeFileSync(file, JSON.stringify({ ...manifest, assistant, assistantTools: [tool] }))
    const updated = w.scan().apps.find(a => a.id === 'notes')
    w.enable(updated.id, updated.hash, true)
    assert.throws(() => w.confirmAppTool('notes', updated.hash, call), /接入/)
    assert.throws(() => w.confirmAppTool('notes', app.hash, call), /接入/)
  }
})
test('confirmed agent changes merge into current storage and respect revocation and app identity', () => {
  const { w, builtin } = setup()
  const dir = add(builtin, 'plan')
  const file = join(dir, 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  manifest.assistantTools = ['plan_create_task', 'plan_update_task', 'plan_schedule_today']
  manifest.assistant = true
  writeFileSync(file, JSON.stringify(manifest))
  const [app] = w.scan().apps
  const fields = { title: '会议', date: dayKey(), time: '17:00', end: '18:00' }
  const change = { hash: app.hash, fields }
  const other = { id: 'new', date: fields.date, title: '草稿生成后新增的任务' }
  w.storage('plan', true, [other])
  assert.throws(() => w.confirmTask({ ...change, hash: 'stale' }))
  const rows = w.confirmTask(change)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], other)
  assert.equal(rows[1].end, '18:00')
  assert.throws(() => w.confirmTask(change), /同名/)
  assert.deepEqual(w.storage('plan', false), rows)
  const scheduleChange = { hash: app.hash, day: dayKey(), before: rows, draft: [{ ...other, time: '13:00' }] }
  assert.throws(() => w.confirmSchedule({ ...scheduleChange, draft: [rows[1]] }), /无效/)
  const scheduled = w.confirmSchedule(scheduleChange)
  assert.equal(scheduled[0].time, '13:00')
  assert.deepEqual(scheduled[1], rows[1])
  assert.throws(() => w.confirmSchedule(scheduleChange), /变化/)
  manifest.assistantTools = []
  writeFileSync(file, JSON.stringify(manifest))
  w.scan()
  assert.deepEqual(w.planTools(), [])
  assert.throws(() => w.confirmTask(change), /授权/)
})
test('all built-ins stay enabled independently of local installation records', () => {
  const { w, builtin } = setup()
  add(builtin, 'plan')
  add(builtin, 'other')
  add(w.appsDir, 'local')
  const active = () => w.scan().apps.filter((a) => a.enabled).map((a) => a.id).sort()
  assert.deepEqual(active(), ['other', 'plan'])
  writeFileSync(w.stateFile, JSON.stringify(['local', 'removed']))
  assert.deepEqual(active(), ['other', 'plan'])
  const other = w.app('other').info
  assert.throws(() => w.enable(other.id, other.hash, false), /内置应用/)
  assert.throws(() => w.removeApp(other.id, other.hash, true, false), /内置应用/)
  assert.deepEqual(active(), ['other', 'plan'])
})
test('local planner retains task IDs and skips finished tasks and other dates', () => {
  const day = '2026-12-14'
  const tasks = ['Review', 'Report', 'Review', 'Draft'].map((title, i) => ({
    id: String(i),
    title,
    date: i === 3 ? '2026-12-15' : day,
    done: i === 1,
  }))
  const result = schedule(tasks, day, new Date(day + 'T09:01:00'))
  assert.deepEqual(result.map((t) => [t.id, t.time, t.end]), [
    ['0', '09:15', '09:45'],
    ['2', '10:00', '10:30'],
  ])
  assert.equal(schedule(tasks, day, new Date(day + 'T22:00:00')).length, 0)
})

test('legacy shipped X files are ignored and cannot be enabled as a built-in', () => {
  const { root, builtin, w } = setup()
  const old = join(root, 'third-party-apps')
  mkdirSync(old)
  add(old, 'x-feed', ['feed.read'])
  add(builtin, 'x-feed', ['feed.read'])
  assert.deepEqual(w.scan().apps, [])
})
test('only the verified local X package can be installed with feed.read', () => {
  const { root, w } = setup()
  const permissions = ['storage.read', 'storage.write', 'feed.read']
  const other = add(root, 'other', permissions)
  assert.throws(() => w.importApp(join(other, 'manifest.json')), /仅限经过校验/)
  const source = add(root, 'x-feed', permissions)
  const file = join(source, 'manifest.json')
  assert.throws(() => w.importApp(file), /校验失败/)
  assert.deepEqual(readdirSync(w.appsDir), [])
  const hash = appHash(false, JSON.parse(readFileSync(file, 'utf8')), readFileSync(join(source, 'main.js')), Buffer.alloc(0))
  const pin = join(root, 'x-feed.sha256')
  writeFileSync(pin, hash)
  const [reader] = w.importApp(file).catalog.apps
  assert.equal(reader.builtin, false)
  assert.equal(reader.enabled, false)
  const id = reader.id
  w.enable(id, hash, true)
  assert.equal(w.app(id).info.enabled, true)
  w.storage(id, true, ['cached'])
  const db = join(w.data, id, 'data.db')
  assert.ok(existsSync(db))
  writeFileSync(pin, 'different version')
  assert.equal(w.scan().apps[0].enabled, false)
  writeFileSync(pin, hash)
  writeFileSync(join(w.appsDir, id, 'main.js'), '/* modified */')
  const [changed] = w.scan().apps
  assert.equal(changed.enabled, false)
  assert.throws(() => w.enable(id, changed.hash, true), /已变化/)
  assert.throws(() => w.storage(id, false))
  w.removeApp(id, changed.hash, false, false)
  assert.ok(existsSync(db))
  assert.equal(w.importApp(file).catalog.apps[0].enabled, false)
  w.enable(id, hash, true)
  assert.deepEqual(w.storage(id, false), ['cached'])
  w.removeApp(id, hash, true, true)
  assert.deepEqual(w.scan().apps, [])
  assert.ok(!existsSync(db))
  assert.ok(existsSync(file))
})
