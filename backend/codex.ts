import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import type { CodexEvent, CodexRequest, Project, Send, Thread } from '../packages/shared/codex.ts'
import { displayItem, history, localPath, models, pages, pathKey, pinSection, project, thread } from './codexHistory.ts'
import { codexBinary, CodexRpc, type Packet } from './codexRpc.ts'

type Task = {
  rpc: CodexRpc
  branch?: { thread: Thread; access: Send['access']; readOnly: boolean }
  id?: string
  turn?: string
  pending: Map<string, number | string>
  error?: string
}
type Options = {
  post: (event: CodexEvent) => void
  allowFull?: (path: string) => Promise<boolean>
  folder: () => Promise<string | undefined>
  binary?: () => Promise<string>
}

export class Codex {
  private options: Options
  private executable?: Promise<string>
  private catalog?: Promise<CodexRpc>
  private supportsProjects = true
  private chosen = new Map<string, Project>()
  private projects = new Map<string, Project>()
  private threads = new Map<string, Thread>()
  private task?: Task
  private branch?: Task
  private connecting = false
  private archived = false
  private closed = false

  constructor(options: Options) { this.options = options }

  close() {
    this.closed = true
    this.task?.rpc.close()
    this.branch?.rpc.close()
    this.branch = undefined
    this.task = undefined
    void this.catalog?.then(rpc => rpc.close(), () => {})
  }

  private async path() {
    this.executable ??= (this.options.binary ?? codexBinary)().catch(e => { this.executable = undefined; throw e })
    const path = await this.executable
    if (this.closed) throw Error('Codex 已关闭。')
    return path
  }

  private async connect() {
    const path = await this.path()
    let rpc: CodexRpc
    const reset = () => { this.catalog = undefined; this.executable = undefined }
    rpc = new CodexRpc(path, event => {
      if (event.id != null) rpc.respond(event.id)
    }, reset)
    try { return await rpc.initialize() } catch (error) { rpc.close(); throw error }
  }

  async run(request: CodexRequest): Promise<unknown> {
    if (this.closed) throw Error('Codex 已关闭。')
    if (request.action === 'closeBranch') {
      const task = this.branch
      if (!task || task.id !== request.data.id) return
      this.branch = undefined
      if (this.task === task) this.task = undefined
      task.rpc.close()
      return
    }
    if (request.action === 'interrupt') {
      const task = this.task
      if (!task?.turn || task.id !== request.data.id) throw Error('任务已结束。')
      await task.rpc.call('turn/interrupt', { threadId: task.id, turnId: task.turn })
      return
    }
    if (request.action === 'approve') {
      const task = this.task
      const key = request.data.id
      const id = task?.pending.get(key)
      if (!task || id == null) throw Error('确认请求已失效。')
      task.pending.delete(key)
      task.rpc.respond(id, { decision: request.data.accept === true ? 'accept' : 'decline' })
      return
    }
    this.catalog ??= this.connect().catch(e => { this.catalog = undefined; throw e })
    const rpc = await this.catalog
    switch (request.action) {
      case 'index': return this.index(rpc, request.data.archived === true)
      case 'models': return models(rpc)
      case 'folder': return this.folder(rpc)
      case 'history': {
        const { id, cursor } = request.data
        if (!this.threads.has(id) || (cursor && typeof cursor !== 'string')) throw Error('请重新选择对话。')
        return history(rpc, id, cursor)
      }
      case 'send': return this.send(rpc, request.data)
      case 'pin': {
        const threadId = request.data.id
        if (!this.threads.has(threadId)) throw Error('请重新选择对话。')
        const { section } = (await rpc.call('thread/read', { threadId })).thread
        if (section && !pinSection(section)) throw Error('此对话已在自定义分组中，请在 Codex 中调整。')
        const pinned = request.data.pinned === true
        if (pinned === !!section) return
        let sectionId = null
        if (pinned) {
          const found = (await pages(rpc, 'threadSection/list')).find(pinSection)
          sectionId = found?.id ?? (await rpc.call('threadSection/create', { name: 'Pinned' })).section.id
        }
        await rpc.call('thread/section/move', { threadId, sectionId })
        return
      }
      case 'rename':
      case 'archive': {
        const threadId = request.data.id
        if (!this.threads.has(threadId) || this.task?.id === threadId) throw Error('当前无法更改此对话。')
        if (request.action === 'rename') {
          const name = request.data.name?.trim()
          if (!name || name.length > 150) throw Error('请输入 1 至 150 个字符。')
          await rpc.call('thread/name/set', { threadId, name })
        } else await rpc.call(request.data.archived === true ? 'thread/archive' : 'thread/unarchive', { threadId })
        return
      }
      default: throw Error('不支持的 Codex 操作。')
    }
  }

