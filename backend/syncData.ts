import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Connection } from '../packages/shared/agent.ts'
import type { AppInfo } from '../packages/shared/model.ts'
import type { SyncOptions } from '../packages/shared/sync.ts'
import { mediaKey, usesImages } from '../packages/shared/creative.ts'
import type { AgentData } from './agentData.ts'
import type { FileCenter } from './fileCenter.ts'
import { validateState } from './appBackup.ts'
import { checkImage, json, mediaIds, type Workspace } from './workspace.ts'
import type { Records } from './githubSync.ts'

const portable = ['name', 'avatar', 'occupation', 'bio', 'agent', 'habits', 'alerts', 'sidebarOrder',
  'favorites', 'pinnedTabs', 'timelineFolded', 'notebookAutoComplete', 'notebookCover', 'notebookFont',
  'notebookFontSize', 'notebookCallouts', 'planCategories', 'browser']
const video = /awh:\/\/app\/video\/|data:video\//i
const secret = /^(?:api[_-]?key|password|token|access[_-]?token|refresh[_-]?token|authorization|cookie|secret|private[_-]?key)$/i

function checkCustom(value: any) {
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (secret.test(key) && child) throw Error('自定义应用中检测到凭据字段，请取消选择该应用')
    checkCustom(child)
  }
}

function publicState(id: string, value: any) {
  if (id === 'fitness' && value?.entries) {
    value.entries.video = []
    value.tags.video = []
    for (const item of [...value.entries.action, ...value.entries.stretch]) delete item.video
  }
  if (id === 'notebook' && value?.[0]) delete value[0].encrypted
  if (id === 'mosaic-pomodoro' && value?.end) value.end = 0
  return value
}

function preserveVideos(next: any, current: any) {
  if (!current?.entries) return
  if (!next?.entries) throw Error('无法用空数据替换本机健身视频库')
  next.entries.video = current.entries.video
  next.tags.video = current.tags.video
  for (const kind of ['action', 'stretch']) {
    for (const item of current.entries[kind]) {
      if (!item.video) continue
      const match = next.entries[kind].find((n: any) => n.id === item.id)
      if (match) match.video = item.video
      else if (!next.entries.video.some((row: any) => row.video === item.video)) next.entries.video.push(item)
    }
  }
}

export function appId(name: string) {
  const [type, id] = name.split(':')
  return ['app', 'option', 'image', 'sealed', 'local'].includes(type) ? id : ''
}

function appKey(info: AppInfo) {
  return info.builtin ? 'app:' + info.id : 'local:' + info.id + ':' + info.hash
}

export class SyncData {
  ws: Workspace
  agent: AgentData
  files: FileCenter
  prefs: Records = {}
  models: Pick<Connection, 'id' | 'name' | 'kind' | 'model' | 'additionalModels'>[] = []
  blocked = new Set<string>()
  skipped = 0
  oversized = 0
  constructor(ws: Workspace, agent: AgentData, files: FileCenter) {
    this.ws = ws
    this.agent = agent
    this.files = files
  }
  includes(name: string, scope: SyncOptions) {
    if (this.blocked.has(name)) return false
    const [kind, id] = name.split(':')
    if (kind === 'setting') return scope.settings && portable.includes(id)
    if (kind === 'model') return scope.settings && mediaKey.test(id)
    if (kind === 'layout') return scope.settings && name === 'layout:widgets'
    if (kind === 'pref') return scope.appearance && ['general', 'appearance'].includes(id)
    if (kind === 'chat') return scope.chats
    if (kind === 'file') return scope.files
    if (kind === 'package') return scope.packages
    const info = this.ws.bundles.get(id)?.info
    if (!info?.enabled || !info.permissions.includes('storage.read') || !info.permissions.includes('storage.write')) return false
    if (!info.builtin) return scope.local.includes(id) &&
      (name === appKey(info) || (!!info.settings && name === 'option:' + id + ':' + info.hash))
    if (id === 'video-player') return false // Playback positions refer only to local video versions.
    if (kind === 'sealed') return scope.sealed && scope.apps && name === 'sealed:notebook'
    if (kind === 'image') return scope.apps && usesImages(info)
    return name === appKey(info) && (id === 'vault' ? scope.sealed : scope.apps)
  }

