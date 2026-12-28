import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { Binding } from './sync'
import type { SyncOptions, SyncStatus } from '../packages/shared/sync'

type Request = (method: string, ...args: any[]) => Promise<any>

export class SyncHost {
  private file: string
  private binding?: Binding
  private request: Request
  private locked = false
  private unavailable = false

  constructor(device: string, root: string, request: Request) {
    this.file = join(device, 'github-' + createHash('sha256').update(root).digest('hex') + '.bin')
    this.request = request
  }
  async init() {
    if (!existsSync(this.file)) return
    try {
      const binding = JSON.parse(safeStorage.decryptString(readFileSync(this.file)))
      await this.request('syncSetup', binding, true)
      this.binding = binding
    } catch {
      this.unavailable = true
    }
  }
  private persist(binding: Binding) {
    if (!safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
      if (existsSync(this.file)) throw Error('系统安全存储不可用，无法更改已有连接')
      return false
    }
    writeFileSync(this.file + '.tmp', safeStorage.encryptString(JSON.stringify(binding)), { mode: 0o600 })
    renameSync(this.file + '.tmp', this.file)
    return true
  }
  async command(action: string, data: any, close: (ids: string[]) => void) {
    const status: SyncStatus = await this.request('syncStatus')
    if (action === 'status') {
      if (this.unavailable) status.error = '无法解锁本机同步配置，请检查系统钥匙串或重新连接'
      return status
    }
    if (this.locked || status.busy) throw Error('请等待当前同步操作完成')
    this.locked = true
    try {
      if (action === 'preview') return await this.request('syncPreview', data)
      if (action === 'connect' && !this.binding) {
        const auth = await this.request('syncConnect', data)
        const pull = !data.create && data.pull === true
        const binding = { auth, options: data.options as SyncOptions, paused: pull }
        const saved = this.persist(binding)
        await this.request('syncSetup', binding, saved)
        this.binding = binding
        this.unavailable = false
        if (pull && binding.options.apps) close(['x-feed'])
        await this.request(pull ? 'syncPull' : 'syncRun')
        return { recovery: data.create ? 'AWH1-' + auth.key : '' }
      }
      if (action === 'disconnect') {
        await this.request('syncSetup')
        if (existsSync(this.file)) unlinkSync(this.file)
        this.binding = undefined
        this.unavailable = false
        return
      }
      if (!this.binding) throw Error('请先连接 GitHub')
      if (action === 'pull') {
        if (!status.paused) {
          const next = { ...this.binding, paused: true }
          const saved = this.persist(next)
          await this.request('syncConfigure', next.options, true, saved)
          this.binding = next
        }
        // X subscriptions can stay active even after the user closes the tab.
        if (status.options.apps) close(['x-feed'])
        return await this.request('syncPull')
      }
      if (action === 'configure') {
        const next = { ...this.binding, options: data.options, paused: !!data.paused }
        const saved = this.persist(next)
        await this.request('syncConfigure', next.options, next.paused, saved)
        this.binding = next
        return
      }
      if (action === 'restore') {
        close(await this.request('syncRestoreApps', data))
        return await this.request('syncRestore', data)
      }
      if (action === 'package') return await this.request('syncPackage', data)
      if (action === 'apply') close(status.pending)
      if (['run', 'apply', 'download'].includes(action))
        return await this.request('syncRun', data || {}, action === 'download')
      throw Error('无效同步操作')
    } finally { this.locked = false }
  }
}
