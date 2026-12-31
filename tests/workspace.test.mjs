import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, truncateSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isFeed } from '../packages/shared/feed.ts'
import { Workspace } from '../backend/workspace.ts'
import { readCliProposal } from '../backend/appTools.ts'
import { readToolCall } from '../backend/assistant.ts'
import { DatabaseSync } from 'node:sqlite'
import { exportAppData, importAppData, previewAppData } from '../backend/appBackup.ts'
import { proposeChange } from '../packages/shared/planActions.ts'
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
test('内置笔记长文可通过 API、CLI 和确认校验，其他应用不能通过同名工具放宽参数限制', () => {
  const { w, builtin } = setup()
  const dir = add(builtin, 'notebook')
  const manifest = JSON.parse(readFileSync(new URL('../apps/notebook/manifest.json', import.meta.url), 'utf8'))
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  assert.deepEqual(w.scan().issues, [])
  const { id, hash } = w.bundles.get('notebook').info
  const tools = w.assistantTools(id, hash)
  const title = '长篇文章'
  const body = '正文第「一」行。\n换行与"引号"。\n'.repeat(1000) + '文末'
  const api = (allowed, name, args) => readToolCall([{
    type: 'function', function: { name, arguments: JSON.stringify(args) },
  }], allowed)
  for (const call of [
    { tool: 'notebook_create', args: { title, body } },
    { tool: 'notebook_edit', args: { title, operation: 'append', body } },
    { tool: 'notebook_edit', args: { title, operation: 'replace', original: '原文'.repeat(4000), body: '替换' } },
  ]) {
    const { tool, args } = call
    const envelope = JSON.stringify({ [tool]: args })
    assert.deepEqual(api(tools, tool, args), call)
    assert.deepEqual(readCliProposal(envelope, tools), call)
    assert.deepEqual(w.confirmAppTool(id, hash, call), call)
    if (tool === 'notebook_create') assert.deepEqual(w.confirmAppTool(id, hash, call, true), call)
    assert.throws(() => api(manifest.assistantTools, tool, args), /参数/)
    assert.throws(() => readCliProposal(envelope, manifest.assistantTools), /参数/)
  }
  assert.throws(() => api(tools, 'notebook_create', { title, body, extra: true }), /参数/)
  assert.throws(() => api(tools, 'notebook_create', { title: body, body: '短文' }), /参数/)
  assert.throws(() => api(tools, 'notebook_edit', { title, operation: 'append', body: [body] }), /参数/)
})