  snapshot(scope: SyncOptions) {
    const data: Records = {}
    this.blocked.clear()
    this.skipped = 0
    this.oversized = 0
    const put = (key: string, value: unknown) => {
      if (value === undefined) return
      const raw = JSON.stringify(value)
      if (video.test(raw)) {
        this.blocked.add(key)
        this.skipped++
      } else data[key] = raw
    }
    if (scope.settings) {
      const settings = this.ws.settings()
      // Imported presets have no endpoint, token or path and cannot be used until confirmed locally.
      for (const row of [...this.models, ...(settings.syncModels ?? [])]) {
        const { id, kind, name, model, additionalModels } = row
        if (mediaKey.test(id)) put('model:' + id, { id, kind, name, model, additionalModels })
      }
      for (const key of portable) put('setting:' + key, settings[key])
      if (existsSync(join(this.ws.config, 'layout.json'))) put('layout:widgets', this.ws.widgetLayout())
    }
    if (scope.appearance) for (const key of ['general', 'appearance']) {
      if (this.prefs[key]) data['pref:' + key] = this.prefs[key]
      else if (!(key in this.prefs)) this.blocked.add('pref:' + key)
    }
    if (scope.chats) for (const chat of this.agent.history()) {
      for (const msg of chat.messages) {
        for (const field of ['change', 'draft', 'appCall', 'appHash']) delete msg[field]
        if (msg.status === 'pending') msg.status = 'stopped'
      }
      put('chat:' + chat.id, chat)
    }
    if (scope.files) for (const { id } of this.files.list()) {
      const file = this.files.syncFile(id)
      if (file) put('file:' + id, file)
      else {
        this.blocked.add('file:' + id)
        if (file === null) this.oversized++
        else this.skipped++
      }
    }
    for (const { info, js, css } of this.ws.bundles.values()) {
      const key = appKey(info), id = info.id
      if (!this.includes(key, scope)) continue
      if (!info.builtin) {
        if (info.settings) {
          const values = this.ws.localOptions(id, info.hash)
          checkCustom(values)
          put('option:' + id + ':' + info.hash, values)
        }
        if (scope.packages) {
          const manifest = json(join(this.ws.appsDir, id, 'manifest.json'), null)
          const code = { manifest, js: js.toString(), css: css.toString(), icon: info.iconImage, covers: info.cardImages }
          if (!video.test(JSON.stringify(code))) put('package:' + id + ':' + info.hash, code)
        }
      }
      const file = this.ws.dataFile(id, false)
      if (!file) continue
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        db.exec('BEGIN')
        if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state'").get()) continue
        const row = db.prepare('SELECT content FROM state WHERE id=1').get()
        if (!row) continue
        const value = JSON.parse(String(row.content))
        if (id === 'notebook' && scope.sealed) put('sealed:notebook', value?.[0]?.encrypted)
        const content = JSON.stringify(info.builtin ? publicState(id, value) : value)
        if (video.test(content)) {
          this.blocked.add(key)
          this.skipped++
          continue
        }
        if (!info.builtin) checkCustom(value)
        validateState(info, content)
        if (content !== '[]' && content !== 'null') data[key] = content
        if (usesImages(info)) for (const media of mediaIds(content, id)) {
          const bytes = db.prepare('SELECT bytes FROM images WHERE id=?').get(media)?.bytes as Uint8Array
          checkImage(bytes, id)
          data['image:' + id + ':' + media] = Buffer.from(bytes).toString('base64')
        }
      } finally { db.close() }
    }
    return data
  }

  private writeApp(id: string, data: Records, scope: SyncOptions) {
    const { info } = this.ws.app(id)
    const key = appKey(info)
    if (!this.includes(key, scope)) throw Error('应用授权已变化')
    const raw = data[key] ?? (info.builtin ? '[]' : 'null')
    if (video.test(raw)) throw Error('不能从远端恢复视频')
    validateState(info, raw)
    const next = JSON.parse(raw)
    if (!info.builtin) checkCustom(next)
    const db = new DatabaseSync(this.ws.dataFile(id, true)!)
    try {
      db.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
      const previous = JSON.parse(String(db.prepare('SELECT content FROM state WHERE id=1').get()?.content ?? 'null'))
      if (id === 'fitness') preserveVideos(next, previous)
      if (id === 'notebook') {
        const encrypted = scope.sealed ? JSON.parse(data['sealed:notebook'] ?? 'null') : previous?.[0]?.encrypted
        if (encrypted && !next[0]) throw Error('请先恢复普通笔记，再恢复加密文件夹')
        if (next[0]) {
          delete next[0].encrypted
          if (encrypted) next[0].encrypted = encrypted
        }
      }
      if (usesImages(info)) {
        db.exec('CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)')
        const add = db.prepare('INSERT OR REPLACE INTO images VALUES (?,?)')
        for (const media of mediaIds(raw, id)) {
          const bytes = Buffer.from(data['image:' + id + ':' + media] || '', 'base64')
          if (!mediaKey.test(media)) throw Error('图片标识无效')
          checkImage(bytes, id)
          add.run(media, bytes)
        }
      }
      const content = JSON.stringify(next)
      validateState(info, content)
      db.prepare('INSERT OR REPLACE INTO state VALUES (1, ?)').run(content)
      db.exec('COMMIT')
    } finally { db.close() }
  }

  apply(data: Records, changes: string[], scope: SyncOptions) {
    const apps = new Set<string>()
    const settings: Record<string, unknown> = {}
    for (const key of changes) {
      if (!this.includes(key, scope)) throw Error('同步范围已变化')
      const [kind, id, hash] = key.split(':')
      const value = () => data[key] === undefined ? undefined : JSON.parse(data[key])
      if (kind === 'setting') settings[id] = value()
      if (kind === 'model') {
        const list = (settings.syncModels ?? this.ws.settings().syncModels ?? []) as typeof this.models
        const rows = list.filter(row => row.id !== id)
        if (data[key]) {
          const { kind, name, model, additionalModels } = value()
          if (!['api', 'codex', 'claude'].includes(kind) || ![name, model, additionalModels].every(v => typeof v === 'string'))
            throw Error('模型偏好格式无效')
          rows.push({ id, kind, name, model, additionalModels })
        }
        settings.syncModels = rows
      }
      if (kind === 'pref') this.prefs[id] = data[key] ?? ''
      if (kind === 'layout') this.ws.widgets(value()?.widgets ?? [], value()?.backgrounds ?? {})
      if (kind === 'file') this.files.syncReplace(id, value())
      if (kind === 'chat') {
        const chat = value()
        if (chat === undefined) this.agent.remove(id)
        else {
          if (chat.id !== id || !Array.isArray(chat.messages)) throw Error('对话格式无效')
          this.agent.save(chat)
        }
      }
      if (kind === 'option' && data[key]) {
        checkCustom(value())
        this.ws.localOptions(id, hash, value())
      }
      if (['app', 'sealed', 'local', 'image'].includes(kind)) apps.add(id)
    }
    if (Object.keys(settings).length) this.ws.settings(settings)
    for (const id of apps) this.writeApp(id, data, scope)
  }

  // Untrusted code is staged only after an explicit click. The marketplace still requires authorization.
  importPackage(id: string, raw: string) {
    const { manifest, js, css, icon, covers } = JSON.parse(raw)
    if (manifest?.id !== id || this.ws.bundles.has(id)) throw Error('应用标识无效或应用已存在')
    const stage = mkdtempSync(join(tmpdir(), 'awh-package-'))
    try {
      const path = join(stage, 'manifest.json')
      writeFileSync(path, JSON.stringify(manifest))
      writeFileSync(join(stage, 'main.js'), js)
      if (css) writeFileSync(join(stage, 'styles.css'), css)
      const image = (file: string, data?: string) => {
        if (data && /^[\w-]+\.(webp|png|jpe?g)$/i.test(file))
          writeFileSync(join(stage, file), Buffer.from(data.split(',')[1], 'base64'))
      }
      image('icon.png', icon)
      for (const mode of ['dark', 'light']) image(manifest.cardBackground?.[mode], covers?.[mode])
      return this.ws.importApp(path)
    } finally { rmSync(stage, { recursive: true, force: true }) }
  }
}
