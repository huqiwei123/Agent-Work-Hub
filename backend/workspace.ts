import { DatabaseSync } from 'node:sqlite'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { isUtf8 } from 'node:buffer'
import { basename, dirname, extname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { Ajv } from 'ajv'
import {
  cardImageName, dayKey, initialItems, planTools, type AppInfo, type Item, type Manifest, type UninstallOptions,
} from '../packages/shared/model.ts'
import { appHash } from './appHash.ts'
import { appToolSchema, validateAppCall } from './appTools.ts'
import { feedId } from '../packages/shared/feed.ts'
import { applyChange, availableTools, taskFields, toolsForApp, type TaskChange } from '../packages/shared/planActions.ts'
import { checkBackgrounds, checkWidgets, defaultWidgets } from '../packages/shared/widgets.ts'

const validate = new Ajv().compile<Manifest>({
  type: 'object',
  required: ['id', 'name', 'version', 'apiVersion', 'entry', 'permissions'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', pattern: '^[a-z][a-z0-9.-]{0,62}[a-z0-9]$' },
    name: { type: 'string', minLength: 1, maxLength: 40 },
    version: { type: 'string', pattern: '^[0-9]+[.][0-9]+[.][0-9]+$' },
    description: { type: 'string', maxLength: 180 },
    apiVersion: { const: 1 },
    entry: { const: 'main.js' },
    assistant: { type: 'boolean' },
    assistantTools: {
      type: 'array', maxItems: 16, uniqueItems: true, items: { anyOf: [{ enum: planTools }, appToolSchema] },
    },
    widget: {
      type: 'object',
      required: ['type', 'size', 'previewSeconds'],
      additionalProperties: false,
      properties: {
        type: { const: 'countdown' },
        size: { const: 'medium' },
        previewSeconds: { type: 'integer', minimum: 1, maximum: 86400 },
      },
    },
    cardBackground: {
      type: 'object',
      required: ['light'],
      additionalProperties: false,
      properties: { light: { type: 'string' }, dark: { type: 'string' } },
    },
    permissions: {
      type: 'array',
      uniqueItems: true,
      items: { enum: ['storage.read', 'storage.write', 'feed.read'] },
    },
  },
})
function checked(path: string, dir = false) {
  const s = lstatSync(path)
  if (s.isSymbolicLink() || !(dir ? s.isDirectory() : s.isFile())) throw Error('资源类型无效')
  return s
}
function directory(parent: string, child: string) {
  const path = join(parent, child)
  if (!existsSync(path)) mkdirSync(path)
  checked(path, true)
  return path
}
function bytes(path: string) {
  if (checked(path).size > 4194304) throw Error(basename(path) + ' 文件过大，最大支持 4 MiB')
  return readFileSync(path)
}
// A missing or unsupported cover should not prevent installation.
function readCover(location: string, file?: string) {
  if (!file || !cardImageName.test(file)) return
  try {
    const path = join(location, file)
    if (checked(path).size > 512 * 1024) return
    const data = readFileSync(path)
    const header = data.toString('hex', 0, 12)
    let format: string
    if (header.startsWith('89504e470d0a1a0a')) format = 'png'
    else if (header.startsWith('ffd8ff')) format = 'jpeg'
    else if (/^52494646.{8}57454250$/.test(header)) format = 'webp'
    else return
    return { format, data }
  } catch {
    return undefined
  }
}
function readIcon(location: string) {
  const image = readCover(location, 'icon.png')
  return image?.format === 'png' ? image.data : undefined
}
function cardImage(location: string, file?: string) {
  const cover = readCover(location, file)
  if (cover) return 'data:image/' + cover.format + ';base64,' + cover.data.toString('base64')
}
function json(path: string, fallback: any) {
  return existsSync(path)
    ? JSON.parse(
        bytes(path)
          .toString('utf8')
          .replace(/^\uFEFF/, '')
      )
    : fallback
}
function save(path: string, value: unknown) {
  const temp = path + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx' })
  renameSync(temp, path)
}
const reservedIds = new Set(['home', 'market', 'settings', 'bot', 'folder', 'constructor', 'prototype'])
function readManifest(file: string, directoryName?: string) {
  let manifest: unknown
  try {
    manifest = json(file, null)
  } catch (error) {
    if (error instanceof SyntaxError) throw Error('manifest.json 格式错误，请检查 JSON 语法')
    throw error
  }
  if (!validate(manifest) || !manifest.name.trim())
    throw Error('应用清单无效，请检查 manifest.json 的字段和 API 版本')
  const names = new Set<string>(planTools)
  for (const tool of manifest.assistantTools ?? []) {
    if (typeof tool === 'string') {
      if (manifest.id !== 'plan') throw Error('工作规划工具仅限内置工作规划')
      continue
    }
    if (manifest.id === 'plan' || names.has(tool.name) ||
        tool.parameters.required?.some(key => !Object.hasOwn(tool.parameters.properties, key)))
      throw Error('应用工具名称或必填参数无效')
    names.add(tool.name)
  }
  if (manifest.permissions.includes('feed.read') && manifest.id !== feedId)
    throw Error('订阅读取权限仅限经过校验的 X 应用')
  if (directoryName !== undefined && manifest.id !== directoryName)
    throw Error('应用目录名与 manifest.json 中的 ID 不一致')
  if (reservedIds.has(manifest.id)) throw Error('应用 ID 与工作台冲突')
  return manifest
}

function scriptManifest(file: string, js: Buffer): Manifest {
  const name = basename(file, extname(file)).trim()
  return {
    id: 'script-' + createHash('sha256').update(js).digest('hex').slice(0, 24),
    name: Array.from(name).slice(0, 40).join('') || '本地脚本',
    description: 'JavaScript · ' + Array.from(basename(file)).slice(0, 160).join(''),
    version: '1.0.0',
    apiVersion: 1,
    entry: 'main.js',
    permissions: ['storage.read', 'storage.write'],
  }
}
type Bundle = { info: AppInfo; js: Buffer; css: Buffer }
// Older generated checklists bootstrap from a literal in main.js when read() returns null.
function legacyChecklist(bundle: Bundle) {
  return !bundle.info.builtin && /^my-[a-f0-9]{8}$/.test(bundle.info.id) &&
    bundle.js.subarray(0, 32).toString().startsWith('globalThis.initialChecklist=')
}

function dataBucket(info: AppInfo) {
  // Keep the original X database across the move to a separately uploaded package.
  return info.builtin || info.id === feedId ? info.id : 'local-' + info.id
}

function removalTarget(base: string, name: string) {
  checked(dirname(base), true)
  checked(base, true)
  const path = join(base, name)
  if (!existsSync(path)) return
  checked(path, true)
  const target = realpathSync(path)
  if (dirname(target) !== realpathSync(base)) throw Error('应用目录位置已变化，请刷新后重试')
  return target
}

export class Workspace {
  config: string
  appsDir: string
  data: string
  trusted: string
  root: string
  builtin: string
  bundles = new Map<string, Bundle>()
  private seedPlan = false
  constructor(root: string, builtin: string, device: string) {
    this.root = root
    this.builtin = builtin
    const dir = directory(root, '.awh')
    this.config = directory(dir, 'config')
    this.appsDir = directory(dir, 'apps')
    this.data = directory(dir, 'data')
    this.trusted = join(device, 'access-' + createHash('sha256').update(root).digest('hex') + '.json')
  }
  historyPath() {
    const dir = directory(this.root, '.awh')
    const path = join(directory(dir, 'agents'), 'conversations.db')
    if (existsSync(path)) checked(path)
    return path
  }
  get stateFile() {
    return join(this.config, 'enabled-apps.json')
  }
  settings(data?: unknown) {
    const file = join(this.config, 'settings.json')
    if (data && typeof data === 'object') save(file, { ...json(file, {}), ...data })
    return json(file, {})
  }
  private readLayout() {
    checked(this.config, true)
    const file = join(this.config, 'layout.json')
    const layout = json(file, {})
    if (!layout || typeof layout !== 'object' || Array.isArray(layout))
      throw Error('组件台布局文件无效')
    return { file, layout }
  }
  widgetLayout() {
    const { layout } = this.readLayout()
    return {
      widgets: checkWidgets(layout.widgets ?? defaultWidgets),
      backgrounds: checkBackgrounds(layout.widgetBackgrounds ?? {}),
    }
  }
  widgets(data?: unknown, backgrounds?: unknown) {
    if (data === undefined) return this.widgetLayout().widgets
    const { file, layout } = this.readLayout()
    const widgets = checkWidgets(data)
    if (backgrounds !== undefined) layout.widgetBackgrounds = checkBackgrounds(backgrounds)
    layout.widgets = widgets
    // Keep the layout readable by bytes() after an image change.
    if (Buffer.byteLength(JSON.stringify(layout, null, 2)) > 4194304)
      throw Error('组件背景图总量过大，请减少图片或使用较小的图片')
    save(file, layout)
    return widgets
  }
  private matchesFeed(hash: string) {
    const file = join(dirname(this.builtin), 'x-feed.sha256')
    return existsSync(file) && bytes(file).toString('utf8').trim() === hash
  }
  importApp(file: string) {
    const packaged = basename(file).toLowerCase() === 'manifest.json'
    if (!packaged && extname(file).toLowerCase() !== '.js')
      throw Error('请选择 .js 脚本或应用包中的 manifest.json')
    const source = dirname(file)
    const declared = packaged ? readManifest(file) : undefined
    const entry = packaged ? join(source, 'main.js') : file
    if (!existsSync(entry))
      throw Error(packaged ? '请将 main.js 放在 manifest.json 所在目录' : '找不到所选脚本，请重新选择')
    const js = bytes(entry)
    if (!isUtf8(js) || !js.toString().trim() || js.includes(0))
      throw Error('请选择有内容的 UTF-8 脚本')
    const manifest = declared ?? scriptManifest(file, js)
    const { id, cardBackground } = manifest
    checked(dirname(this.appsDir), true)
    checked(this.appsDir, true)
    const target = join(this.appsDir, id)
    if (existsSync(join(this.builtin, id)))
      throw Error('应用 ID 与随软件分发的应用冲突')
    if (existsSync(target)) throw Error('该应用已在应用目录中，未覆盖已有文件')

    // The watcher ignores hidden folders until the complete package is published.
    const stage = mkdtempSync(join(this.appsDir, '.import-'))
    try {
      writeFileSync(join(stage, 'main.js'), js)
      writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest))
      const styles = join(source, 'styles.css')
      const css = packaged && existsSync(styles) ? bytes(styles) : undefined
      if (id === feedId && !this.matchesFeed(appHash(false, manifest, js, css ?? Buffer.alloc(0))))
        throw Error('X 应用包校验失败，请上传与当前工作台版本匹配的应用包')
      if (css) writeFileSync(join(stage, 'styles.css'), css)
      const icon = packaged && readIcon(source)
      if (icon) writeFileSync(join(stage, 'icon.png'), icon)
      if (cardBackground) {
        for (const name of new Set([cardBackground.light, cardBackground.dark])) {
          if (!name) continue
          const cover = readCover(source, name)
          if (cover) writeFileSync(join(stage, name), cover.data)
        }
      }
      // A previously approved copy may have been removed outside the marketplace.
      const trust = json(this.trusted, {})
      if (Object.hasOwn(trust, id)) {
        delete trust[id]
        save(this.trusted, trust)
      }
      renameSync(stage, target)
    } catch (error) {
      rmSync(stage, { recursive: true, force: true })
      throw error
    }
    return { id, catalog: this.scan() }
  }
  scan() {
    const issues: string[] = []
    const enabled = json(this.stateFile, null)
    const trust = json(this.trusted, {})
    const next = new Map<string, Bundle>()
    for (const base of [this.builtin, this.appsDir]) {
      const builtin = base === this.builtin
      checked(base, true)
      for (const dir of readdirSync(base, { withFileTypes: true })) {
        if (!dir.isDirectory() || dir.name.startsWith('.')) continue
        try {
          const location = join(base, dir.name)
          checked(location, true)
          const manifest = readManifest(join(location, 'manifest.json'), dir.name)
          const { id } = manifest
          if (next.has(id)) throw Error('应用 ID 冲突')
          const js = bytes(join(location, 'main.js'))
          if (!js.length) throw Error('缺少脚本内容')
          const styles = join(location, 'styles.css')
          const css = existsSync(styles) ? bytes(styles) : Buffer.alloc(0)
          const hash = appHash(builtin, manifest, js, css)
          if (builtin && id === feedId) throw Error('X 仅支持作为本地应用上传')
          const approved = Array.isArray(enabled) && enabled.includes(id) && trust[id] === hash
          const active = builtin || (approved && (id !== feedId || this.matchesFeed(hash)))
          const info: AppInfo = { ...manifest, builtin, enabled: active, hash }
          const icon = readIcon(location)
          if (icon) info.iconImage = 'data:image/png;base64,' + icon.toString('base64')
          if (manifest.cardBackground) {
            const { light, dark } = manifest.cardBackground
            info.cardImages = { light: cardImage(location, light), dark: cardImage(location, dark) }
          }
          next.set(id, { info, js, css })
        } catch (e) {
          issues.push(dir.name + ' · ' + (e as Error).message)
        }
      }
    }
    this.bundles = next
    const apps = Array.from(next.values(), (b) => b.info)
    if (enabled === null) {
      save(
        this.stateFile,
        apps.filter((a) => a.enabled).map((a) => a.id)
      )
      // Only a new workspace gets sample tasks. A missing database can also mean deletion.
      this.seedPlan = !!next.get('plan')?.info.builtin
    }
    return { apps, issues, root: this.root }
  }
  app(id: string) {
    const b = this.bundles.get(id)
    if (!b?.info.enabled) throw Error('应用已停用，请重新加载')
    return b
  }
  planTools() {
    return availableTools(this.bundles.get('plan')?.info)
  }
  assistantTools(id: string, hash?: string) {
    if (id === 'bot') return []
    const { info } = this.app(id)
    if (info.hash !== hash || !info.assistant)
      throw Error('应用或智能体接入设置已变化，请重新打开助手。')
    return toolsForApp(info)
  }
  confirmAppTool(id: string, hash: string, call: { tool: string; args: unknown }) {
    return validateAppCall(this.assistantTools(id, hash), call.tool, call.args)
  }
  confirmTask(change: TaskChange) {
    const name = change.original ? 'plan_update_task' : 'plan_create_task'
    if (!this.planTools().includes(name) || this.app('plan').info.hash !== change.hash)
      throw Error('工作规划或授权已变化，请重新生成草稿。')
    // The service handles one command at a time. Merge into the latest rows, not the chat snapshot.
    const rows = applyChange(this.storage('plan', false), change)
    this.storage('plan', true, rows)
    return rows
  }
  confirmSchedule(change: { hash: string; day: string; before: Item[]; draft: Item[] }) {
    if (!this.planTools().includes('plan_schedule_today') || this.app('plan').info.hash !== change.hash)
      throw Error('工作规划或授权已变化，请重新排程。')
    const rows: Item[] = this.storage('plan', false)
    if (change.day !== dayKey() || JSON.stringify(rows) !== JSON.stringify(change.before))
      throw Error('任务已变化，请重新排程。')
    const times = new Map(change.draft.map(t => [t.id, taskFields(t).time]))
    const result = rows.map(t => {
      if (!times.has(t.id)) return t
      if (t.date !== change.day || t.done || t.end || !times.get(t.id)) throw Error('排程草稿无效。')
      return { ...t, time: times.get(t.id), changed: Date.now() }
    })
    this.storage('plan', true, result)
    return result
  }
  private verifiedBundle(id: string, hash: string) {
    this.scan()
    const bundle = this.bundles.get(id)
    if (!bundle || bundle.info.hash !== hash) throw Error('应用已变化，请刷新后重新确认')
    if (bundle.info.builtin) throw Error('官方内置应用无法卸载或移除')
    return bundle
  }
  removeApp(id: string, hash: string, wasEnabled: boolean, removeData: boolean) {
    const bundle = this.verifiedBundle(id, hash)
    if (bundle.info.enabled !== wasEnabled) throw Error('应用状态已变化，请重新确认移除')
    return this.updateApp(bundle, false, { removeFiles: true, removeData: removeData === true })
  }
  enable(id: string, hash: string, value: boolean, options?: UninstallOptions) {
    const bundle = this.verifiedBundle(id, hash)
    if (value && id === feedId && !this.matchesFeed(hash))
      throw Error('X 应用包已变化，请移除后上传与当前工作台版本匹配的应用包')
    if ((options?.removeFiles || options?.removeData) && (value !== false || !bundle.info.enabled))
      throw Error('应用状态已变化，请重新确认卸载')
    return this.updateApp(bundle, value, options)
  }
  private updateApp(bundle: Bundle, value: boolean, options?: UninstallOptions) {
    const { id, hash } = bundle.info
    const targets: { path: string; label: string }[] = []
    if (options?.removeFiles === true) {
      const path = removalTarget(this.appsDir, id)
      if (path) targets.push({ path, label: '应用文件' })
    }
    if (options?.removeData === true) {
      const path = removalTarget(this.data, dataBucket(bundle.info))
      if (path) targets.push({ path, label: '应用数据' })
      if (legacyChecklist(bundle)) {
        checked(this.config, true)
        save(join(this.config, 'reset-' + id + '.json'), true)
      }
    }
    const trust = json(this.trusted, {})
    const enabled = new Set<string>(json(this.stateFile, []))
    if (value) {
      enabled.add(id)
      trust[id] = hash
    } else {
      enabled.delete(id)
      delete trust[id]
    }
    save(this.trusted, trust)
    save(this.stateFile, [...enabled])
    // Revocation must reach the host even if Windows has locked a file.
    const failed: string[] = []
    for (const { path, label } of targets) {
      try {
        rmSync(path, { recursive: true })
      } catch {
        failed.push(label)
      }
    }
    return { ...this.scan(), failed }
  }
  storage(id: string, write: boolean, value?: unknown) {
    const bundle = this.app(id)
    const { info } = bundle
    if (!info.permissions.includes(write ? 'storage.write' : 'storage.read'))
      throw Error('该应用没有所需的存储权限')
    const seed = this.seedPlan && info.builtin && id === 'plan'
    const reset = legacyChecklist(bundle) && existsSync(join(this.config, 'reset-' + id + '.json'))
    const initial = seed ? initialItems(id) : info.builtin || reset ? [] : null
    const result = this.accessState(dataBucket(info), write, write ? value : initial)
    if (seed) this.seedPlan = false
    return result
  }
  initializeChecklist(id: string, rows: unknown[]) {
    if (!/^my-[a-f0-9]{8}$/.test(id)) throw Error('清单标识无效')
    this.accessState('local-' + id, false, rows)
  }
  // Reads initialize a missing row but never overwrite a saved one.
  private accessState(bucket: string, write: boolean, data: unknown) {
    checked(this.data, true)
    const folder = directory(this.data, bucket)
    const path = join(folder, 'data.db')
    if (existsSync(path)) checked(path)
    const db = new DatabaseSync(path)
    try {
      db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
      const item = db.prepare('SELECT content FROM state WHERE id=1').get()
      if (!write && item) return JSON.parse(String(item.content))
      const content = JSON.stringify(data)
      if (!content || content.length > 2000000) throw Error('应用数据为空或超过容量限制')
      db.prepare('INSERT OR REPLACE INTO state VALUES (1, ?)').run(content)
      return data
    } finally {
      db.close()
    }
  }
}
