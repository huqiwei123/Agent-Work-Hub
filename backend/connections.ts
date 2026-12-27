import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apiModels, endpoint, providerName, type Connection } from '../packages/shared/agent'

type Stored = Connection & { encrypted?: string }
export class Connections {
  private file: string
  private rows: Stored[]
  constructor(device: string) {
    this.file = join(device, 'model-connections.json')
    this.rows = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : []
  }
  list() {
    return this.rows.map(({ encrypted, ...row }, i) => ({
      ...row,
      primary: row.primary || (!i && !this.rows.some((r) => r.primary)),
      key: '',
      hasKey: !!(row.key || encrypted),
    }))
  }
  reset() {
    this.rows = this.rows.filter((r) => r.remember).map((r) => ({ ...r, key: '' }))
  }
  resolve(input: string | Connection) {
    const old = this.rows.find((r) => r.id === (typeof input === 'string' ? input : input.id))
    if (typeof input === 'string' && !old) throw Error('此连接已失效，请新建对话并选择连接。')
    const c: Stored = { ...(typeof input === 'string' ? old! : input) }
    if (!Object.hasOwn(providerName, c.kind)) throw Error('请选择连接类型')
    c.model = c.model.trim()
    c.name = c.name.trim() || (c.kind === 'api' ? c.model : providerName[c.kind])
    if (c.kind === 'api') {
      c.url = c.url.trim()
      const target = endpoint(c)
      if (!c.model) throw Error('请输入模型名称')
      c.additionalModels = apiModels(c).slice(1).join(', ')
      c.path = ''
      if (
        !c.key &&
        (typeof input === 'string' || c.hasKey) &&
        old?.kind === 'api' &&
        target === endpoint(old)
      ) {
        c.key =
          old.key || (old.encrypted ? safeStorage.decryptString(Buffer.from(old.encrypted, 'base64')) : '')
      }
    } else {
      if (!c.path) throw Error('请先检测或选择程序')
      c.key = c.url = c.additionalModels = ''
      c.rememberKey = false
    }
    delete c.encrypted
    return c
  }
  save(input: Connection, restorePreset = false) {
    const c = this.resolve(input)
    const old = this.rows.find((r) => r.id === c.id)
    const changed =
      !old ||
      old.kind !== c.kind ||
      old.path !== c.path ||
      (c.kind === 'api' && endpoint(old) !== endpoint(c))
    if (changed && !(restorePreset && !old)) c.id = crypto.randomUUID()
    if (c.key && c.rememberKey) {
      if (
        !c.remember ||
        !safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
      )
        throw Error('系统安全存储不可用，请取消记住密钥。')
      c.encrypted = safeStorage.encryptString(c.key).toString('base64')
      c.key = ''
    }
    c.hasKey = !!(c.encrypted || c.key)
    const rest = this.rows.filter((r) => r !== old)
    c.primary ||= !rest.some((r) => r.primary)
    if (rest.some((r) => r.name === c.name)) throw Error('连接名称已存在')
    const rows = this.rows.map((r) => (r === old ? c : { ...r, primary: !c.primary && r.primary }))
    if (!old) rows.push(c)
    return { rows: this.write(rows), id: c.id }
  }
  remove(id: string) {
    return this.write(this.rows.filter((r) => r.id !== id))
  }
  private write(rows: Stored[]) {
    const disk = rows.filter((r) => r.remember).map((r) => ({ ...r, key: '', hasKey: !!r.encrypted }))
    writeFileSync(this.file + '.tmp', JSON.stringify(disk), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    this.rows = rows
    return this.list()
  }
}
