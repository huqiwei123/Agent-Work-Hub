import { hostname } from 'node:os'
import { readFileSync } from 'node:fs'
import { syncDefaults, type SyncChoice, type SyncOptions, type SyncStatus } from '../packages/shared/sync.ts'
import { Github, RetrySync, digest, type Credentials, type Index, type Records, type Remote } from './githubSync.ts'
import { appId, SyncData } from './syncData.ts'
import { SyncCache } from './syncCache.ts'
import { mergeRecord, onDevice } from './syncMerge.ts'

export type Binding = { auth: Credentials; options: SyncOptions; paused: boolean }
const names: Record<string, string> = { model: '模型偏好', chat: '对话', file: '文件中心', layout: '组件布局', pref: '本机偏好', setting: '设置' }
const different = (a: Records, b: Records) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k])
const same = (a: Index, b: Index, k: string) => a[k]?.hash === b[k]?.hash

export class WorkspaceSync {
  data: SyncData
  device: string
  notify: (type: string, payload: any) => void
  state: SyncStatus = {
    repo: '', device: hostname(), saved: false, busy: false, paused: false,
    last: 0, error: '', dirty: false, pending: [], delayed: 0, conflicts: [],
    options: syncDefaults, log: [], history: [], local: [], uploads: 0, downloads: 0, packages: [],
  }
  private auth?: Credentials
  private cache!: SyncCache
  private git!: Github
  private remote?: Remote
  private version = 0
  private scanned = -1
  private timer?: NodeJS.Timeout
  private since = 0
  private failures = 0
  private guard?: (ids: string[]) => void

  constructor(data: SyncData, device: string, notify: WorkspaceSync['notify']) {
    this.data = data
    this.device = device
    this.notify = notify
  }

