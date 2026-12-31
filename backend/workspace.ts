import { previewElements } from '../apps/whiteboard/preview.ts'
import { localAppFileMiB, optionValue } from '../packages/shared/workshop.ts'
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
import { cleanVideos, importVideo, videoTable } from './appVideo.ts'
import { appHash } from './appHash.ts'
import { appToolSchema, modelAppTool, validateAppCall } from './appTools.ts'
import { creativeApps, isCreativeApp, isStickerGif, mediaKey, mediaPrefix, noteImagePrefix, usesImages, type BoardReference } from '../packages/shared/creative.ts'
import type { Boards } from '../apps/whiteboard/scene.ts'
import { feedId } from '../packages/shared/feed.ts'
import { policyFor, policyKey, type SavedPolicy } from './assistantSettings.ts'
import { assistantEnabled, canInvite, defaultPrompt, requiresApproval, type AssistantPolicy } from '../packages/shared/assistantPolicy.ts'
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
    settings: {
      type: 'array', maxItems: 32,
      items: {
        type: 'object', additionalProperties: false, required: ['key', 'label', 'type', 'default'],
        properties: {
          key: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,39}$' },
          label: { type: 'string', minLength: 1, maxLength: 60 },
          type: { enum: ['text', 'number', 'switch', 'select', 'color', 'date', 'time'] },
          default: {}, options: { type: 'array', maxItems: 50, uniqueItems: true,
            items: { type: 'string', minLength: 1, maxLength: 80 } },
        },
      },
    },
    assistant: { type: 'boolean' },
    assistantPrompt: { type: 'string', maxLength: 2000, pattern: '\\S', not: { pattern: '\\u0000' } },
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
      items: { enum: ['storage.read', 'storage.write', 'feed.read', 'source.read', 'video.import', 'file.export'] },
    },
  },
})
function checked(path: string, dir = false) {
  const s = lstatSync(path)
  if (s.isSymbolicLink() || !(dir ? s.isDirectory() : s.isFile())) throw Error('资源类型无效')
  return s
}
export function directory(parent: string, child: string) {
  const path = join(parent, child)
  if (!existsSync(path)) mkdirSync(path)
  checked(path, true)
  return path
}
function bytes(path: string, maxMiB = 4) {
  const size = checked(path).size
  if (size > maxMiB * 1024 ** 2)
    throw Error(basename(path) + ' 文件过大（' + size.toLocaleString('zh-CN') + ' 字节），最大支持 ' + maxMiB + ' MiB')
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
export function json(path: string, fallback: any) {
  return existsSync(path)
    ? JSON.parse(
        bytes(path)
          .toString('utf8')
          .replace(/^\uFEFF/, '')
      )
    : fallback
}
export function save(path: string, value: unknown) {
  const temp = path + '.' + crypto.randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx' })
  renameSync(temp, path)
}
const reservedIds = new Set(['home', 'market', 'settings', 'bot', 'folder', 'constructor', 'prototype'])
function readManifest(file: string, directoryName?: string, builtin = false) {
  let manifest: unknown
  try {
    manifest = json(file, null)
  } catch (error) {
    if (error instanceof SyntaxError) throw Error('manifest.json 格式错误，请检查 JSON 语法')
    throw error
  }
  return verifyManifest(manifest, directoryName, builtin)
}
export function verifyManifest(manifest: unknown, directoryName?: string, builtin = false) {
  if (!validate(manifest) || !manifest.name.trim())
    throw Error('应用清单无效，请检查 manifest.json 的字段和 API 版本')
  const keys = new Set(['constructor', 'prototype'])
  for (const field of manifest.settings ?? []) {
    if (keys.has(field.key) || !field.label.trim() || !optionValue(field, field.default))
      throw Error('应用配置的名称、类型或默认值无效')
    keys.add(field.key)
  }
  const names = new Set<string>(planTools)
  for (const tool of manifest.assistantTools ?? []) {
    if (typeof tool === 'string') {
      if (manifest.id !== 'plan') throw Error('工作规划工具仅限内置工作规划')
      continue
    }
    if (manifest.id === 'plan' || names.has(tool.name) ||
        tool.parameters.required?.some(key => !Object.hasOwn(tool.parameters.properties, key)))
      throw Error('应用工具名称或必填参数无效')
    if (tool.preview === 'mindmap') {
      const { properties, required } = tool.parameters
      if (Object.keys(properties).length !== 4 ||
          !['title', 'outline', 'structure', 'theme'].every(key => properties[key]?.type === 'string') ||
          required?.length !== 2 || !required.includes('title') || !required.includes('outline'))
        throw Error('导图预览需要标题、大纲、结构和配色四个字符串参数，标题和大纲必填')
    }
    names.add(tool.name)
  }
  if (!builtin && manifest.id === feedId) throw Error('X 订阅已内置，无需上传')
  if (manifest.permissions.includes('feed.read') && !(builtin && manifest.id === feedId))
    throw Error('订阅读取权限仅限内置 X 订阅')
  if (manifest.permissions.includes('video.import') &&
      (!manifest.permissions.includes('storage.read') || !manifest.permissions.includes('storage.write')))
    throw Error('导入视频需要应用数据读写权限')
  if (manifest.permissions.includes('source.read') && !(builtin && ['reader', 'ideas'].includes(manifest.id)))
    throw Error('网页读取权限仅限内置信息订阅和灵感收集')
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

export const formerLocalApps = ['daily-weekly-report', 'fitness', 'mosaic-pomodoro', 'xmind']

export function storageLimit(info: AppInfo) {
  if (info.builtin && info.id === 'notebook') return Infinity
  return isCreativeApp(info) || (info.builtin && ['bookmarks', 'word', 'excel', 'image-editor'].includes(info.id)) ? 32 * 1024 * 1024 : 2000000
}

export function mediaIds(content: string, app?: string) {
  const pattern = app === 'notebook'
    ? /"(?:cover|src)"\s*:\s*"awh:\/\/app\/note-image\/([a-f0-9-]{36})"/g
    : /awh:\/\/app\/media\/([a-f0-9-]{36})/g
  return new Set(Array.from(content.matchAll(pattern), m => m[1]))
}

export function checkImage(bytes: Uint8Array, app?: string) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 6 * 1024 * 1024) throw Error('图片无效或超过 6 MB')
  if (app === 'notebook' && isStickerGif(bytes)) return
  if (Buffer.from(bytes.subarray(0, 4)).toString() !== 'RIFF' ||
      Buffer.from(bytes.subarray(8, 12)).toString() !== 'WEBP') throw Error('图片无效或超过 6 MB')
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
  private assistantFile: string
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
    const key = createHash('sha256').update(root).digest('hex')
    this.trusted = join(device, 'access-' + key + '.json')
    this.assistantFile = join(device, 'assistants-' + key + '.json')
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
    checked(this.config, true)
    const file = join(this.config, 'settings.json')
    if (data && typeof data === 'object') save(file, { ...json(file, {}), ...data })
    return json(file, {})
  }
  optionsFile(info: AppInfo, create: boolean) {
    const bucket = this.dataBucket(info)
    if (!create && !existsSync(join(this.data, bucket, 'options.json'))) return
    checked(this.data, true)
    const file = join(directory(this.data, bucket), 'options.json')
    if (existsSync(file)) checked(file)
    return file
  }
  localOptions(id: string, hash: string, values?: Record<string, unknown>) {
    const { info } = this.app(id)
    if (info.builtin || !info.settings || info.hash !== hash) throw Error('应用配置已变化，请重新打开')
    const file = this.optionsFile(info, true)!
    const stored = json(file, {})
    const result = Object.fromEntries(info.settings.map(field => {
      const value = (values ?? stored)?.[field.key]
      if (optionValue(field, value)) return [field.key, value]
      if (values) throw Error('请检查「' + field.label + '」')
      return [field.key, field.default]
    }))
    if (values) save(file, { ...stored, ...result })
    return result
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
  importApp(file: string) {
    const packaged = basename(file).toLowerCase() === 'manifest.json'
    if (!packaged && extname(file).toLowerCase() !== '.js')
      throw Error('请选择 .js 脚本或应用包中的 manifest.json')
    const source = dirname(file)
    const declared = packaged ? readManifest(file) : undefined
    const entry = packaged ? join(source, 'main.js') : file
    if (!existsSync(entry))
      throw Error(packaged ? '请将 main.js 放在 manifest.json 所在目录' : '找不到所选脚本，请重新选择')
    const js = bytes(entry, localAppFileMiB)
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
    const styles = join(source, 'styles.css')
    const css = packaged && existsSync(styles) ? bytes(styles, localAppFileMiB) : undefined

    // The watcher ignores hidden folders until the complete package is published.
    const stage = mkdtempSync(join(this.appsDir, '.import-'))
    try {
      writeFileSync(join(stage, 'main.js'), js)
      writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest))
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
    const policies: Record<string, SavedPolicy> = json(this.assistantFile, {})
    const next = new Map<string, Bundle>()
    for (const base of [this.builtin, this.appsDir]) {
      const builtin = base === this.builtin
      checked(base, true)
      for (const dir of readdirSync(base, { withFileTypes: true })) {
        if (!dir.isDirectory() || dir.name.startsWith('.')) continue
        // Ignore superseded packages without running or deleting the user's local code.
        if (!builtin && (dir.name === feedId ||
            (formerLocalApps.includes(dir.name) && existsSync(join(this.builtin, dir.name))))) continue
        try {
          const location = join(base, dir.name)
          checked(location, true)
          const manifest = readManifest(join(location, 'manifest.json'), dir.name, builtin)
          const { id } = manifest
          if (next.has(id)) throw Error('应用 ID 冲突')
          const limit = builtin ? 4 : localAppFileMiB
          const js = bytes(join(location, 'main.js'), limit)
          if (!js.length) throw Error('缺少脚本内容')
          const styles = join(location, 'styles.css')
          const css = existsSync(styles) ? bytes(styles, limit) : Buffer.alloc(0)
          const hash = appHash(builtin, manifest, js, css)
          const approved = Array.isArray(enabled) && enabled.includes(id) && trust[id] === hash
          const info: AppInfo = { ...manifest, builtin, enabled: builtin || approved, hash }
          const saved = policies[policyKey(info)]
          if (info.enabled && info.assistant && saved) {
            info.policy = policyFor(info, saved.policy, saved.hash !== hash)
            info.policyRevision = saved.revision
            info.promptChanged = !!info.policy.prompt && saved.original !== defaultPrompt(info)
          }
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
    // Keep 工作规划 first in the sidebar and app settings as built-ins are added.
    const order = ['plan', 'routine', 'notebook', 'image-editor', 'video-player', ...creativeApps, feedId, 'browser', 'bookmarks', 'vault', ...formerLocalApps, 'pdf', 'word', 'excel', 'codex']
    const rank = (app: AppInfo) => app.builtin && order.includes(app.id) ? order.indexOf(app.id) : order.length
    apps.sort((a, b) => rank(a) - rank(b))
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
  saveAssistant(id: string, hash: string, value: AssistantPolicy, revision?: string) {
    const { info } = this.app(id)
    const all: Record<string, SavedPolicy> = json(this.assistantFile, {})
    const key = policyKey(info)
    if (!info.assistant || hash !== info.hash || all[key]?.revision !== revision)
      throw Error('应用或设置已变化，请重新打开配置。')
    const policy = policyFor(info, value)
    const next = crypto.randomUUID()
    all[key] = { hash, policy, revision: next, original: defaultPrompt(info) }
    save(this.assistantFile, all)
    Object.assign(info, { policy, policyRevision: next, promptChanged: false })
    return info
  }
  checkExecution(id: string, requested: string, resolved: string, delegated: boolean, auto?: { revision?: string }) {
    const { info } = this.app(id)
    if (!toolsForApp(info, delegated).some(t => (typeof t === 'string' ? t : t.name) === requested) ||
        (auto && (info.policyRevision !== auto.revision || requiresApproval(info, requested, resolved))))
      throw Error('工具范围或审批设置已变化，请重新提问。')
  }
  planTools(delegated = false) {
    return availableTools(this.bundles.get('plan')?.info, delegated)
  }
  assistantContext(id: string, hash?: string, delegated = false) {
    if (id === 'bot') return { prompt: '', tools: [] }
    const { info } = this.app(id)
    if (info.hash !== hash || !assistantEnabled(info) || (delegated && !canInvite(info)))
      throw Error('应用或智能体接入设置已变化，请重新打开助手。')
    const prompt = info.policy?.prompt ?? defaultPrompt(info)
    const tools = toolsForApp(info, delegated).map(tool => typeof tool === 'string' ? tool : modelAppTool(info, tool))
    return { prompt, tools }
  }
  assistantTools(id: string, hash?: string) {
    return this.assistantContext(id, hash).tools
  }
  confirmAppTool(id: string, hash: string, call: { tool: string; args: unknown }, delegated = false, boundTitle?: string) {
    const action = validateAppCall(this.assistantContext(id, hash, delegated).tools, call.tool, call.args)
    if (delegated && id === 'notebook' && action.tool === 'notebook_edit') {
      const { title, operation, documentTitle } = action.args
      if (!boundTitle || title !== boundTitle || documentTitle || (operation !== 'append' && operation !== 'insertAfter'))
        throw Error('协作工具不可用，请打开目标笔记后重新提问。')
    }
    return action
  }
  confirmTask(change: TaskChange, delegated = false) {
    const name = 'tasks' in change ? 'plan_create_tasks' :
      change.operation?.name ?? (change.original ? 'plan_update_task' : 'plan_create_task')
    if (!this.planTools(delegated).includes(name) || this.app('plan').info.hash !== change.hash)
      throw Error('工作规划或授权已变化，请重新生成草稿。')
    // The service handles one command at a time. Merge into the latest rows, not the chat snapshot.
    const rows = applyChange(this.storage('plan', false), change)
    this.storage('plan', true, rows)
    return rows
  }
  confirmSchedule(change: { hash: string; day: string; before: Item[]; draft: Item[] }, delegated = false) {
    if (!this.planTools(delegated).includes('plan_schedule_today') || this.app('plan').info.hash !== change.hash)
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
    if ((options?.removeFiles || options?.removeData) && (value !== false || !bundle.info.enabled))
      throw Error('应用状态已变化，请重新确认卸载')
    return this.updateApp(bundle, value, options)
  }
  private updateApp(bundle: Bundle, value: boolean, options?: UninstallOptions) {
    const { id, hash } = bundle.info
    const targets: { path: string; label: string }[] = []
    if (options?.removeFiles || options?.removeData) {
      const workshop = removalTarget(dirname(this.appsDir), 'workshop')
      const backups = workshop && removalTarget(workshop, 'backup')
      const path = backups && removalTarget(backups, id)
      if (path) targets.push({ path, label: '工坊备份' })
    }
    if (options?.removeFiles === true) {
      const path = removalTarget(this.appsDir, id)
      if (path) targets.push({ path, label: '应用文件' })
    }
    if (options?.removeData === true) {
      const path = removalTarget(this.data, this.dataBucket(bundle.info))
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
    const result = this.accessState(this.dataBucket(info), write, write ? value : initial, storageLimit(info), usesImages(info), info.permissions.includes('video.import'))
    if (seed) this.seedPlan = false
    return result
  }
  initializeChecklist(id: string, rows: unknown[]) {
    if (!/^my-[a-f0-9]{8}$/.test(id)) throw Error('清单标识无效')
    this.accessState('local-' + id, false, rows)
  }
  // Read-only previews must not initialize an unopened app or reclaim images still available to undo.
  widgetData(id: string) {
    const { info } = this.app(id)
    if (!info.permissions.includes('storage.read')) throw Error('该应用没有所需的存储权限')
    const bucket = this.dataBucket(info)
    if (!existsSync(join(this.data, bucket, 'data.db'))) return []
    const db = this.database(bucket, true)
    try {
      const row = db.prepare('SELECT content FROM state WHERE id=1').get()
      return row ? JSON.parse(String(row.content)) : []
    } finally {
      db.close()
    }
  }
  notebookBoards(ids: string[] | null): BoardReference[] {
    const notebook = this.app('notebook').info
    if (!notebook.builtin || !notebook.permissions.includes('storage.read') || !this.app('whiteboard').info.builtin)
      throw Error('无权读取白板')
    if (ids !== null && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && mediaKey.test(id))))
      throw Error('白板标识无效')
    const data = this.widgetData('whiteboard')
    if (Array.isArray(data) && !data.length) return []
    if (data?.version !== 1 || !Array.isArray(data.boards)) throw Error('无法识别白板数据')
    const boards = (data as Boards).boards
    if (ids === null) return boards.sort((a, b) => b.updated - a.updated)
      .map(b => ({ id: b.id, name: b.name, count: (b.scene?.elements ?? b.elements).length }))
    const selected = new Set(ids)
    return boards.filter(b => selected.has(b.id)).map(b => {
      const elements = previewElements(b)
      return { id: b.id, name: b.name, count: elements.length, elements }
    })
  }
  stageData() {
    checked(dirname(this.data), true)
    checked(this.data, true)
    return mkdtempSync(join(this.data, '.import-'))
  }
  private dataBucket(info: AppInfo) {
    const local = 'local-' + info.id
    if (!info.builtin) return local
    // Reuse the old database in place, including any videos. A native database always takes precedence.
    if (formerLocalApps.includes(info.id) && !existsSync(join(this.data, info.id, 'data.db')) &&
        existsSync(join(this.data, local, 'data.db'))) return local
    return info.id
  }
  dataFile(id: string, create: boolean) {
    const bucket = this.dataBucket(this.app(id).info)
    if (!create && !existsSync(join(this.data, bucket, 'data.db'))) return
    return this.databasePath(bucket)
  }
  private databasePath(bucket: string) {
    checked(dirname(this.data), true)
    checked(this.data, true)
    const folder = directory(this.data, bucket)
    const path = join(folder, 'data.db')
    if (existsSync(path)) checked(path)
    return path
  }
  private database(bucket: string, readOnly = false) {
    return new DatabaseSync(this.databasePath(bucket), { readOnly })
  }
  private videoDatabase(id: string, hash: string) {
    const { info } = this.app(id)
    if (info.hash !== hash || !info.permissions.includes('video.import')) throw Error('没有视频权限')
    return this.database(this.dataBucket(info))
  }
  importVideo(id: string, hash: string, path: string) {
    return importVideo(this.videoDatabase(id, hash), path, () => this.app(id).info.hash === hash)
  }
  videoChunk(id: string, hash: string, key: string, part: number) {
    if (!mediaKey.test(key) || !Number.isSafeInteger(part) || part < 0) return
    const db = this.videoDatabase(id, hash)
    try {
      return db.prepare('SELECT mime, size, bytes FROM videos WHERE id=? AND part=?').get(key, part)
    } finally {
      db.close()
    }
  }
  addImage(id: string, bytes: Uint8Array) {
    const { info } = this.app(id)
    if (!usesImages(info) || !info.permissions.includes('storage.write')) throw Error('不允许保存图片')
    checkImage(bytes, id)
    const db = this.database(this.dataBucket(info))
    try {
      if (id === 'notebook') {
        // Narrow by indexed size, then compare the actual bytes, including after a backup restore.
        db.exec('CREATE INDEX IF NOT EXISTS notebook_image_size ON images(length(bytes))')
        const existing = db.prepare('SELECT id FROM images WHERE length(bytes) = ? AND bytes = ? LIMIT 1')
          .get(bytes.byteLength, bytes)
        if (existing) return noteImagePrefix + existing.id
      }
      const key = crypto.randomUUID()
      db.prepare('INSERT INTO images VALUES (?, ?)').run(key, bytes)
      return (id === 'notebook' ? noteImagePrefix : mediaPrefix) + key
    } finally {
      db.close()
    }
  }
  getImage(id: string, key: string) {
    const { info } = this.app(id)
    if (!usesImages(info) || !info.permissions.includes('storage.read') || !mediaKey.test(key))
      throw Error('不允许读取图片')
    const db = this.database(this.dataBucket(info))
    try {
      return db.prepare('SELECT bytes FROM images WHERE id = ?').get(key)?.bytes
    } finally {
      db.close()
    }
  }
  // Reads initialize a missing row but never overwrite a saved one.
  private accessState(bucket: string, write: boolean, data: unknown, limit = 2000000, images = false, videos = false) {
    const db = this.database(bucket)
    try {
      if (videos) db.exec('PRAGMA auto_vacuum=FULL; ' + videoTable)
      db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
      if (images) db.exec('CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, bytes BLOB NOT NULL)')
      if (!write) {
        const item = db.prepare('SELECT content FROM state WHERE id=1').get()
        if (videos) cleanVideos(db, String(item?.content))
        if (images) {
          // Retain assets for undo while editing, reclaim orphans on the next open.
          const used = mediaIds(String(item?.content), bucket)
          const remove = db.prepare('DELETE FROM images WHERE id = ?')
          for (const row of db.prepare('SELECT id FROM images').all())
            if (!used.has(String(row.id))) remove.run(row.id)
        }
        if (item) return JSON.parse(String(item.content))
      }
      const content = JSON.stringify(data)
      if (!content || content.length > limit) throw Error('应用数据为空或超过容量限制')
      if (bucket === 'notebook') db.exec('PRAGMA secure_delete=ON')
      // Moving notes into the private folder must retire their public bytes in
      // the same transaction. A template or another public note may still use them.
      const book = bucket === 'notebook' && images && Array.isArray(data) ? data[0] : undefined
      const previous = book?.encrypted?.iv && Array.isArray(book.notes)
        ? db.prepare("SELECT content FROM state WHERE id=1 AND json_array_length(content, '$[0].notes') > ?").get(book.notes.length)
        : undefined
      if (videos || previous) db.exec('BEGIN')
      db.prepare('INSERT OR REPLACE INTO state VALUES (1, ?)').run(content)
      if (previous) {
        const used = mediaIds(content, bucket)
        const remove = db.prepare('DELETE FROM images WHERE id = ?')
        for (const key of mediaIds(String(previous.content), bucket)) if (!used.has(key)) remove.run(key)
      }
      if (videos) cleanVideos(db, content)
      if (videos || previous) db.exec('COMMIT')
      // Reclaim the reader's first batch of free pages and shrink on subsequent clears.
      if (bucket === 'reader' && db.prepare('PRAGMA freelist_count').get()?.freelist_count)
        db.exec('PRAGMA auto_vacuum = FULL; VACUUM')
      return data
    } finally {
      db.close()
    }
  }
}
