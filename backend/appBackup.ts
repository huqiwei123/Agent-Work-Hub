import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { existsSync, lstatSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appLinkLimit, browserPreferences, webAddress } from '../packages/shared/browser.ts'
import { isCreativeApp, mediaKey, usesImages } from '../packages/shared/creative.ts'
import type { AppInfo, PlanCategory } from '../packages/shared/model.ts'
import { readVault } from '../apps/vault/vault.ts'
import { validVideo, videoChunkSize, videoIds, videoTable } from './appVideo.ts'
import { checkImage, mediaIds, storageLimit, type Workspace } from './workspace.ts'

type Settings = { browser?: ReturnType<typeof browserPreferences>; planCategories?: PlanCategory[] }
type Match = { id: string; hash: string; existing: boolean }
export type BackupPreview = { matches: Match[]; skipped: string[]; empty: string[]; stamp: string }

function selection(ids: string[]) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
    throw Error('请选择应用')
  return ids
}

// Only app-owned preferences travel with the data. Never copy the host settings file.
function preferences(info: AppInfo, settings: Settings): Settings {
  if (!info.builtin) return {}
  if (info.id === 'browser') return { browser: browserPreferences(settings.browser) }
  if (info.id !== 'plan') return {}
  const categories = settings.planCategories ?? []
  if (!Array.isArray(categories)) throw Error('任务分类格式无效')
  return {
    planCategories: categories.map(c => {
      if (typeof c?.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name.trim())
        throw Error('任务分类格式无效')
      return { id: c.id, name: c.name }
    }),
  }
}

function validateState(info: AppInfo, content: string) {
  const invalid = () => Error(info.name + ' 的备份数据无效')
  if (typeof content !== 'string' || content.length > storageLimit(info)) throw invalid()
  let value
  try {
    value = JSON.parse(content)
  } catch {
    throw invalid()
  }
  if (!info.builtin || (Array.isArray(value) && !value.length)) return
  if (info.id === 'vault') readVault(value)
  if (info.id === 'bookmarks') {
    if (value?.version !== 1 || !Array.isArray(value.items)) throw invalid()
    if (value.gallery !== undefined && typeof value.gallery !== 'boolean') throw invalid()
    if (value.icons !== undefined && (!value.icons || typeof value.icons !== 'object' || Array.isArray(value.icons) ||
        Object.values(value.icons).some(icon => typeof icon !== 'string' || icon.length > 64000 ||
          !/^data:image\/webp;base64,[\w+/]+=*$/.test(icon)))) throw invalid()
    const urls = new Set<string>()
    for (const item of value.items) {
      if (typeof item?.title !== 'string' || !item.title.trim() || !webAddress(item.url) ||
          item.url.length > appLinkLimit || urls.has(item.url)) throw invalid()
      urls.add(item.url)
    }
  }
  if (info.id === 'plan' && (!Array.isArray(value) || value.some(t =>
    typeof t?.id !== 'string' || typeof t.title !== 'string' || (t.date != null && typeof t.date !== 'string')
  ))) throw invalid()
  if (info.id === 'routine' && (!Array.isArray(value) || value.some(h =>
    typeof h?.id !== 'string' || !h.logs || !Array.isArray(h.previous) || !Array.isArray(h.days)
  ))) throw invalid()
  if (info.id === 'notebook' && (!Array.isArray(value) ||
      !Array.isArray(value[0]?.notes) || !Array.isArray(value[0]?.folders))) throw invalid()
  if (isCreativeApp(info) && value?.version !== 1) throw invalid()
  if (info.id === 'x-feed' && !['authors', 'posts', 'groups'].every(key => Array.isArray(value?.[key])))
    throw invalid()
}

function copyVideos(content: string, read: StatementSync, add: StatementSync, app: string, restoring: boolean) {
  for (const id of videoIds(content)) {
    let size = 0, part = 0, mime = ''
    for (const row of read.iterate(...(restoring ? [app, id] : [id]))) {
      const bytes = row.bytes
      if (!(bytes instanceof Uint8Array) || row.part !== part) throw Error('视频分块无效')
      if (!part) {
        if (typeof row.size !== 'number' || !Number.isSafeInteger(row.size) || row.size <= 0 ||
            typeof row.mime !== 'string' || !validVideo(row.mime, bytes)) throw Error('视频格式无效')
        size = row.size
        mime = row.mime
      }
      if (size !== row.size || mime !== row.mime || bytes.length !== Math.min(videoChunkSize, size - part * videoChunkSize))
        throw Error('视频长度或格式不一致')
      add.run(...(restoring ? [] : [app]), id, part, mime, size, bytes)
      part++
    }
    if (!part || part !== Math.ceil(size / videoChunkSize)) throw Error('应用数据缺少视频')
  }
}