  private async index(rpc: CodexRpc, archived: boolean) {
    const projects = new Map(this.chosen)
    if (this.supportsProjects) {
      try {
        for (const row of await pages(rpc, 'project/list')) {
          const p = project(row)
          if (p.roots.length) projects.set(p.id, p)
        }
      } catch (e: any) {
        if (e.code !== -32601 && !/unknown variant .project\/list|method not found/i.test(e.message)) throw e
        this.supportsProjects = false
      }
    }
    const rows = await pages(rpc, 'thread/list', {
      archived, sortKey: 'updated_at', modelProviders: [], useStateDbOnly: true,
      sourceKinds: ['cli', 'vscode'],
    })
    const threads = new Map<string, Thread>()
    for (const row of rows) {
      if (row.ephemeral || row.id === this.branch?.id) continue
      const t = thread(row, projects, this.supportsProjects)
      threads.set(t.id, t)
    }
    this.projects = projects
    this.threads = threads
    this.archived = archived
    return { projects: [...projects.values()], threads: [...threads.values()], nativeProjects: this.supportsProjects }
  }

  private async folder(rpc: CodexRpc) {
    const path = localPath(await this.options.folder() ?? '')
    if (!path || this.closed) return null
    const existing = [...this.projects.values()].find(p => p.roots.some(r => pathKey(r) === pathKey(path)))
    if (existing && (!existing.id.startsWith('local:') || !this.supportsProjects)) return existing
    const name = basename(path) || path
    const p = this.supportsProjects ? project((await rpc.call('project/create', {
      idempotencyKey: randomUUID(), name, roots: [{ path }],
    })).project) : { id: 'local:' + pathKey(path), name, roots: [path] }
    if (!this.supportsProjects) this.chosen.set(p.id, p)
    this.projects.set(p.id, p)
    return p
  }

  private async send(catalog: CodexRpc, input: Send) {
    if (this.task || this.connecting) throw Error('请先等待当前任务完成。')
    if (this.archived) throw Error('请先取消归档。')
    if (typeof input.text !== 'string' || input.text.length > 200000 || !Array.isArray(input.images) ||
        input.images.length > 8 || input.images.some(i => typeof i !== 'string' ||
          !/^data:image\/(png|jpeg|webp|gif);base64,[a-zA-Z0-9+/]+={0,2}$/.test(i)) ||
        input.images.join('').length > 16 * 1024 * 1024 || (!input.text.trim() && !input.images.length))
      throw Error('请输入消息，图片最多 8 张且合计不超过 12 MB。')
    // An ephemeral fork lives only in its original app-server. Never resume it
    // from disk or fall back to appending a turn to the parent.
    const held = this.branch
    if (held?.branch) {
      const { thread, access, readOnly } = held.branch
      if (!input.temporary || input.thread !== thread.id || input.project !== thread.project ||
          input.root !== thread.cwd || input.access !== access) throw Error('临时分支已变化，请关闭后重新开启。')
      this.task = held
      held.turn = held.error = undefined
      held.pending.clear()
      try { return await this.startTurn(held, thread, input, readOnly) }
      catch (error) { this.finish(held); throw error }
    }
    const p = this.projects.get(input.project)
    const prev = input.thread ? this.threads.get(input.thread) : undefined
    if (!p || (input.thread && (!prev || prev.project !== p.id))) throw Error('请重新选择项目和对话。')
    const cwd = prev ? prev.cwd : input.root ? p.roots.find(root => root === input.root) : p.roots[0]
    if (!cwd) throw Error('未找到项目目录。')
    this.connecting = true
    try {
      if (!await stat(cwd).then(s => s.isDirectory(), () => false)) throw Error('项目目录不存在或无法访问。')
      const access = input.access ?? 'workspace-write'
      if (input.temporary && access === 'danger-full-access') throw Error('临时分支不能沿用完全访问权限。')
      if (!['workspace-write', 'read-only', 'danger-full-access'].includes(access)) throw Error('不支持的访问权限。')
      if (access === 'danger-full-access' && !await this.options.allowFull?.(cwd)) throw Error('未授权完全访问，消息未发送。')
      if (prev) {
        const latest = (await history(catalog, prev.id, undefined, 1)).turns[0]
        if (latest?.status === 'inProgress' || prev.active) throw Error('这条对话正在其他窗口执行，请稍后重试。')
        if (latest?.id !== input.latest) throw Error('对话有新消息，请刷新后再发送。')
      }
      // Resume against the latest persisted rollout, never a stale copy from an earlier turn.
      const path = await this.path()
      const task: Task = {
        pending: new Map(),
        rpc: new CodexRpc(path, event => this.event(task, event), e => this.finish(task, e)),
      }
      this.task = task
      try {
        const rpc = await task.rpc.initialize()
        const result = await rpc.call(prev ? (input.temporary ? 'thread/fork' : 'thread/resume') : 'thread/start', {
          cwd, model: input.model, sandbox: access, approvalPolicy: 'on-request', approvalsReviewer: 'user',
          ...(input.temporary && { ephemeral: true }),
          ...(prev ? { threadId: prev.id, excludeTurns: true } :
            { projectId: p.id.startsWith('local:') ? undefined : p.id, ephemeral: !!input.temporary }),
        })
        const mode = result.sandbox?.type
        const allowed = mode === 'readOnly' || (mode === 'workspaceWrite' && access !== 'read-only') ||
          (mode === 'dangerFullAccess' && access === 'danger-full-access')
        if (!allowed || result.approvalPolicy !== 'on-request' ||
          (result.approvalsReviewer && result.approvalsReviewer !== 'user') ||
          (input.temporary ? result.thread.ephemeral !== true || result.thread.id === prev?.id :
            prev && result.thread.id !== prev.id) || pathKey(result.thread.cwd) !== pathKey(cwd))
          throw Error('无法确认 Codex 工作目录或权限，消息未发送。')
        const t = thread(result.thread, this.projects, this.supportsProjects)
        task.id = t.id
        if (!prev) t.title = input.text.trim().split('\n')[0].slice(0, 80) || '图片'
        if (input.temporary) {
          t.project = p.id
          task.branch = { thread: t, access: input.access, readOnly: mode === 'readOnly' }
          this.branch = task
        } else this.threads.set(t.id, t)
        return await this.startTurn(task, t, input, mode === 'readOnly')
      } catch (error) {
        this.finish(task)
        if (error instanceof Error && /active writer|already being written/i.test(error.message))
          throw Error('另一端仍占用这条对话。草稿已保留，请在另一端退出这条对话，稍后再发送。')
        throw error
      }
    } finally { this.connecting = false }
  }

