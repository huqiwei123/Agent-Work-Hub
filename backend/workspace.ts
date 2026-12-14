import { DatabaseSync } from 'node:sqlite'
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { Ajv } from 'ajv'
import { initialItems, type AppInfo, type Manifest } from '../packages/shared/model.ts'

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
    permissions: {
      type: 'array',
      uniqueItems: true,
      items: { enum: ['storage.read', 'storage.write'] },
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
  if (checked(path).size > 4194304) throw Error('文件过大')
  return readFileSync(path)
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
type Bundle = { info: AppInfo; js: Buffer; css: Buffer }
export class Workspace {
  config: string
  appsDir: string
  data: string
  trusted: string
  root: string
  builtin: string
  bundles = new Map<string, Bundle>()
  constructor(root: string, builtin: string, device: string) {
    this.root = root
    this.builtin = builtin
    const dir = directory(root, '.awh')
    this.config = directory(dir, 'config')
    this.appsDir = directory(dir, 'apps')
    this.data = directory(dir, 'data')
    this.trusted = join(device, 'access-' + createHash('sha256').update(root).digest('hex') + '.json')
  }
  get stateFile() {
    return join(this.config, 'enabled-apps.json')
  }
  settings(data?: unknown) {
    const file = join(this.config, 'settings.json')
    if (data !== undefined) save(file, data)
    return json(file, {})
  }
  scan() {
    const issues: string[] = []
    const enabled = json(this.stateFile, null)
    const trust = json(this.trusted, {})
    const next = new Map<string, Bundle>()
    for (const [base, builtin] of [
      [this.builtin, true],
      [this.appsDir, false],
    ] as const) {
      checked(base, true)
      for (const dir of readdirSync(base, { withFileTypes: true })) {
        if (!dir.isDirectory() || dir.name.startsWith('.')) continue
        try {
          const location = join(base, dir.name)
          checked(location, true)
          const manifest: unknown = json(join(location, 'manifest.json'), null)
          if (!validate(manifest) || manifest.id !== dir.name || !manifest.name.trim())
            throw Error('请检查清单、目录名与 API 版本')
          const { id } = manifest
          if (
            next.has(id) ||
            ['home', 'market', 'settings', 'bot', 'folder', 'constructor', 'prototype'].includes(id)
          )
            throw Error('应用 ID 冲突')
          const js = bytes(join(location, 'main.js'))
          if (!js.length) throw Error('缺少脚本内容')
          const styles = join(location, 'styles.css')
          const css = existsSync(styles) ? bytes(styles) : Buffer.alloc(0)
          const hash = createHash('sha256')
            .update(JSON.stringify([builtin, manifest, js.length]))
            .update(js)
            .update(css)
            .digest('hex')
          const active = builtin
            ? enabled === null
              ? ['plan', 'note', 'day', 'time', 'wallet'].includes(id)
              : enabled.includes(id)
            : Array.isArray(enabled) && enabled.includes(id) && trust[id] === hash
          next.set(id, { info: { ...manifest, builtin, enabled: active, hash }, js, css })
        } catch (e) {
          issues.push(dir.name + ' · ' + (e as Error).message)
        }
      }
    }
    this.bundles = next
    const apps = Array.from(next.values(), (b) => b.info)
    if (enabled === null)
      save(
        this.stateFile,
        apps.filter((a) => a.enabled).map((a) => a.id)
      )
    return { apps, issues, root: this.root }
  }
  app(id: string) {
    const b = this.bundles.get(id)
    if (!b?.info.enabled) throw Error('应用已停用，请重新加载')
    return b
  }
  enable(id: string, hash: string, value: boolean) {
    this.scan()
    const bundle = this.bundles.get(id)
    if (!bundle || bundle.info.hash !== hash) throw Error('应用已变化，请刷新后重新确认')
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
    return this.scan()
  }
  storage(id: string, write: boolean, value?: unknown) {
    const { info } = this.app(id)
    if (!info.permissions.includes(write ? 'storage.write' : 'storage.read'))
      throw Error('该应用没有所需的存储权限')
    const bucket = info.builtin ? id : 'local-' + id
    checked(this.data, true)
    const folder = directory(this.data, bucket)
    const path = join(folder, 'data.db')
    if (existsSync(path)) checked(path)
    const db = new DatabaseSync(path)
    try {
      db.exec('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
      const item = db.prepare('SELECT content FROM state WHERE id=1').get()
      if (!write && item) return JSON.parse(String(item.content))
      const data = write ? value : info.builtin ? initialItems(id) : null
      const content = JSON.stringify(data)
      if (!content || content.length > 2000000) throw Error('应用数据为空或超过容量限制')
      db.prepare('INSERT OR REPLACE INTO state VALUES (1, ?)').run(content)
      return data
    } finally {
      db.close()
    }
  }
}