function readState(ws: Workspace, info: AppInfo, image: StatementSync, video: StatementSync) {
  const path = ws.dataFile(info.id, false)
  if (!path) return null
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const row = db.prepare('SELECT content FROM state WHERE id=1').get()
    if (!row) return null
    const content = String(row.content)
    validateState(info, content)
    if (info.permissions.includes('video.import') && videoIds(content).size)
      copyVideos(content, db.prepare('SELECT * FROM videos WHERE id=? ORDER BY part'), video, info.id, false)
    if (!usesImages(info)) return content
    const used = mediaIds(content)
    if (!used.size) return content
    const read = db.prepare('SELECT bytes FROM images WHERE id = ?')
    for (const key of used) {
      const bytes = read.get(key)?.bytes
      if (!bytes) throw Error(info.name + ' 缺少图片，无法完整导出')
      checkImage(bytes as Uint8Array)
      image.run(info.id, key, bytes)
    }
    return content
  } finally {
    db.close()
  }
}

export function exportAppData(ws: Workspace, file: string, ids: string[]) {
  ws.scan()
  const settings = ws.settings()
  const temp = file + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temp, '', { flag: 'wx', mode: 0o600 })
  try {
    const archive = new DatabaseSync(temp)
    try {
      archive.exec(`PRAGMA application_id = 0x41574831;
        BEGIN;
        CREATE TABLE apps (id TEXT PRIMARY KEY, builtin INTEGER, name TEXT, content TEXT, config TEXT);
        CREATE TABLE media (app TEXT, id TEXT, bytes BLOB, PRIMARY KEY (app, id));
        CREATE TABLE videos (app TEXT, id TEXT, part INTEGER, mime TEXT, size INTEGER, bytes BLOB, PRIMARY KEY (app, id, part)) WITHOUT ROWID`)
      const add = archive.prepare('INSERT INTO apps VALUES (?, ?, ?, ?, ?)')
      const video = archive.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?, ?)')
      const image = archive.prepare('INSERT INTO media VALUES (?, ?, ?)')
      for (const id of selection(ids)) {
        const { info } = ws.app(id)
        const content = readState(ws, info, image, video)
        add.run(id, Number(info.builtin), info.name, content, JSON.stringify(preferences(info, settings)))
      }
      archive.exec('COMMIT')
    } finally {
      archive.close()
    }
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

function stamp(file: string) {
  const stat = lstatSync(file)
  if (!stat.isFile()) throw Error('请选择 AWH 应用备份文件')
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs].join(':')
}

function openBackup(file: string) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema = OFF; BEGIN')
    if (db.prepare('PRAGMA application_id').get()?.application_id !== 0x41574831 ||
        db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw Error('无法识别备份格式')
    return db
  } catch (e) {
    db.close()
    throw e
  }
}

function wouldReplace(ws: Workspace, app: AppInfo, data: boolean, settings: Settings) {
  return (data && !!ws.dataFile(app.id, false)) ||
    Object.keys(preferences(app, settings)).some(key => Object.hasOwn(settings, key))
}

export function previewAppData(ws: Workspace, file: string) {
  ws.scan()
  const settings = ws.settings()
  const result: BackupPreview = { matches: [], skipped: [], empty: [], stamp: stamp(file) }
  try {
    const db = openBackup(file)
    try {
      const rows = db.prepare("SELECT id, builtin, name, content IS NOT NULL AS data, config FROM apps")
      const seen = new Set<string>()
      for (const row of rows.iterate()) {
        const { id, builtin, name } = row
        if (typeof id !== 'string' || typeof name !== 'string' || seen.has(id)) throw Error()
        seen.add(id)
        const app = ws.bundles.get(id)?.info
        if (!app?.enabled || Number(app.builtin) !== builtin) result.skipped.push(name)
        else if (!row.data && row.config === '{}') result.empty.push(name)
        else {
          const existing = wouldReplace(ws, app, !!row.data, settings)
          result.matches.push({ id, hash: app.hash, existing })
        }
      }
      if (!seen.size) throw Error()
      return result
    } finally {
      db.close()
    }
  } catch {
    throw Error('无法读取应用备份，文件已损坏或格式不受支持。')
  }
}