  private async startTurn(task: Task, thread: Thread, input: Send, readOnly: boolean) {
    this.options.post({ type: 'started', thread, readOnly })
    const response = await task.rpc.call('turn/start', {
      threadId: thread.id, model: input.model, effort: input.effort,
      serviceTierForTurn: input.fast === true ? 'priority' : 'default',
      input: [...(input.text.trim() ? [{ type: 'text', text: input.text }] : []),
        ...input.images.map(url => ({ type: 'image', url }))],
    })
    task.turn = response.turn.id
    return thread.id
  }

  private finish(task: Task, error?: string) {
    if (this.task !== task) return
    this.task = undefined
    if (task.id && !this.closed) this.options.post({ type: 'done', thread: task.id, error })
    if (this.branch !== task) task.rpc.close()
  }

  private event(task: Task, { method, id, params }: Packet) {
    if (task !== this.task) return
    const thread = task.id
    const post = this.options.post
    if (id != null) {
      const file = method === 'item/fileChange/requestApproval'
      if (!thread || params.threadId !== thread || (!file && method !== 'item/commandExecution/requestApproval')) {
        task.rpc.respond(id)
        return
      }
      const key = randomUUID()
      task.pending.set(key, id)
      post({ type: 'approval', thread, approval: {
        id: key, title: file ? '允许这次文件修改？' : '允许执行这条命令？',
        detail: [params.reason, params.cwd, params.command, params.grantRoot].filter(Boolean).join('\n') || params.itemId,
      } })
      return
    }
    if (!thread || params?.threadId !== thread) return
    if (method === 'turn/started') task.turn = params.turn.id
    if (method === 'thread/tokenUsage/updated' && params.tokenUsage?.modelContextWindow)
      post({ type: 'usage', thread, used: params.tokenUsage.last?.totalTokens ?? 0, limit: params.tokenUsage.modelContextWindow })
    if (method === 'item/agentMessage/delta')
      post({ type: 'item', thread, delta: true, item: { id: params.itemId, kind: 'reply', text: params.delta } })
    if (method === 'item/started' || method === 'item/completed') {
      const item = displayItem(params.item)
      if (item && item.kind !== 'user') post({ type: 'item', thread, item })
    }
    if (method === 'error' && !params.willRetry) task.error = params.error?.message
    if (method === 'turn/completed' && (!task.turn || task.turn === params.turn.id))
      this.finish(task, params.turn.error?.message ?? task.error)
  }
}