test('sidebar roles follow the approved app version and keep reading and X text-only', () => {
  const { w, builtin } = setup()
  const prompts = new Set()
  for (const id of ['plan', 'routine', 'whiteboard', 'reader', 'notebook', 'x-feed', 'browser']) {
    const dir = add(builtin, id)
    const manifest = readFileSync(new URL('../apps/' + id + '/manifest.json', import.meta.url), 'utf8')
    writeFileSync(join(dir, 'manifest.json'), manifest)
  }
  assert.deepEqual(w.scan().issues, [])
  for (const [id, { info }] of w.bundles) {
    const { prompt, tools } = w.assistantContext(id, info.hash)
    assert.ok(prompt.includes(info.name))
    assert.equal(prompt, info.assistantPrompt)
    assert.equal(tools.length, ({ plan: 9, routine: 1, whiteboard: 1, reader: 0, notebook: 3, 'x-feed': 0, browser: 0 })[id])
    if (id === 'notebook') {
      const call = { tool: 'notebook_create', args: { title: '摘要', body: '正文' } }
      assert.deepEqual(w.confirmAppTool(id, info.hash, call), call)
      for (const action of [
        { tool: 'notebook_edit', args: { title: '摘要', operation: 'append', body: '内容' } },
        { tool: 'notebook_delete', args: { title: '摘要' } },
      ]) {
        assert.deepEqual(w.confirmAppTool(id, info.hash, action), action)
        assert.throws(() => w.confirmAppTool(id, info.hash, action, true), /工具不可用/)
        assert.throws(() => w.confirmAppTool(id, info.hash, { ...action, args: { ...action.args, id: 'other' } }), /参数/)
      }
      assert.throws(() => w.confirmAppTool(id, 'stale', call, true), /接入/)
      assert.deepEqual(w.confirmAppTool(id, info.hash, call, true), call)
      const edit = { tool: 'notebook_edit', args: { title: '立库项目', operation: 'insertAfter', original: '1. 支持智能库', body: '摘要' } }
      assert.deepEqual(w.confirmAppTool(id, info.hash, edit, true, '立库项目'), edit)
      assert.throws(() => w.confirmAppTool(id, info.hash, edit, true, '另一篇'), /工具不可用/)
      for (const operation of ['rewrite', 'replace', 'rename'])
        assert.throws(() => w.confirmAppTool(id, info.hash, { ...edit, args: { ...edit.args, operation } }, true, '立库项目'), /工具不可用/)
      assert.throws(() => w.confirmAppTool(id, info.hash, { ...call, tool: 'whiteboard_create' }, true), /工具不可用/)
    }
    prompts.add(prompt)
    assert.throws(() => w.assistantContext(id, 'stale'), /接入/)
  }
  assert.equal(prompts.size, 7)
  assert.deepEqual(w.assistantContext('bot'), { prompt: '', tools: [] })
  const file = join(add(w.appsDir, 'notes'), 'manifest.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  const set = assistantPrompt => {
    writeFileSync(file, JSON.stringify({ ...manifest, assistant: true, assistantPrompt }))
    return w.scan().apps.find(app => app.id === 'notes')
  }
  for (const invalid of ['', '   ', 1, 'x'.repeat(2001), 'a\0b']) assert.equal(set(invalid), undefined)
  const app = set('只整理便签。')
  w.enable(app.id, app.hash, true)
  assert.equal(w.assistantContext('notes', app.hash).prompt, '只整理便签。')
  const changed = set('整理会议便签。')
  assert.equal(changed.enabled, false)
  assert.throws(() => w.assistantContext('notes', app.hash), /停用/)
})
test('local mind map previews require an approved app and cannot hide extra arguments', () => {
  const { w } = setup()
  const file = join(add(w.appsDir, 'xmind'), 'manifest.json')
  const manifest = JSON.parse(readFileSync('apps/xmind/manifest.json'))
  const save = () => {
    writeFileSync(file, JSON.stringify(manifest))
    return w.scan()
  }
  const [app] = save().apps
  assert.equal(app.builtin, false)
  assert.equal(app.enabled, false)
  assert.throws(() => w.assistantContext(app.id, app.hash), /停用/)
  w.enable(app.id, app.hash, true)
  const { tools } = w.assistantContext(app.id, app.hash)
  assert.equal(app.assistantTools[0].preview, 'mindmap')
  assert.equal(tools[0].preview, undefined)
  assert.equal(tools[0].name, 'xmind_create')
  const parameters = manifest.assistantTools[0].parameters
  parameters.properties.hidden = { type: 'string' }
  assert.equal(save().apps.length, 0)
  delete parameters.properties.hidden
  parameters.required = ['title']
  assert.equal(save().apps.length, 0)
  parameters.required.push('outline')
  manifest.version = '1.0.1'
  assert.equal(save().apps[0].enabled, false)
  assert.throws(() => w.assistantContext(app.id, app.hash), /停用/)
})
test('promoted apps use packaged code and keep existing data and older backups', () => {
  const { w, root, builtin } = setup()
  const fresh = setup()
  const ids = ['daily-weekly-report', 'fitness', 'mosaic-pomodoro', 'xmind']
  const file = join(root, 'before.awhbackup')
  for (const id of ids) {
    const manifest = readFileSync('apps/' + id + '/manifest.json')
    writeFileSync(join(add(w.appsDir, id), 'manifest.json'), manifest)
    writeFileSync(join(add(fresh.builtin, id), 'manifest.json'), manifest)
  }
  for (const app of w.scan().apps) {
    w.enable(app.id, app.hash, true)
    w.storage(app.id, true, { version: 1, saved: app.id })
  }
  exportAppData(w, file, ids)
  for (const id of ids) {
    const dir = add(builtin, id)
    writeFileSync(join(dir, 'manifest.json'), readFileSync('apps/' + id + '/manifest.json'))
    writeFileSync(join(dir, 'main.js'), '/* bundled */')
  }
  const { apps, issues } = w.scan()
  assert.deepEqual(issues, [])
  assert.deepEqual(apps.map(app => app.id), ids)
  for (const { id, hash, builtin, enabled } of apps) {
    assert.ok(builtin && enabled)
    assert.equal(w.app(id).js.toString(), '/* bundled */')
    assert.ok(existsSync(join(w.appsDir, id, 'main.js')))
    assert.deepEqual(w.storage(id, false), { version: 1, saved: id })
    assert.equal(w.dataFile(id, false), join(w.data, 'local-' + id, 'data.db'))
    assert.throws(() => w.enable(id, hash, false), /无法卸载/)
    assert.throws(() => w.removeApp(id, hash, true, true), /无法卸载/)
  }
  assert.ok(previewAppData(w, file).matches.every(app => app.existing))
  const preview = previewAppData(fresh.w, file)
  assert.deepEqual(preview.matches.map(app => app.id), ids)
  importAppData(fresh.w, file, preview, ids)
  for (const id of ids) {
    assert.equal(fresh.w.dataFile(id, false), join(fresh.w.data, id, 'data.db'))
    assert.deepEqual(fresh.w.storage(id, false), { version: 1, saved: id })
  }
})
test('selected app backups restore settings and data across workspaces without importing trust', () => {
  const source = setup(), target = setup()
  for (const { w, builtin } of [source, target]) {
    add(builtin, 'plan')
    add(builtin, 'browser', [])
    add(w.appsDir, 'local-timer')
    add(w.appsDir, 'disabled')
    w.scan()
    w.enable('local-timer', w.bundles.get('local-timer').info.hash, true)
  }
  const { w } = source
  add(w.appsDir, 'missing')
  add(w.appsDir, 'different')
  add(source.builtin, 'excluded')
  add(target.builtin, 'different')
  w.scan()
  for (const id of ['disabled', 'missing', 'different']) w.enable(id, w.bundles.get(id).info.hash, true)
  const tasks = [{ id: 't', title: '排期', date: '2026-12-01', tag: 'c' }]
  const browser = { homepage: 'https://example.org/', restore: true }
  const planCategories = [{ id: 'c', name: '项目' }]
  w.settings({ browser, planCategories, name: 'private-user-name', agent: { other: true } })
  w.storage('plan', true, tasks)
  w.storage('local-timer', true, { cycles: 3, sessions: [1] })
  w.storage('excluded', true, 'unselected-app-data')
  const file = join(source.root, 'test.awhbackup')
  exportAppData(w, file, ['plan', 'browser', 'local-timer', 'missing', 'disabled', 'different'])
  assert.ok(!readFileSync(file).includes('private-user-name'))
  assert.ok(!readFileSync(file).includes('unselected-app-data'))
  const dest = target.w
  dest.settings({ name: '保留', pinnedTabs: ['plan'] })
  dest.storage('plan', true, [])
  const preview = previewAppData(dest, file)
  assert.deepEqual(preview.matches.map(app => app.id), ['plan', 'browser', 'local-timer'])
  assert.deepEqual(preview.matches.filter(app => app.existing).map(app => app.id), ['plan'])
  assert.deepEqual(preview.skipped.sort(), ['different', 'disabled', 'missing'])
  assert.equal(dest.bundles.get('disabled').info.enabled, false)
  assert.throws(() => importAppData(dest, file, preview, ['different']))
  assert.deepEqual(dest.storage('plan', false), [])
  importAppData(dest, file, preview, ['browser', 'local-timer'])
  assert.deepEqual(dest.storage('local-timer', false), { cycles: 3, sessions: [1] })
  assert.deepEqual(dest.storage('plan', false), [])
  assert.deepEqual(dest.settings(), { name: '保留', pinnedTabs: ['plan'], browser })
  dest.storage('local-timer', true, { cycles: 4 })
  assert.throws(() => importAppData(dest, file, preview, ['local-timer']), /确认覆盖/)
  assert.deepEqual(dest.storage('local-timer', false), { cycles: 4 })
  importAppData(dest, file, preview, ['plan'])
  assert.deepEqual(dest.settings().planCategories, planCategories)
  assert.deepEqual(dest.storage('plan', false), tasks)
  assert.ok(!existsSync(join(dest.data, 'local-missing')))
  assert.ok(!existsSync(join(dest.appsDir, 'missing')))
})
test('large notebooks and their images survive reopen and backup without lifting other app limits', () => {
  const source = setup(), dest = setup()
  for (const { w, builtin } of [source, dest]) {
    add(builtin, 'notebook')
    add(builtin, 'routine')
    w.scan()
  }
  const w = source.w
  const text = '大笔记本'.repeat(530000)
  assert.throws(() => w.storage('routine', true, [text]), /容量/)
  w.storage('notebook', false)
  const bytes = Buffer.from('RIFF0000WEBPtest')
  const cover = w.addImage('notebook', bytes)
  const photoBytes = Buffer.from('RIFF0000WEBPbody')
  const photo = w.addImage('notebook', photoBytes)
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
  const sticker = w.addImage('notebook', gif)
  assert.equal(w.addImage('notebook', gif), sticker)
  assert.throws(() => w.addImage('notebook', gif.subarray(0, -1)), /图片无效/)
  const orphan = w.addImage('notebook', Buffer.from('RIFF0000WEBPgone'))
  assert.notEqual(photo, cover)
  assert.equal(w.addImage('notebook', new Uint8Array(bytes)), cover)
  const key = url => url.split('/').at(-1)
  const book = [{ folders: [], notes: [{
    id: 'page', title: '封面', cover, body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text }] },
      { type: 'photo', attrs: { src: photo } },
      { type: 'photo', attrs: { src: sticker, width: 208 } },
    ] },
  }], templates: [{ id: 'template', cover }], encrypted: { ciphertext: 'preserved' } }]
  w.storage('notebook', true, book)
  assert.deepEqual(w.storage('notebook', false), book)
  assert.equal(w.getImage('notebook', key(orphan)), undefined)
  const file = join(source.root, 'large.awhbackup')
  exportAppData(w, file, ['notebook'])
  importAppData(dest.w, file, previewAppData(dest.w, file), ['notebook'])
  assert.deepEqual(dest.w.storage('notebook', false), book)
  assert.deepEqual(Buffer.from(dest.w.getImage('notebook', key(cover))), bytes)
  assert.deepEqual(Buffer.from(dest.w.getImage('notebook', key(photo))), photoBytes)
  assert.deepEqual(Buffer.from(dest.w.getImage('notebook', key(sticker))), gif)
  assert.equal(dest.w.addImage('notebook', bytes), cover)
  // Moving the only note into the private folder leaves only the template's cover public.
  w.storage('notebook', true, [{ ...book[0], notes: [], encrypted: { iv: 'new', ciphertext: 'sealed' } }])
  assert.equal(w.getImage('notebook', key(photo)), undefined)
  assert.deepEqual(Buffer.from(w.getImage('notebook', key(cover))), bytes)
})
test('notebook backups show names in 2.0 and restore original folder IDs, hierarchy and preferences', () => {
  const source = setup(), dest = setup()
  for (const { w, builtin } of [source, dest]) {
    add(builtin, 'notebook')
    w.scan()
  }
  const folders = [{ id: 'a', name: '旅行手记' }, { id: 'b', name: '项目', parent: 'a' },
    { id: 'c', name: '项目' }, { id: 'd', name: '旅行手记 / 项目' }]
  const notes = [...folders, { id: '' }].map(({ id }, i) => ({
    id: String(i), folder: id, title: '笔记 📓 ' + i, body: { type: 'doc' }, deleted: i === 2, changed: i,
  }))
  const book = [{ notes, folders, current: '0', folderSort: { 'f:b': 'oldest' }, encrypted: { ciphertext: 'unchanged' } }]
  const prefs = { notebookFont: '苹方', notebookFontSize: 18, notebookCover: '', notebookAutoComplete: false, notebookSpellcheck: true,
    notebookOutlineRuler: false, notebookCallouts: [{ name: '提示', color: '#123456' }] }
  source.w.settings({ ...prefs, name: 'private-user-name' })
  source.w.storage('notebook', true, book)
  const file = join(source.root, 'book.awhbackup')
  exportAppData(source.w, file, ['notebook'])
  const db = new DatabaseSync(file)
  const row = db.prepare('SELECT content, config FROM apps').get()
  const [flat] = JSON.parse(row.content)
  assert.ok(flat.folders.every(name => typeof name === 'string'))
  assert.equal(flat.folders[0], '旅行手记')
  assert.equal(new Set(flat.folders).size, 4)
  assert.deepEqual(flat.notes.map(n => n.folder), [...flat.folders, ''])
  assert.deepEqual(source.w.storage('notebook', false), book)
  const restore = () => importAppData(dest.w, file, previewAppData(dest.w, file), ['notebook'])
  restore()
  assert.deepEqual(dest.w.storage('notebook', false), book)
  assert.deepEqual(dest.w.settings(), prefs)
  const update = db.prepare('UPDATE apps SET content=?, config=?')
  update.run(row.content, JSON.stringify({ notebookFolders: folders.slice(1) }))
  assert.throws(restore, /文件夹/)
  assert.deepEqual(dest.w.storage('notebook', false), book)
  for (const previous of [[flat], book]) {
    update.run(JSON.stringify(previous), '{}')
    restore()
    assert.deepEqual(dest.w.storage('notebook', false), previous)
    assert.deepEqual(dest.w.settings(), prefs)
  }
  db.close()
})
test('local app settings restore without a database and use the installed manifest', () => {
  const { w, root } = setup()
  const id = 'local-timer'
  const path = join(add(w.appsDir, id), 'manifest.json')
  const settings = [{ key: 'goal', label: '目标', type: 'number', default: 10 }]
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path)), settings }))
  w.scan()
  const { hash } = w.bundles.get(id).info
  w.enable(id, hash, true)
  w.localOptions(id, hash, { goal: 25 })
  const file = join(root, 'options.awhbackup')
  exportAppData(w, file, [id])
  const preview = previewAppData(w, file)
  assert.ok(preview.matches[0].existing)
  w.localOptions(id, hash, { goal: 30 })
  importAppData(w, file, preview, [id])
  assert.deepEqual(w.localOptions(id, hash), { goal: 25 })
  assert.equal(w.dataFile(id, false), undefined)
  assert.deepEqual(w.settings(), {})
  const db = new DatabaseSync(file)
  db.prepare('UPDATE apps SET config=?').run(JSON.stringify({ options: { goal: 'bad' } }))
  db.close()
  assert.throws(() => importAppData(w, file, previewAppData(w, file), [id]), /配置/)
  assert.deepEqual(w.localOptions(id, hash), { goal: 25 })
})
test('empty app placeholders are reported and cannot replace existing entries', () => {
  const { w, builtin, root } = setup()
  const id = 'daily-weekly-report'
  add(builtin, id)
  add(builtin, 'vault')
  add(builtin, 'notebook')
  add(builtin, 'browser', [])
  w.scan()
  w.storage('vault', true, [])
  w.storage('notebook', true, [])
  const file = join(root, 'empty.awhbackup')
  for (const empty of [null, []]) {
    w.storage(id, true, empty)
    assert.deepEqual(exportAppData(w, file, [id, 'vault', 'notebook', 'browser']).empty, [id, 'vault', 'notebook'])
    const saved = readFileSync(file)
    assert.throws(() => exportAppData(w, file, [id]), /没有可导出/)
    assert.deepEqual(readFileSync(file), saved)
    const db = new DatabaseSync(file)
    db.prepare('UPDATE apps SET content=? WHERE id=?').run(JSON.stringify(empty), id)
    db.close()
    w.storage(id, true, { version: 1, entries: ['保留'] })
    const preview = previewAppData(w, file)
    assert.deepEqual(preview.empty, [id, 'vault', 'notebook'])
    assert.throws(() => importAppData(w, file, preview, [id]))
    assert.deepEqual(w.storage(id, false).entries, ['保留'])
  }
})
test('bookmark backups keep full addresses and reject invalid or duplicate links before replacing data', () => {
  const { w, root, builtin } = setup()
  add(builtin, 'bookmarks')
  w.scan()
  const item = { title: '指南', url: 'https://example.org/guide?a=1#intro' }
  const saved = { version: 1, items: [item], gallery: true, icons: { 'example.org': 'data:image/webp;base64,YQ==' } }
  const file = join(root, 'bookmarks.awhbackup')
  w.storage('bookmarks', true, saved)
  exportAppData(w, file, ['bookmarks'])
  w.storage('bookmarks', true, [])
  const restore = () => importAppData(w, file, previewAppData(w, file), ['bookmarks'])
  restore()
  assert.deepEqual(w.storage('bookmarks', false), saved)
  for (const url of [item.url, 'file:///tmp/test', 'https://user:password@example.org/']) {
    const db = new DatabaseSync(file)
    db.prepare('UPDATE apps SET content=?').run(JSON.stringify({ version: 1, items: [item, { ...item, url }] }))
    db.close()
    assert.throws(restore, /数据无效/)
    assert.deepEqual(w.storage('bookmarks', false), saved)
  }
})
test('app backup preserves referenced images and never initializes unopened apps', () => {
  const { w, root, builtin } = setup()
  add(builtin, 'ideas')
  add(builtin, 'notebook')
  w.scan()
  w.storage('ideas', false)
  const bytes = Buffer.from('RIFF0000WEBPVP8 test')
  const src = w.addImage('ideas', bytes)
  const undo = w.addImage('ideas', bytes)
  const data = { version: 1, items: [{ src }], folders: [] }
  w.storage('ideas', true, data)
  const file = join(root, 'media.awhbackup')
  exportAppData(w, file, ['ideas', 'notebook'])
  assert.ok(w.getImage('ideas', undo.split('/').at(-1)))
  assert.ok(!existsSync(join(w.data, 'notebook')))
  const preview = previewAppData(w, file)
  assert.deepEqual(preview.empty, ['notebook'])
  w.storage('ideas', true, [])
  w.storage('ideas', false)
  importAppData(w, file, preview, ['ideas'])
  assert.deepEqual(w.storage('ideas', false), data)
  assert.deepEqual(Buffer.from(w.getImage('ideas', src.split('/').at(-1))), bytes)
  assert.equal(w.getImage('ideas', undo.split('/').at(-1)), undefined)
  const db = new DatabaseSync(file)
  db.exec('DELETE FROM media')
  db.close()
  assert.throws(() => importAppData(w, file, previewAppData(w, file), ['ideas']), /缺少图片/)
  assert.deepEqual(Buffer.from(w.getImage('ideas', src.split('/').at(-1))), bytes)
})
test('changed or damaged backups cannot partially overwrite earlier apps', () => {
  const { w, root, builtin } = setup()
  add(builtin, 'plan')
  add(builtin, 'notebook')
  w.scan()
  w.storage('plan', true, [])
  w.storage('notebook', true, [{ notes: [], folders: [], current: '' }])
  const file = join(root, 'data.awhbackup')
  const ids = ['plan', 'notebook']
  exportAppData(w, file, ids)
  const preview = previewAppData(w, file)
  const tasks = [{ id: 't', title: '保留', date: '2026-12-01' }]
  w.storage('plan', true, tasks)
  w.settings({ planCategories: [{ id: 'c', name: '原分类' }] })
  const settings = w.settings.bind(w)
  w.settings = patch => {
    if (patch) throw Error('设置写入失败')
    return settings()
  }
  assert.throws(() => importAppData(w, file, preview, ids), /设置写入失败/)
  assert.deepEqual(w.storage('plan', false), tasks)
  w.settings = settings
  const db = new DatabaseSync(file)
  db.exec("UPDATE apps SET content = 'bad-json' WHERE id = 'notebook'")
  db.close()
  assert.throws(() => importAppData(w, file, preview, ids), /已变化/)
  assert.throws(() => importAppData(w, file, previewAppData(w, file), ids))
  assert.deepEqual(w.storage('plan', false), tasks)
  assert.deepEqual(w.settings().planCategories, [{ id: 'c', name: '原分类' }])
  writeFileSync(file, 'bad')
  assert.throws(() => previewAppData(w, file), /损坏/)
})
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
test('large local scripts and packages keep their contents and approval across restarts', t => {
  const { root, builtin, w } = setup()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = add(root, 'large-local')
  const script = join(source, 'main.js')
  const js = 'const image = "data:image/webp;base64,' + 'A'.repeat(6 * 1024 ** 2) + '"'
  const css = '/*' + ' '.repeat(5 * 1024 ** 2) + '*/'
  writeFileSync(script, js)
  writeFileSync(join(source, 'styles.css'), css)
  const single = w.importApp(script)
  const { id, catalog } = w.importApp(join(source, 'manifest.json'))
  assert.deepEqual(catalog.issues, [])
  assert.equal(catalog.apps.length, 2)
  for (const app of catalog.apps) {
    assert.equal(app.enabled, false)
    w.enable(app.id, app.hash, true)
  }
  const reopened = new Workspace(root, builtin, root)
  assert.deepEqual(reopened.scan().issues, [])
  assert.equal(reopened.app(single.id).js.toString(), js)
  assert.equal(reopened.app(single.id).css.length, 0)
  assert.equal(reopened.app(id).js.toString(), js)
  assert.equal(reopened.app(id).css.toString(), css)
  writeFileSync(join(w.appsDir, id, 'styles.css'), css + ' ')
  assert.equal(reopened.scan().apps.find(app => app.id === id).enabled, false)
})
test('oversized local files fail before publication and manifests retain the smaller limit', t => {
  const { root, w } = setup()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = add(root, 'too-large')
  const file = join(source, 'manifest.json')
  const script = join(source, 'main.js')
  const styles = join(source, 'styles.css')
  truncateSync(script, 32 * 1024 ** 2 + 1)
  assert.throws(() => w.importApp(script), /main\.js.*32 MiB/)
  assert.throws(() => w.importApp(file), /main\.js.*32 MiB/)
  writeFileSync(script, 'window.awh.ready()')
  writeFileSync(styles, '')
  truncateSync(styles, 32 * 1024 ** 2 + 1)
  assert.throws(() => w.importApp(file), /styles\.css.*32 MiB/)
  truncateSync(file, 4 * 1024 ** 2 + 1)
  assert.throws(() => w.importApp(file), /manifest\.json.*4 MiB/)
  assert.deepEqual(readdirSync(w.appsDir), [])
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
  for (const contents of ['   ', Buffer.from([255]), Buffer.from('abc\0')]) {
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
  assert.throws(() => w.confirmTask({ hash: app.hash, tasks: [fields, { ...fields, time: '16:00' }] }), /授权/)
  const other = { id: 'new', date: fields.date, title: '草稿生成后新增的任务' }
  w.storage('plan', true, [other])
  assert.throws(() => w.confirmTask({ ...change, hash: 'stale' }))
  const rows = w.confirmTask(change)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], other)
  assert.equal(rows[1].end, '18:00')
  assert.throws(() => w.confirmTask(change), /同名/)
  assert.deepEqual(w.storage('plan', false), rows)
  const removal = proposeChange(rows, { name: 'plan_delete_task', args: { title: '会议' } }, app.hash)
  assert.throws(() => w.confirmTask(removal), /授权/)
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
test('a plan batch is saved in one write or rejected in full against current rows', () => {
  const { w, builtin } = setup()
  const dir = add(builtin, 'plan')
  writeFileSync(join(dir, 'manifest.json'), readFileSync(new URL('../apps/plan/manifest.json', import.meta.url)))
  const [app] = w.scan().apps
  const first = { date: dayKey(), title: '开发', time: '14:00', end: '15:00' }
  const second = { ...first, time: '19:00', end: '21:30' }
  const change = { hash: app.hash, tasks: [first, second] }
  const other = { id: 'existing', ...second, done: false }
  w.storage('plan', true, [other])
  assert.throws(() => w.confirmTask(change), /同名/)
  assert.deepEqual(w.storage('plan', false), [other])
  w.storage('plan', true, [])
  assert.throws(() => w.confirmTask({ ...change, tasks: [first, first] }), /同名/)
  assert.throws(() => w.confirmTask({ ...change, tasks: [first, { ...second, end: '18:00' }] }), /结束时间/)
  assert.throws(() => w.confirmTask({ ...change, hash: 'stale' }), /授权/)
  assert.deepEqual(w.storage('plan', false), [])
  const result = w.confirmTask(change)
  assert.deepEqual(result.map(t => t.time), ['14:00', '19:00'])
  assert.deepEqual(w.storage('plan', false), result)
})
test('planner confirmations apply only the requested operation to the latest workspace rows', () => {
  const { w, builtin } = setup()
  const dir = add(builtin, 'plan')
  const manifest = readFileSync(new URL('../apps/plan/manifest.json', import.meta.url), 'utf8')
  writeFileSync(join(dir, 'manifest.json'), manifest)
  const [app] = w.scan().apps
  const task = { id: 'one', title: '晨会', date: dayKey(), time: '09:00', tag: '团队', done: false }
  const other = { ...task, id: 'two', title: '复盘' }
  w.storage('plan', true, [task])
  const propose = name => proposeChange(w.storage('plan', false), { name, args: { title: '晨会' } }, app.hash)
  const complete = propose('plan_complete_task')
  w.storage('plan', true, [task, other])
  assert.equal(w.confirmTask(complete)[0].done, true)
  assert.throws(() => w.confirmTask(complete), /变化/)
  assert.equal(w.confirmTask(propose('plan_reopen_task'))[0].done, false)
  const removal = propose('plan_delete_task')
  assert.throws(() => w.confirmTask({ ...removal, hash: 'stale' }), /授权/)
  assert.deepEqual(w.confirmTask(removal), [other])
  assert.deepEqual(w.storage('plan', false), [other])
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

test('only built-in X can read feeds, keeping old data without executing an uploaded copy', () => {
  const { root, builtin, w } = setup()
  const permissions = ['storage.read', 'storage.write', 'feed.read']
  const other = add(root, 'other', permissions)
  assert.throws(() => w.importApp(join(other, 'manifest.json')), /仅限内置/)
  const source = add(root, 'x-feed', permissions)
  assert.throws(() => w.importApp(join(source, 'manifest.json')), /已内置/)
  const old = add(w.appsDir, 'x-feed', permissions)
  const file = join(old, 'main.js')
  writeFileSync(file, 'legacy package')
  assert.deepEqual(w.scan().apps, [])
  add(builtin, 'x-feed', permissions)
  const { apps, issues } = w.scan()
  assert.deepEqual(issues, [])
  assert.equal(apps.length, 1)
  const [reader] = apps
  assert.ok(isFeed(reader))
  assert.equal(isFeed({ ...reader, builtin: false }), false)
  assert.equal(isFeed({ ...reader, enabled: false }), false)
  assert.equal(isFeed({ ...reader, permissions: [] }), false)
  const { id, hash } = reader
  assert.notEqual(w.app(id).js.toString(), 'legacy package')
  w.storage(id, true, ['cached'])
  assert.ok(existsSync(join(w.data, id, 'data.db')))
  assert.throws(() => w.enable(id, hash, false), /内置/)
  assert.throws(() => w.removeApp(id, hash, true, true), /内置/)
  assert.deepEqual(w.storage(id, false), ['cached'])
  assert.equal(readFileSync(file, 'utf8'), 'legacy package')
  assert.ok(existsSync(file))
})