// Rebuild each database from data only. Archive paths and table definitions are never installed.
function stageDatabase(archive: DatabaseSync, file: string, info: AppInfo, content: string) {
  validateState(info, content)
  const db = new DatabaseSync(file)
  try {
    if (info.permissions.includes('video.import')) db.exec('PRAGMA auto_vacuum=FULL')
    db.exec('BEGIN; CREATE TABLE state (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
    db.prepare('INSERT INTO state VALUES (1, ?)').run(content)
    if (info.permissions.includes('video.import') && videoIds(content).size) {
      db.exec(videoTable)
      copyVideos(content, archive.prepare('SELECT * FROM videos WHERE app=? AND id=? ORDER BY part'),
        db.prepare('INSERT INTO videos VALUES (?, ?, ?, ?, ?)'), info.id, true)
    }
    if (usesImages(info)) {
      db.exec('CREATE TABLE images (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)')
      const add = db.prepare('INSERT INTO images VALUES (?, ?)')
      const used = mediaIds(content)
      for (const { id, bytes } of archive.prepare('SELECT id, bytes FROM media WHERE app = ?').iterate(info.id)) {
        if (typeof id !== 'string' || !mediaKey.test(id) || !used.delete(id))
          throw Error('备份图片标识无效')
        checkImage(bytes as Uint8Array)
        add.run(id, bytes)
      }
      if (used.size) throw Error('备份缺少图片，请重新导出')
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

export function importAppData(ws: Workspace, file: string, preview: BackupPreview, ids: string[]) {
  if (preview.stamp !== stamp(file)) throw Error('备份文件已变化，请重新选择')
  ws.scan()
  const allowed = new Map(preview.matches.map(app => [app.id, app]))
  const settings = ws.settings()
  const config: Settings = {}
  const changes: { target: string; next: string; previous?: string }[] = []
  const folder = ws.stageData()
  let archive: DatabaseSync | undefined
  let keepOriginals = false
  try {
    archive = openBackup(file)
    const read = archive.prepare('SELECT content, config FROM apps WHERE id = ? AND builtin = ?')
    for (const id of selection(ids)) {
      const { info } = ws.app(id)
      const match = allowed.get(id)
      if (match?.hash !== info.hash) throw Error('应用已变化，请重新选择备份')
      const row = read.get(id, Number(info.builtin))
      if (!row || typeof row.config !== 'string') throw Error('备份内容无效')
      if (!match.existing && wouldReplace(ws, info, row.content !== null, settings))
        throw Error(info.name + ' 已有新数据，请重新选择备份并确认覆盖')
      Object.assign(config, preferences(info, JSON.parse(row.config)))
      if (row.content === null) continue
      const next = join(folder, id + '.db')
      stageDatabase(archive, next, info, row.content as string)
      const target = ws.dataFile(id, true)!
      changes.push({ target, next, previous: existsSync(target) ? next + '.old' : undefined })
    }
    const hasConfig = Object.keys(config).length > 0
    if (hasConfig && Buffer.byteLength(JSON.stringify({ ...settings, ...config }, null, 2)) > 4194304)
      throw Error('导入后的设置文件过大')
    const installed: typeof changes = []
    try {
      for (const change of changes) {
        if (change.previous) renameSync(change.target, change.previous)
        installed.push(change)
        renameSync(change.next, change.target)
      }
      if (hasConfig) ws.settings(config)
    } catch (error) {
      keepOriginals = true
      for (const { target, previous } of installed.reverse()) {
        if (previous) renameSync(previous, target)
        else rmSync(target, { force: true })
      }
      keepOriginals = false
      throw error
    }
    return config
  } finally {
    archive?.close()
    if (!keepOriginals) rmSync(folder, { force: true, recursive: true })
  }
}