  status() {
    this.state.local = [...this.data.ws.bundles.values()].filter(b => b.info.enabled && !b.info.builtin)
      .map(({ info }) => ({ id: info.id, name: info.name }))
    return this.state
  }
  preview(options: SyncOptions) {
    if (this.state.busy) throw Error('请等待同步完成')
    const data = this.data.snapshot(options)
    const totals: Record<string, { count: number; size: number }> = {}
    for (const [key, value] of Object.entries(data)) {
      const group = names[key.split(':')[0]] || (key.startsWith('package:') ? '应用包' : '应用与图片')
      const row = totals[group] ??= { count: 0, size: 0 }
      row.count++
      row.size += Buffer.byteLength(value)
    }
    return { totals, skipped: this.data.skipped, oversized: this.data.oversized }
  }
  private update(message?: string) {
    if (message) {
      this.state.log.unshift(new Date().toLocaleString('zh-CN') + '　' + message)
      this.state.log.length = Math.min(this.state.log.length, 30)
    }
    this.notify('sync-state', this.status())
  }
  setup(binding?: Binding, saved = false) {
    if (this.state.busy) throw Error('请等待同步完成')
    clearTimeout(this.timer)
    this.remote = undefined
    this.since = this.failures = 0
    if (this.auth) {
      this.cache?.key.fill(0)
      if (this.git) this.git.token = ''
    }
    this.auth = undefined
    this.state = { ...this.state, repo: '', last: 0, paused: false, saved, dirty: false, history: [], log: [],
      error: '', conflicts: [], pending: [], delayed: 0, packages: [], uploads: 0, downloads: 0, options: syncDefaults }
    if (binding) {
      const { auth, options, paused } = binding
      this.git = new Github(auth.repo, auth.token)
      this.cache = new SyncCache(this.device, this.data.ws.root, auth)
      const { rollback, history, last } = this.cache.ledger
      Object.assign(this.state, { repo: auth.repo, options, paused, last, history: history.map(h => h.time) })
      if (rollback) {
        this.data.apply(this.cache.restore(rollback.point), rollback.keys, rollback.point.scope)
        this.cache.save({ ...this.cache.ledger, rollback: undefined })
      }
      this.auth = auth
      this.schedule(3000)
    }
    this.update()
  }
  configure(options: SyncOptions, paused: boolean, saved: boolean) {
    if (this.state.busy) throw Error('请等待同步完成')
    this.scanned = -1
    this.state.options = options
    this.state.paused = paused
    this.state.saved = saved
    clearTimeout(this.timer)
    this.schedule(1000)
    this.update()
  }
  private schedule(delay: number) {
    if (!this.auth || !this.state.options.automatic || this.state.paused || this.state.busy) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.run({}, false, true), delay).unref()
  }
  dirty() {
    this.version++
    if (!this.auth) return
    if (!this.state.dirty) {
      this.state.dirty = true
      this.update()
    }
    this.since ||= Date.now()
    if (!this.failures) this.schedule(Math.min(5000, Math.max(0, this.since + 30000 - Date.now())))
  }
  wake() {
    if (!this.failures && Date.now() - this.state.last > 15000) this.schedule(800)
  }
  views(ids: string[]) { this.guard?.(ids) }
  private async opened() {
    return new Promise<string[]>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('无法确认应用状态，未替换本地数据')), 5000)
      this.guard = ids => { clearTimeout(timeout); this.guard = undefined; resolve(ids) }
      this.notify('sync-check', null)
    })
  }
  private apply(before: Records, after: Records, changes: string[], base: Index, head?: string) {
    const cache = this.cache, scope = this.state.options
    const previous = cache.ledger
    let history = previous.history
    if (changes.length || Object.keys({ ...base, ...previous.base }).some(k => !same(base, previous.base, k))) {
      const point = cache.point(before, scope)
      history = [point, ...history].slice(0, 7)
      if (changes.length) cache.save({ ...previous, rollback: { point, keys: changes } })
    }
    try {
      this.data.apply(after, changes, scope)
      const last = head && !this.state.error && !this.state.conflicts.length && !this.state.pending.length ? Date.now() : previous.last
      cache.save({ base, history, head: head || previous.head, last })
      this.state.history = history.map(h => h.time)
      this.state.last = last
    } catch (error) {
      if (changes.length) {
        this.data.apply(before, changes, scope)
        cache.save(previous)
      }
      throw error
    }
    if (changes.length) {
      this.notify('sync-applied', { keys: changes, prefs: this.data.prefs })
      this.version++
    }
  }
  restoreApps(time: number) {
    const point = this.cache.ledger.history.find(p => p.time === time)
    if (!point || JSON.stringify(point.scope) !== JSON.stringify(this.state.options))
      throw Error('恢复点已失效或同步范围发生了变化')
    const before = this.data.snapshot(point.scope)
    return [...new Set(different(before, this.cache.restore(point)).map(appId).filter(Boolean))]
  }
  // Restore a complete snapshot. Never enter the merge, LFS upload or publish paths.
  async pull() {
    const { auth, state, data, cache, git } = this
    if (!auth || state.busy) throw Error('当前不能从远端恢复')
    if (state.options.automatic && !state.paused) throw Error('请先暂停自动同步')
    clearTimeout(this.timer)
    state.busy = true
    state.error = ''
    this.update()
    try {
      const scope = state.options
      const version = this.version
      const before = data.snapshot(scope)
      const remote = await git.read(auth, cache.ledger.head)
      const base = { ...cache.ledger.base }
      const after = { ...before }
      const keys = new Set([...Object.keys(before), ...Object.keys(base), ...Object.keys(remote.index)])
      let restored = 0
      for (const key of keys) {
        if (key.startsWith('package:') || !data.includes(key, scope)) continue
        const block = remote.index[key]
        if (block) {
          after[key] = await cache.fetch(key, block, () => git.download(block))
          base[key] = block
          restored++
        } else {
          delete after[key]
          delete base[key]
        }
      }
      if (!restored) throw Error('远端没有可恢复的所选数据，本机未更改')
      const changes = different(before, after)
      const latest = await git.read(auth, remote.head, remote)
      if (latest.head !== remote.head) throw Error('远端已更新，请重新恢复')
      const opened = changes.some(appId) ? await this.opened() : []
      const active = opened.filter(id => changes.some(key => appId(key) === id))
      if (active.length) throw Error('请保存并关闭相关应用后再恢复（' +
        active.map(id => data.ws.bundles.get(id)?.info.name ?? id).join('、') + '）')
      if (version !== this.version) throw Error('本机已有新修改，请重新恢复')
      const previous = { pending: state.pending, conflicts: state.conflicts, delayed: state.delayed }
      state.pending = []
      state.conflicts = []
      state.delayed = 0
      try { this.apply(before, after, changes, base, remote.head) }
      catch (error) {
        Object.assign(state, previous)
        throw error
      }
      this.remote = remote
      this.scanned = this.version
      this.failures = this.since = 0
      state.dirty = false
      this.update('已从远端恢复 ' + changes.length + ' 项，未上传本机数据')
    } catch (error) {
      state.error = error instanceof Error && !(error instanceof SyntaxError) && !('code' in error)
        ? error.message : '从远端恢复失败，请检查网络和本机存储'
      this.update(state.error)
      throw Error(state.error)
    } finally {
      state.busy = false
      this.update()
    }
  }
  async restore(time: number) {
    if (!this.auth || this.state.busy) throw Error('当前不能恢复')
    const point = this.cache.ledger.history.find(p => p.time === time)
    if (!point) throw Error('恢复点已失效')
    const scope = this.state.options
    if (JSON.stringify(point.scope) !== JSON.stringify(scope)) throw Error('请先恢复该版本对应的同步范围')
    this.state.busy = true
    try {
      const opened = await this.opened()
      const before = this.data.snapshot(scope)
      const after = this.cache.restore(point)
      const keys = different(before, after).filter(k => !k.startsWith('package:') && this.data.includes(k, scope))
      if (keys.some(k => opened.includes(appId(k)))) throw Error('请先关闭要恢复的应用')
      this.apply(before, after, keys, this.cache.ledger.base)
      this.update('已恢复本地版本，将作为新变更同步')
    } finally {
      this.state.busy = false
      this.dirty()
      this.update()
    }
  }
  importPackage(id: string) {
    const key = this.state.packages.find(p => p.id === id)?.id
    const block = key && this.remote?.index[key]
    if (!key || !block || !this.state.options.packages) throw Error('请重新同步后选择应用包')
    const catalog = this.data.importPackage(key.split(':')[1], this.cache.read(key, block))
    this.state.packages = this.state.packages.filter(p => p.id !== key)
    this.update()
    return catalog
  }

  private async exchange(auth: Credentials, choices: Record<string, SyncChoice>, download: boolean, automatic: boolean) {
    const { git, cache, state, data } = this
    const scope = state.options, ledger = cache.ledger
    const remote = await git.read(auth, ledger.head, this.remote)
    if (automatic && this.remote?.head === remote.head && ledger.head === remote.head &&
        !state.dirty && !state.pending.length && !state.delayed &&
        !this.failures && !download && !Object.keys(choices).length && !state.error && this.scanned === this.version) {
      if (!state.conflicts.length) state.last = Date.now()
      return
    }
    this.remote = remote
    const origin = remote.index, base = { ...ledger.base }, next = { ...origin }
    const version = this.version
    const local = data.snapshot(scope)
    const result = { ...local }
    if (data.oversized) state.error = data.oversized + ' 个文件超过 256 MiB，已保留在本机'
    state.pending = []
    state.packages = []
    state.conflicts = []
    state.delayed = 0
    state.uploads = state.downloads = 0
    const keys = [...new Set([...Object.keys(origin), ...Object.keys(local), ...Object.keys(base)])]
      .filter(k => data.includes(k, scope))
    const deleted = keys.filter(k => base[k] && !origin[k]).length
    const removed = keys.filter(k => base[k] && local[k] === undefined && !k.startsWith('package:')).length
    const merged: string[] = []
    const failed = new Set<string>()
    for (const key of keys) {
      const block = origin[key]
      const [kind, id] = key.split(':')
      if (kind === 'package' && local[key] === undefined) {
        if (block && !data.ws.bundles.has(id)) {
          const raw = await cache.fetch(key, block, () => git.download(block))
          state.packages.push({ id: key, name: JSON.parse(raw).manifest.name })
        }
        continue
      }
      if (scope.lazy && !download && kind === 'file' && block?.lfs && !base[key] && !local[key]) {
        state.delayed++
        continue
      }
      const value = local[key]
      const hash = value === undefined ? undefined : digest(value)
      if (hash === block?.hash) {
        if (block) {
          if (base[key]?.oid !== block.oid) await cache.fetch(key, block, () => git.download(block))
          base[key] = block
        } else delete base[key]
        continue
      }
      const old = base[key] && cache.read(key, base[key])
      let incoming: string | undefined
      try {
        if (block) incoming = await cache.fetch(key, block, () => git.download(block))
      } catch (error) {
        if (kind !== 'file' || !block?.lfs) throw error
        state.error = '大附件下载或校验失败，将单独重试'
        continue
      }
      const guard = (!!old && ((!block && (deleted >= 10 || deleted === Object.keys(ledger.base).length)) ||
        (value === undefined && (removed >= 10 || removed === Object.keys(ledger.base).length)))) ||
        (kind === 'app' && id === 'vault' && !!old && (!incoming || !value))
      const label = data.ws.bundles.get(appId(key))?.info.name ?? (names[kind] || '应用') + (kind === 'setting' ? ' · ' + id : '')
      const count = state.conflicts.length
      const selected = mergeRecord(key, label, old, value, incoming, state.conflicts, choices, guard)
      if (state.conflicts.length !== count) {
        failed.add(appId(key))
        continue
      }
      if (selected === undefined) delete result[key]
      else result[key] = onDevice(key, selected, value)!
      if (selected !== incoming) {
        if (selected === undefined) delete next[key]
        else {
          const upload = cache.put(key, selected, base[key])
          if (upload.lfs) {
            try { await git.uploadLarge(upload, readFileSync(cache.path(upload))) }
            catch (error) {
              if (kind !== 'file') throw error
              state.error = '大附件上传失败，请检查 Git LFS 权限和额度'
              continue
            }
          }
          next[key] = upload
        }
        state.uploads++
      }
      merged.push(key)
      if (result[key] !== value) state.downloads++
    }
    if (version !== this.version) throw new RetrySync('本机已有新修改，正在重新比较')
    const changes = different(local, result)
    const opened = changes.some(appId) ? await this.opened() : []
    const blocked = new Set(changes.map(appId).filter(id => opened.includes(id)))
    state.pending = [...blocked]
    for (const key of merged) {
      const owner = appId(key)
      if (owner && (failed.has(owner) || blocked.has(owner))) {
        if (origin[key]) next[key] = origin[key]
        else delete next[key]
        continue
      }
      if (next[key]) base[key] = next[key]
      else delete base[key]
    }
    for (const id of failed) if (id) blocked.add(id)
    const accepted = changes.filter(k => !blocked.has(appId(k)))
    this.update()
    if (version !== this.version) throw new RetrySync('本机已有新修改，正在重新比较')
    const push = keys.some(k => !same(next, origin, k))
    const head = push ? await git.publish(auth, remote.head, next, b => readFileSync(cache.path(b))) : remote.head
    if (push) this.remote = undefined
    // A writer or view may have appeared while GitHub was accepting the commit.
    if (push && accepted.some(appId)) {
      const active = await this.opened()
      if (accepted.some(k => active.includes(appId(k)))) throw new RetrySync('应用已打开，正在重新比较')
    }
    if (version !== this.version) throw new RetrySync('本机已有新修改，正在重新比较')
    this.apply(local, result, accepted, base, head)
    cache.clean(next)
    state.dirty = !!state.error
    this.scanned = this.version
    if (push || accepted.length || state.conflicts.length || state.pending.length || !state.log.length)
      this.update('已上传 ' + keys.filter(k => !same(next, origin, k)).length + ' 项，已应用 ' + accepted.length +
        ' 项，待处理 ' + (state.conflicts.length + state.pending.length) + ' 项')
    state.uploads = state.downloads = 0
    if (state.error) throw Error(state.error)
  }
  async run(choices: Record<string, SyncChoice> = {}, download = false, automatic = false) {
    if (!this.auth || this.state.busy) return this.status()
    clearTimeout(this.timer)
    this.since = 0
    this.state.busy = true
    this.state.error = ''
    this.update()
    try {
      try { await this.exchange(this.auth, choices, download, automatic) }
      catch (error) {
        if (!(error instanceof RetrySync)) throw error
        await this.exchange(this.auth, choices, download, false)
      }
      this.failures = 0
    } catch (error) {
      this.failures++
      this.state.error = error instanceof Error && !(error instanceof SyntaxError) && !('code' in error)
        ? error.message : '同步数据或本地文件异常，请检查可用空间与文件权限'
      this.update(this.state.error)
    } finally {
      this.state.busy = false
      this.update()
      this.schedule(this.failures ? Math.min(600000, 15000 * 2 ** this.failures) : 60000)
    }
    return this.status()
  }
}
