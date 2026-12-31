import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apiModels, endpoint, providerName, type Connection } from '../packages/shared/agent'
import { featureConnection, featureKeys, features, updateFeature, type Feature, type FeatureChoice, type FeatureModels } from '../packages/shared/featureModels'

type Stored = Connection & { encrypted?: string }
export class Connections {
  private file: string
  private rows: Stored[]
  private featureFile: string
  private choices: FeatureModels
  constructor(device: string) {
    this.file = join(device, 'model-connections.json')
    this.rows = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : []
    this.featureFile = join(device, 'feature-models.json')
    this.choices = existsSync(this.featureFile) ? JSON.parse(readFileSync(this.featureFile, 'utf8')) : {}
  }
  get featureModels() {
    return this.choices
  }
  notebookModelLabels() {
    const rows = this.list()
    const labels: Partial<Record<Feature, string>> = {}
    for (const key of featureKeys) {
      if (features[key].app !== 'notebook') continue
      const c = featureConnection(rows, this.choices, key)
      labels[key] = c ? c.name + ' · ' + (c.model || '自动选择') : this.choices[key] ? '模型已失效' : '未配置模型'
    }
    return labels
  }
  private rememberedChoices(choices: FeatureModels) {
    const disk = { ...choices }
    for (const key of featureKeys) {
      if (this.rows.some(row => !row.remember && row.id === disk[key]?.connection)) delete disk[key]
    }
    return disk
  }
  saveFeatureModel(feature: Feature, choice: FeatureChoice | null) {
    const next = updateFeature(this.list(), this.choices, feature, choice)
    writeFileSync(this.featureFile + '.tmp', JSON.stringify(this.rememberedChoices(next)), { mode: 0o600 })
    renameSync(this.featureFile + '.tmp', this.featureFile)
    this.choices = next
    return next
  }
  forFeature(feature: Feature) {
    const selected = featureConnection(this.list(), this.choices, feature)
    if (!selected) {
      if (!this.choices[feature]) throw Error('请先在设置中添加智能体模型连接。')
      throw Error('「' + features[feature].label + '」的连接或模型已失效，请在「设置 → 模型连接 → 功能默认模型」中重新选择。')
    }
    return { ...this.resolve(selected.id), model: selected.model }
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
    this.choices = this.rememberedChoices(this.choices)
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
