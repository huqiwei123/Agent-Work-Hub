import { computed, reactive, ref, shallowReactive, watch } from 'vue'
import { defineStore } from 'pinia'
import { call, useHub } from './store'
import { shareDefaults } from './preferences'
import { schedule } from '../../packages/shared/schedule'
import { dayKey, type AppCall, type AppInfo, type Item } from '../../packages/shared/model'
import { assistantEnabled, requiresApproval, toolName } from '../../packages/shared/assistantPolicy'
import { mentions, previousNoteImage } from '../../packages/shared/collaboration'
import type { BrowserPages, BrowserQuestion, BrowserQuote } from '../../packages/shared/browser'
import { attachmentImageLimit, chatInput } from '../../packages/shared/agent'
import { activeReferences } from './noteReferences'
import { prepareProposals, type CollaborationPreview } from './collaborationActions'
import { localPlan } from '../../packages/shared/localPlan'
import { toolCommand } from './toolCommands'
import { finishSteps, savedSteps, proposalState, type ToolState } from '../../packages/shared/chatActivity'
import { historyPair } from '../../packages/shared/chatHistory'
import * as routineDraft from '../../packages/shared/routineDraft'
import { boardFromArgs, createBoardTool } from '../../apps/whiteboard/draft'
import { noteCommand } from '../../apps/notebook/assistantTools'
import { noteMarkdown, noteReplyBody } from '../../apps/notebook/noteMarkdown'
import { hasLayout, layoutBody, type ChatLayout } from '../../packages/shared/chatLayout'
import {
  availableTools,
  findTasks,
  proposeChange,
  taskFields,
  taskLabel,
  toolsForApp,
  type AssistantReply,
  type PlanAction,
  type TaskChange,
} from '../../packages/shared/planActions'
import type {
  ChatAttachment,
  CliModel,
  Connection,
  Conversation,
  Effort,
  LibraryFile,
  NoteReference,
  ReadingPreview,
  SavedMessage,
  Source,
  Turn,
} from '../../packages/shared/agent'

type Message = SavedMessage & {
  proposals?: CollaborationPreview[]
  progress?: string
  totalSeconds?: number
  normalized?: string
  appCall?: AppCall & { turnId?: string }
  pendingLayout?: ChatLayout
  liveImages?: ChatLayout['liveImages']
  noteReply?: { action: AppCall & { turnId: string }; hash: string; version: string; open: boolean; written?: boolean }
  blankNote?: boolean
  appHash?: string
  requested?: string
  query?: { date?: string; keyword?: string }
  draft?: Item[]
  snapshot?: string
  change?: TaskChange
  error?: string
}
type Session = Omit<Conversation, 'messages'> & {
  messages: Message[]
  inherited?: Turn['history']
  lastTaskId?: string
  text: string
  files: Source[]
  noteReferences: NoteReference[]
  attachments: ChatAttachment[]
  web?: BrowserQuestion
  running: string
  skill?: string
  warning: string
  followsDefault: boolean
}
export const sensitiveFile = /^\.env|密钥|密码|secret|credential|password/i
export function confirmReference(name: string, ask: (action: string, message: string) => Promise<boolean>) {
  return !sensitiveFile.test(name) ||
    ask('添加引用', '此文件可能包含敏感信息，请核对选中内容。仍要添加吗？')
}
export async function fileReference(file: LibraryFile, ask: Parameters<typeof confirmReference>[1]): Promise<Source | undefined> {
  if (!await confirmReference(file.name, ask)) return
  const data = await call('previewFile', file.id)
  if (data.name !== file.name) throw Error('文件已更名，请重新选择。')
  if (!data.text && !data.image) throw Error('文件没有可引用的内容。')
  return {
    id: file.id, path: file.name, version: data.version, image: !!data.image,
    start: 0, end: data.text.length, pinned: false,
  }
}
export function errorText(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method 'host': (?:Error: )?/, '')
    : String(e)
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
// Pinia keeps the original send action alive when Vite updates a habit validator.
const routine = { ...routineDraft }
if (import.meta.hot) {
  import.meta.hot.accept('../../packages/shared/routineDraft', updated => {
    if (updated) Object.assign(routine, updated)
  })
}
export const useAgent = defineStore('agent', () => {
  const s = useHub()
  const previews = reactive<Record<string, ReadingPreview | undefined>>({})
  const scoped = (app: string) => app === 'reader' || app === 'pdf' || app === 'notebook' || app === 'browser'
  const browserChats = new Map<string, Session>()
  const reader = computed(() => s.sidebarApp?.builtin && scoped(s.sidebarId))
  const reading = computed(() => reader.value ? previews[s.sidebarId] : undefined)
  const catalogs = new Map<string, Promise<CliModel[]>>()
  function catalog(c: Connection, refresh = false): Promise<CliModel[]> {
    const key = c.kind + ':' + c.path
    const cached = catalogs.get(key)
    if (cached && !refresh) return cached
    const result: Promise<CliModel[]> = call('cliModels', c.kind, c.path)
    catalogs.set(key, result)
    result.catch(() => {
      if (catalogs.get(key) === result) catalogs.delete(key)
    })
    return result
  }
  function defaultModel(id: string) {
    return s.connections.find((c) => c.id === id)?.model ?? ''
  }
  function session(app: string, connection: string, data?: Conversation): Session {
    const preset = data ? undefined : s.find(app)?.policy?.model
    if (preset) connection = preset.connection
    return reactive({
      id: crypto.randomUUID(),
      title: '',
      updated: 0,
      app,
      article: scoped(app) ? previews[app]?.id : undefined,
      web: app === 'browser' ? { id: previews.browser?.id ?? '', includePage: true, selection: '' } : undefined,
      connection,
      messages: [],
      ...data,
      model: data?.model ?? preset?.model ?? defaultModel(connection),
      fast: data ? data.fast : preset ? preset.fast : s.connections.find(c => c.id === connection)?.defaultFast,
      effort: data?.effort ?? preset?.effort,
      followsDefault: !data,
      running: '',
      text: '',
      warning: '',
      files: [],
      noteReferences: [],
      attachments: [],
    })
  }
  const loaded = ref(false)
  const list = ref<Session[]>([])
  const general = computed(() => list.value.filter(c => !scoped(c.app)))
  const page = ref(session('', ''))
  const side = reactive<Record<string, Session>>({})
  const parent = computed(() => (s.sidebarApp ? (side[s.sidebarId] ?? page.value) : page.value))
  const branches = shallowReactive(new Map<Session, Session>())
  const selected = computed(() => branches.get(parent.value) ?? parent.value)
  function toggleBranch() {
    const source = parent.value
    if (branches.has(source)) return closeBranch(source)
    if (source.running) return
    const branch = session(source.app, source.connection)
    // Capture only the serializable model context. Never clone pending actions,
    // approval tickets, drafts or attachment references into a second session.
    Object.assign(branch, {
      inherited: source.messages.filter(m => m.status !== 'pending').map(historyPair),
      article: source.article, connection: source.connection, model: source.model,
      effort: source.effort, fast: source.fast, followsDefault: false,
      web: source.web && { ...source.web }, lastTaskId: source.lastTaskId,
    })
    branches.set(source, branch)
  }
  function closeBranch(source: Session) {
    const branch = branches.get(source)
    if (!branch) return
    branches.delete(source)
    void stop(branch)?.catch(s.fail)
  }
  watch(() => s.tabs.slice(), tabs => {
    for (const source of branches.keys())
      if (source.app && !tabs.includes(source.app) && source !== page.value) closeBranch(source)
  })
  const sidebar = computed(() => {
    const app = s.sidebarApp
    if (app && assistantEnabled(app) && (s.rightOpen || s.floatingAssistant) && !s.page && !s.modal && selected.value.app === app.id) return app
  })
  const connection = computed(() => s.connections.find((c) => c.id === selected.value.connection))
  const tools = computed(() => sidebar.value ? toolsForApp(sidebar.value) : [])
  const canSchedule = computed(() => tools.value.includes('plan_schedule_today'))
  function modelLabel(chat: Pick<Session, 'connection' | 'model'>) {
    if (!chat.connection) return '本地助手'
    const c = s.connections.find((c) => c.id === chat.connection)
    return c ? c.name + ' · ' + (chat.model || '自动选择') : '连接已失效'
  }
  const reveal = ref<Source>()
  const pendingPicker = ref(false)
  const fileQuery = ref('')
  const scope = () => 'awh:conversation:' + s.root
  const snapshot = () => JSON.stringify([s.find('plan')?.hash, dayKey(), s.items.plan, s.habits])
  function enter(chat: Session) {
    if (s.floatingAssistant && chat.app === s.sidebarId && !scoped(chat.app)) {
      side[s.sidebarId] = chat
      return
    }
    if (scoped(chat.app)) {
      if (reader.value && chat.app === s.sidebarId && chat.article === reading.value?.id) {
        side[s.sidebarId] = chat
        if (chat.web) browserChats.set(chat.web.id, chat)
      }
      return
    }
    page.value = chat
    localStorage.setItem(scope(), chat.id)
    s.navigate('bot')
  }
  function start(connection = s.model.id, app = s.sidebarApp?.id || '') {
    const chat = session(app, connection)
    if (chat.web) browserChats.set(chat.web.id, chat)
    if (app) side[app] = chat
    else enter(chat)
    return chat
  }
  function changeConnection(chat: Session, id: string) {
    if (chat.connection === id) return
    if (chat.skill && chat.text.split(/\s/, 1)[0] === chat.skill)
      chat.text = chat.text.slice(chat.skill.length).trimStart()
    chat.skill = undefined
    chat.connection = id
  }
  function selectModel(id: string, model: string, effort?: Effort, fast?: boolean) {
    const chat = selected.value
    if (chat.running || ((chat.messages.length || chat.inherited?.length) && chat.connection !== id)) return
    if (id && !s.connections.some((c) => c.id === id)) return
    chat.followsDefault = false
    changeConnection(chat, id)
    chat.model = model
    chat.effort = effort
    chat.fast = fast
    chat.warning = ''
    if (chat.messages.length) return save(chat)
  }
  function save(chat: Session) {
    if (chat.web || chat.inherited) return Promise.resolve()
    const { id, title, pinned, archived, updated, app, article, connection, model, effort, fast } = chat
    const messages = chat.messages.map(
      ({ ask, answer, images, noteResult, status, redirected, time, files, date, tool, toolText, toolState, steps, model, effort, fast, change, draft, appCall, query, quote, skill, sources, noteReferences }) => ({
        ask,
        images,
        noteResult,
        sources,
        noteReferences,
        skill,
        quote,
        model,
        effort,
        fast,
        time,
        files,
        date,
        tool,
        toolText,
        toolState: toolState === 'waiting' || toolState === 'running' ? 'expired' : toolState,
        steps: savedSteps(steps),
        status,
        redirected,
        answer: change || draft?.length || appCall || query ? '未确认的草稿已失效，请重新生成。' : answer,
      })
    )
    return call('saveChat', plain({ id, title, pinned, archived, updated, app, article, connection, model, effort, fast, messages }))
  }
  function leave(chat: Session, next?: Session) {
    closeBranch(chat)
    for (const app of Object.keys(side)) if (side[app] === chat) delete side[app]
    if (page.value === chat) {
      page.value = next ?? session('', s.model.id)
      localStorage.setItem(scope(), page.value.id)
    }
    ensureSide()
  }
  async function updateChat(chat: Session, change: Partial<Pick<Session, 'title' | 'pinned' | 'archived'>>, next?: Session) {
    if (!list.value.includes(chat) || (change.archived !== undefined && chat.running)) return
    const { title, pinned, archived } = chat
    Object.assign(chat, change)
    try {
      await save(chat)
    } catch (e) {
      Object.assign(chat, { title, pinned, archived })
      return s.toast('更新对话失败，' + errorText(e))
    }
    if (change.archived !== undefined) leave(chat, next)
  }
  async function remove(chat: Session, next?: Session) {
    if (chat.running || !list.value.includes(chat)) return
    try {
      if (chat.web) browserChats.delete(chat.web.id)
      else await call('deleteChat', chat.id)
    } catch (e) {
      return s.toast('删除对话失败，' + errorText(e))
    }
    list.value = list.value.filter((c) => c !== chat)
    leave(chat, next)
  }
  function ensureSide() {
    if (!loaded.value || !s.sidebarApp) return
    const article = reader.value ? reading.value?.id : undefined
    if (side[s.sidebarId] && side[s.sidebarId].article === article) return
    const cached = s.sidebarId === 'browser' && article ? browserChats.get(article) : undefined
    const chat = cached ?? list.value.find(c => !c.archived && c.app === s.sidebarId && c.article === article) ?? session(s.sidebarId, s.model.id)
    side[s.sidebarId] = chat
    if (chat.web && article) browserChats.set(article, chat)
  }
  function updateBrowser({ current, open }: BrowserPages) {
    // Keep drafts when changing tabs, but discard every conversation for a departed document.
    const live = new Set(open)
    for (const source of branches.keys()) if (source.web && !live.has(source.web.id)) closeBranch(source)
    for (const id of browserChats.keys()) if (!live.has(id)) browserChats.delete(id)
    for (const chat of list.value) {
      if (chat.web && !live.has(chat.web.id) && chat.running) void stop(chat)?.catch(s.fail)
    }
    list.value = list.value.filter(c => !c.web || live.has(c.web.id))
    if (side.browser?.web && !live.has(side.browser.web.id)) delete side.browser
    previews.browser = current ? { ...current, version: current.id, selection: '', pictures: 0 } : undefined
  }
  function quoteBrowser({ id, selection, image }: BrowserQuote) {
    if (id !== previews.browser?.id) return
    const source = browserChats.get(id) ?? session('browser', s.model.id)
    browserChats.set(id, source)
    if (s.sidebarId === 'browser') side.browser = source
    const chat = branches.get(source) ?? source
    chat.warning = ''
    if (selection) chat.web!.selection = selection
    if (image && !chat.attachments.some(file => file.image === image)) {
      if (chat.attachments.reduce((n, file) => n + file.image.length, image.length) > attachmentImageLimit)
        return s.toast('图片总大小超出限制，请减少图片')
      chat.attachments.push({ name: '网页图片.jpg', text: '', image })
    }
  }
  async function load(changed?: string[]) {
    const saved: Conversation[] = await call('history')
    const old = new Map(list.value.map(chat => [chat.id, chat]))
    list.value = saved
      .sort((a, b) => b.updated - a.updated)
      .map((row) => {
        for (const msg of row.messages) {
          // Restored data must never re-enable an executable proposal.
          const m = msg as Message
          delete m.change
          delete m.draft
          delete m.query
          delete m.proposals
          delete m.appCall
          delete m.noteReply
          delete m.pendingLayout
          delete m.liveImages
          delete m.appHash
          if (m.status === 'pending') m.status = 'stopped'
          if (m.steps) finishSteps(m.steps)
        }
        const chat = old.get(row.id)
        if (changed && chat) {
          if (changed.includes('chat:' + row.id) && !chat.running) Object.assign(chat, row)
          return chat
        }
        return session(row.app, row.connection, row)
      })
    if (changed) {
      list.value.push(...Array.from(old.values()).filter(chat => chat.web))
      for (const [id, chat] of old) if (!list.value.includes(chat) && changed.includes('chat:' + id)) leave(chat)
      ensureSide()
      return
    }
    const recent = general.value.filter(c => !c.archived)
    const last = localStorage.getItem(scope())
    page.value = recent.find(c => c.id === last) ?? recent[0] ?? session('', s.model.id)
    loaded.value = true
    ensureSide()
  }
  watch([() => s.sidebarId, () => reading.value?.id], ensureSide, { flush: 'sync' })
  for (const app of ['reader', 'pdf', 'notebook'])
    watch(() => s.tabs.includes(app), open => { if (!open) delete previews[app] })
  watch(() => s.loaded.map(app => app.policy?.model), () => {
    for (const chat of new Set([...Object.values(side), ...browserChats.values()])) {
      if (chat.messages.length || !chat.followsDefault || chat.running) continue
      const preset = s.find(chat.app)?.policy?.model
      changeConnection(chat, preset?.connection ?? s.model.id)
      chat.model = preset?.model ?? s.model.model
      chat.effort = preset?.effort
      chat.fast = preset ? preset.fast : s.model.defaultFast
    }
  })
  watch([() => s.model.id, () => s.model.model, () => s.model.defaultFast], ([id], [old]) => {
    if (!loaded.value) return
    if (id !== old) s.share = { ...shareDefaults }
    for (const chat of new Set([page.value, ...Object.values(side)])) {
      if (chat.connection !== old || chat.running || s.find(chat.app)?.policy?.model) continue
      if (!chat.messages.length && chat.followsDefault) {
        changeConnection(chat, id)
        chat.model = defaultModel(id)
        chat.effort = undefined
        chat.fast = s.model.defaultFast
      } else if (
        id !== old &&
        chat.messages.length &&
        selected.value === chat &&
        !chat.text &&
        !chat.files.length &&
        !chat.attachments.length &&
        !s.connections.some((c) => c.id === old)
      )
        start(id)
    }
  })
  function fileSearch(text: string) {
    const query = text.trim()
    const match = query.match(/^(?:查找|搜索|找出)文件[：:\s]*(.*)$/) ??
      query.match(/^在文件中心(?:查找|搜索|找出)(?:所有)?(.*)$/) ??
      query.match(/^找出所有(.*(?:纪要|文档|文件))$/)
    if (match) fileQuery.value = match[1].trim()
    return !!match
  }
  function updateFile(id: string | ((file: Source) => boolean), name?: string) {
    const matches = typeof id === 'string' ? (f: Source) => f.id === id : id
    for (const chat of new Set([page.value, ...list.value, ...Object.values(side), ...branches.values(), s.feed])) {
      if (!chat.files.some(matches)) continue
      chat.files = name ? chat.files.map(f => matches(f) ? { ...f, path: name } : f)
        : chat.files.filter(f => !matches(f))
      if ('warning' in chat) chat.warning = ''
    }
  }
  watch(
    () => s.token,
    () => {
      if (!loaded.value) return
      if (!s.request) return
      const chat = s.sidebarApp ? selected.value : start()
      if (!s.sidebarApp && fileSearch(s.request)) {
        pendingPicker.value = true
        return
      }
      const local = !chat.connection && canSchedule.value && /^(帮我规划|帮我安排)今天的工作$/.test(s.request)
      if (!local) chat.text = s.request
      void send(chat, local).catch(s.fail)
    }
  )
  watch(
    () => s.loaded.map(app => [app.hash, app.policyRevision]),
    () => {
      for (const chat of [...list.value, ...branches.values()]) {
        if (chat.running === 'saving') continue
        const app = s.find(chat.app)
        const names = app ? toolsForApp(app).map(toolName) : []
        for (const msg of chat.messages) {
          if (msg.noteReply && !names.includes('notebook_edit')) msg.noteReply = undefined
          if (msg.appHash && (app?.hash !== msg.appHash || !names.includes(msg.requested ?? '')))
            void cancel(chat, msg, '应用或接入设置已变化，草稿已失效。')
        }
      }
    }
  )
  window.desktop.listen(({ type, payload }) => {
    if (type === 'browser-pages') return updateBrowser(payload)
    if (type === 'browser-selection') {
      const web = selected.value.web
      if (sidebar.value?.id === 'browser' && web && web.id === payload.id) web.selection = payload.selection
      return
    }
    if (type === 'browser-quote') return quoteBrowser(payload)
    if (type === 'sync-applied' && loaded.value && payload.keys.some((key: string) => key.startsWith('chat:')))
      void load(payload.keys).catch(s.fail)
    if (type === 'action' && scoped(payload.id) && payload.type === payload.id + '-context' && s.find(payload.id)?.builtin)
      previews[payload.id] = payload.data ?? undefined
    if (type !== 'delta') return
    const chat = list.value.find((c) => c.running === payload.id) ??
      [...branches.values()].find(c => c.running === payload.id)
    const msg = chat?.messages.at(-1)
    if (msg?.status === 'pending') {
      if (payload.progress) msg.progress = payload.progress
      else {
        msg.progress = ''
        if (payload.steps) msg.steps = plain(payload.steps)
        if (payload.chunk) msg.answer += payload.chunk
      }
    }
  })
  function prepare(chat: Session, msg: Message, action: PlanAction | AppCall, app?: AppInfo) {
    const current = app && s.find(app.id)
    if (!app || !current || !assistantEnabled(current) || current.hash !== app.hash || current.policyRevision !== app.policyRevision)
      throw Error('应用或接入设置已变化，请重新提问。')
    msg.requested = 'tool' in action ? action.tool : action.name
    if ('tool' in action) {
      if (!toolsForApp(current).some(t => typeof t !== 'string' && t.name === action.tool))
        throw Error('应用工具不可用。')
      if (current.builtin && current.id === 'routine' && action.tool === routine.createHabitTool)
        action.args = routine.habitArgs(routine.habitFromArgs(action.args))
      if (current.builtin && current.id === 'whiteboard' && action.tool === createBoardTool)
        boardFromArgs(action.args)
      const notebook = current.builtin && current.id === 'notebook'
      msg.status = 'local'
      msg.answer = ''
      msg.appCall = notebook ? { ...action, turnId: chat.running } : action
      msg.appHash = app.hash
      msg.tool = action.tool
      msg.toolState = 'waiting'
      return
    }
    if (!availableTools(current).includes(action.name))
      throw Error('工作规划工具不可用，请检查应用是否已安装并授权。')
    msg.status = 'local'
    msg.tool = action.name
    msg.answer = ''
    const lastTaskId = chat.lastTaskId
    chat.lastTaskId = undefined
    switch (action.name) {
      case 'plan_find_tasks': {
        msg.query = action.args
        break
      }
      case 'plan_schedule_today':
        msg.draft = schedule(s.tasks, s.today, new Date(), s.habits)
        msg.snapshot = snapshot()
        msg.answer = msg.draft.length
          ? `每项预留 ${s.habits.duration} 分钟，避开已有的固定日程。`
          : '今天没有需要安排的任务，或工作时段内已没有空闲时间。'
        break
      default:
        msg.change = proposeChange(s.items.plan, action, app.hash, new Date(msg.time), lastTaskId)
        if (msg.change.operation) msg.tool = msg.change.operation.name
    }
    if (msg.query || msg.change || msg.draft?.length) msg.appHash = app.hash
    msg.toolState = msg.appHash ? 'waiting' : 'done'
  }
  // Saves can overlap when corrections arrive in quick succession. Only a
  // dispatched request has an ID the main process can steer or cancel.
  const dispatched = new WeakMap<Session, string>()
  async function send(chat: Session, scheduleLocal = false) {
    const previous = chat.running ? chat.messages.at(-1) : undefined
    if (chat.running && (scheduleLocal || chat.running === 'saving' || previous?.status !== 'pending')) return
    const app = sidebar.value
    if (s.sidebarApp && (!app || chat !== selected.value)) return
    const preview = reader.value ? reading.value : undefined
    if (scoped(chat.app) && (!preview || preview.id !== chat.article || chat.app !== app?.id)) return
    if (scheduleLocal && !canSchedule.value) return
    const useTools = tools.value.length > 0
    const plan = useTools && app?.builtin && app.id === 'plan'
    const input = scheduleLocal ? '帮我安排今天的工作' : chatInput(chat.text, chat.attachments)
    if (!input) return
    const skill = chat.skill && input.split(/\s/, 1)[0] === chat.skill ? chat.skill : undefined
    const c = s.connections.find((row) => row.id === chat.connection)
    const files = scheduleLocal ? [] : chat.files.map((f) => ({ ...f }))
    const attachments = scheduleLocal ? [] : chat.attachments
    const hasFiles = files.length || attachments.length
    chat.warning = ''
    let fallback: PlanAction | undefined
    let requestedTool: string | undefined
    let previousPicture: string | undefined
    try {
      const routes = app ? mentions(input, s.loaded, app.id, true) : []
      const notebook = routes.find(route => route.app.builtin && route.app.id === 'notebook')
      if (notebook && !attachments.some(a => a.image) && !files.some(f => f.image)) {
        const end = routes.find(r => r.start > notebook.start)?.start
        previousPicture = previousNoteImage(routes.length === 1 ? input : input.slice(notebook.end, end), chat.messages)
      }
      const command = app && input.includes('/') ? toolCommand(input, app, toolsForApp({ ...app, policy: undefined }), skill) : undefined
      requestedTool = command?.name
      if (command && !tools.value.some(t => toolName(t) === command.name)) throw Error('指定工具已停用，请重新选择。')
      if (command && routes.length)
        throw Error('请分开发送当前应用的工具指令和跨应用协作请求。')
      if (scheduleLocal) fallback = { name: 'plan_schedule_today', args: {} }
      else if (!chat.connection && plan && !hasFiles && !routes.length) {
        const text = command?.rest ?? input
        if (requestedTool === 'plan_schedule_today' && !text) fallback = { name: requestedTool, args: {} }
        else if (requestedTool === 'plan_find_tasks' && !text) fallback = { name: requestedTool, args: { date: dayKey() } }
        else fallback = localPlan(text, dayKey())
        if (command && fallback?.name !== requestedTool)
          throw Error('本机无法解析这条工具指令，请补充操作内容或选择模型连接。')
      }
    } catch (e) {
      chat.warning = errorText(e)
      return
    }
    if (!c && (!fallback || hasFiles)) {
      chat.warning = chat.connection
        ? '原连接已失效，请新建对话并选择提供商。'
        : canSchedule.value ? '请先选择模型连接，或使用本地排程。' : '请先选择模型连接。'
      return
    }
    if (files.some(f => f.image) && c?.kind !== 'api') {
      chat.warning = '引用图片需要支持图片输入的第三方 API，请更换连接或移除图片。'
      return
    }
    if (previous) {
      previous.redirected = true
      endPending(previous)
    }
    const history = [...(chat.inherited ?? []), ...chat.messages.filter(m => m.status !== 'pending').map(historyPair)]
    const id = crypto.randomUUID()
    chat.running = id
    const web = chat.web && { ...chat.web }
    const refs = app?.builtin && app.id === 'notebook' ? activeReferences(input, chat.noteReferences) : []
    const noteReferences = refs.length ? refs : undefined
    const msg = reactive<Message>({ ask: input, skill, answer: '', time: Date.now(), status: 'pending', files, quote: web?.selection || preview?.selection })
    msg.noteReferences = noteReferences
    if (!fallback && chat.model) msg.model = chat.model
    if (!fallback && chat.effort) msg.effort = chat.effort
    if (!fallback && chat.fast) msg.fast = true
    chat.messages.push(msg)
    chat.updated = msg.time
    chat.title ||= input.slice(0, 32)
    if (!scheduleLocal) {
      chat.text = ''
      chat.skill = undefined
      chat.files = files.filter((f) => f.pinned).map(f => ({ ...f }))
      chat.noteReferences = []
      chat.attachments = []
      if (chat.web) chat.web.selection = ''
    }
    if (!chat.inherited) list.value = [chat, ...list.value.filter((row) => row !== chat)]
    try {
      if (page.value === chat) localStorage.setItem(scope(), chat.id)
      await save(chat)
      if (chat.running !== id || msg.status === 'stopped') return
      if (fallback) return prepare(chat, msg, fallback, app)
      const turn: Turn = {
        id,
        thread: chat.id,
        temporary: !!chat.inherited,
        replaces: dispatched.get(chat),
        model: chat.model,
        effort: chat.effort,
        fast: chat.fast,
        input,
        skill: skill?.slice(1),
        requestedTool,
        noteReferences,
        active: app?.id ?? 'bot',
        appHash: app?.hash,
        instructions: preview ? '' : s.instructionsFor(chat.connection),
        history,
        files,
        attachments,
        previousNoteImage: previousPicture,
        tools: useTools,
      }
      dispatched.set(chat, id)
      const reply: AssistantReply & { noteLayout?: ChatLayout; liveImages?: ChatLayout['liveImages']; proposals?: CollaborationPreview[]; model?: string; sources?: SavedMessage['sources']; steps?: SavedMessage['steps'] } = await call('assistant', chat.connection, plain(turn), web ?? (preview && plain(preview)))
      if (chat.running !== id || msg.status !== 'pending') return
      msg.steps = reply.steps
      if ('text' in reply) {
        msg.images = reply.images
        msg.liveImages = reply.liveImages
      }
      if (reply.model) msg.model = reply.model
      if (reply.proposals && 'text' in reply) {
        msg.answer = reply.text
        msg.sources = reply.sources
        const current = () => chat.running === id && msg.status === 'pending'
        await prepareProposals(chat.app, reply.proposals, msg.steps, current)
        if (!current()) return
        msg.status = 'chat'
        msg.proposals = reply.proposals
        return
      }
      if ('action' in reply) {
        msg.toolText = reply.toolText
        if (app?.builtin && app.id === 'notebook' && 'tool' in reply.action) {
          if (!preview || preview.version !== reading.value?.version) throw Error('笔记或范围已变化，请重新提问。')
          msg.blankNote = preview.blankNote
          const command = noteCommand(reply.action, msg.blankNote)
          if (command.operation !== 'create') {
            const targets = preview.count === undefined ? [preview] : reply.sources ?? []
            const matches = targets.filter(n => n.title === command.title)
            if (matches.length !== 1) throw Error('未能唯一确定目标笔记，请打开要操作的笔记后重新提问。')
            if (command.operation === 'rewrite' && preview.count !== undefined) throw Error('请打开目标笔记后再重写全文。')
          }
          if (reply.noteLayout) {
            const indexed = noteCommand({ ...reply.action, args: { ...reply.action.args, body: reply.noteLayout.text } }, msg.blankNote)
            msg.pendingLayout = { ...reply.noteLayout, text: noteMarkdown(indexed.documentTitle || indexed.title, indexed.body, indexed.preserveLayout) }
          }
        }
        msg.normalized = reply.normalized
        return prepare(chat, msg, reply.action, app)
      }
      if (
        (app?.builtin && app.id === 'notebook' && /(?:^|\n)(?:我)?已(?:经)?(?:为你|帮你|为您)?(?:新建|创建|追加|编辑|修改|更新|重写|写入|保存|删除|移至最近删除|将.{1,100}移到最近删除)/.test(reply.text)) ||
        (plan && /已(?:经)?(?:帮你|为你|为您)?(?:删除|移除|标记|取消完成|恢复为未完成|将.{1,100}(?:删除|标记|恢复为未完成))/.test(reply.text)) ||
        !preview && /记下了|已(?:经)?(?:为你|帮你|为您)?(?:记下|添加|创建|安排|保存|更新|修改|记录|设置|写入|加入|登记)/.test(
          reply.text
        )
      ) {
        msg.status = 'local'
        msg.answer = plan ? '模型没有调用工具，工作规划未更改。请说明任务标题、日期和时间。' : '模型没有调用工具，未执行应用操作。'
      } else {
        msg.status = 'chat'
        msg.answer = reply.text
        msg.sources = reply.sources
        if (app?.builtin && app.id === 'notebook' && toolsForApp(app).some(t => toolName(t) === 'notebook_edit') && preview && preview.count === undefined && (reply.text || reply.images?.length)) {
          msg.blankNote = preview.blankNote
          msg.noteReply = {
            action: { tool: 'notebook_edit', turnId: id, args: {
              title: preview.title, operation: 'append', preserveLayout: true,
            } },
            hash: app.hash, version: preview.version, open: false,
          }
        }
      }
    } catch (e) {
      if (chat.running === id && msg.status !== 'stopped') {
        msg.status = 'error'
        if (msg.tool) msg.toolState = 'failed'
        msg.error = errorText(e)
        msg.answer = [msg.answer, msg.error].filter(Boolean).join('\n')
        if (!scheduleLocal && !chat.text && !chat.attachments.length) {
          chat.text = input
          chat.skill = skill
          chat.files = files
          chat.noteReferences = refs
          chat.attachments = attachments
          if (web && chat.web && !chat.web.selection) chat.web.selection = web.selection
        }
      }
    } finally {
      msg.totalSeconds ??= Math.max(0, Math.floor((Date.now() - msg.time) / 1000))
      if (msg.steps) finishSteps(msg.steps, msg.status === 'error' ? 'failed' : 'cancelled')
      if (chat.running === id) {
        const active = dispatched.get(chat)
        if (active && active !== id) void call('stopChat', active).catch(s.fail)
        dispatched.delete(chat)
        chat.running = ''
        // Only the latest reply may execute an automatically approved tool.
        if (msg.appHash && app && msg.requested && !requiresApproval(app, msg.requested, msg.tool) &&
            sidebar.value === app && chat === selected.value) await confirm(chat, msg, undefined, true)
        else await save(chat)
      }
    }
  }
  function endPending(msg: Message) {
    msg.status = 'stopped'
    msg.totalSeconds = Math.max(0, Math.floor((Date.now() - msg.time) / 1000))
    if (msg.steps) finishSteps(msg.steps)
  }
  function stop(chat: Session) {
    const msg = chat.messages.at(-1)
    if (!chat.running || msg?.status !== 'pending') return
    endPending(msg)
    const id = dispatched.get(chat)
    dispatched.delete(chat)
    if (id) return call('stopChat', id)
  }
  function cancel(chat: Session, msg: Message, answer: string) {
    msg.query = msg.change = msg.draft = undefined
    msg.pendingLayout = undefined
    msg.appCall = msg.appHash = undefined
    msg.toolState = 'cancelled'
    msg.answer = answer
    return save(chat)
  }
  function loadedPicture(msg: Message, url: string, src: string) {
    const images = msg.pendingLayout?.images ?? msg.images
    const index = images?.indexOf(url) ?? -1
    if (images && index >= 0) images[index] = src
  }
  function previewReply(msg: Message) {
    if (!msg.noteReply || msg.noteReply.version !== reading.value?.version) return
    const images = msg.images ?? []
    msg.noteReply.action.args.body = hasLayout(msg.answer)
      ? layoutBody({ text: msg.answer, images, liveImages: msg.liveImages })
      : noteReplyBody(msg.answer, [], images)
    msg.noteReply.open = true
  }
  function updateProposal(chat: Session, msg: Message, index: number, state: ToolState) {
    proposalState(msg.steps, index, state)
    if (state !== 'running') void save(chat).catch(s.fail)
  }
  async function writeReply(chat: Session, msg: Message, body?: string) {
    const app = sidebar.value
    const proposal = msg.noteReply
    if (chat.running || !proposal?.open || !app?.builtin || app.id !== 'notebook' || app.id !== chat.app ||
        app.hash !== proposal.hash || proposal.version !== reading.value?.version) return
    chat.running = 'saving'
    try {
      const action = plain(proposal.action)
      if (body) action.args.body = body
      s.toast(await call('confirmAppTool', app.id, app.hash, action))
      proposal.open = false
      proposal.written = true
      msg.tool = action.tool
      msg.toolState = 'done'
      await save(chat)
    } catch (e) { s.toast(errorText(e)) }
    finally { chat.running = '' }
  }
  async function confirm(chat: Session, msg: Message, body?: string, automatic = false) {
    const app = sidebar.value
    if (chat.running || !app || app.id !== chat.app || app.hash !== msg.appHash) return
    if (!msg.query && !msg.appCall && !msg.change && !msg.draft?.length) return
    if (!toolsForApp(app).some(t => toolName(t) === msg.requested)) return cancel(chat, msg, '工具已停用。')
    const auto = automatic ? { revision: app.policyRevision } : undefined
    const execution = { requested: msg.requested, auto }
    chat.running = 'saving'
    msg.toolState = 'running'
    msg.error = ''
    try {
      if (msg.query) {
        const found = findTasks(s.items.plan, msg.query)
        msg.answer = found.text
        chat.lastTaskId = found.taskId
        msg.query = undefined
      } else if (msg.appCall) {
        const action = msg.appCall
        const layout = msg.pendingLayout
        msg.pendingLayout = undefined
        if (body && app.builtin && app.id === 'notebook') action.args.body = body
        msg.appCall = undefined
        msg.appHash = undefined
        msg.answer = '正在等待应用返回结果…'
        try {
          const status: string = await call('confirmAppTool', app.id, app.hash, plain(action), auto)
          if (layout && app.builtin && app.id === 'notebook') {
            // Keep the rendered document, never the executable tool call or input attachments.
            const draft = noteCommand(action, msg.blankNote)
            msg.noteResult = { title: draft.documentTitle || draft.title, status }
            msg.answer = layout.text
            msg.images = layout.images
            msg.liveImages = layout.liveImages
          } else msg.answer = status
        } catch (error) {
          msg.status = 'error'
          msg.answer = errorText(error)
        }
      } else if (msg.change) {
        const tasks = ('tasks' in msg.change ? msg.change.tasks : [msg.change.fields]).map(taskFields)
        s.items.plan = await call('confirmTask', plain(msg.change), execution)
        chat.lastTaskId = tasks.length > 1 || msg.change.operation?.name === 'plan_delete_task'
          ? undefined : msg.change.original?.id ?? s.items.plan.at(-1)?.id
        s.date = msg.date = tasks[0].date
        const result = msg.change.operation ? {
          plan_delete_task: '已从工作规划删除',
          plan_complete_task: '已标记为完成',
          plan_reopen_task: '已恢复为未完成',
        }[msg.change.operation.name] : msg.change.original ? '已在工作规划中修改' : '已添加到工作规划'
        msg.answer = result + (tasks.length > 1 ? ' · ' + tasks.length + ' 项' : '') + '\n' + tasks.map(taskLabel).join('\n')
        msg.change = undefined
      } else if (msg.draft) {
        if (snapshot() !== msg.snapshot || !availableTools(s.find('plan')).includes('plan_schedule_today'))
          return cancel(chat, msg, '任务已变化，请重新生成。')
        const change = { hash: s.find('plan')?.hash, day: s.today, before: s.items.plan, draft: msg.draft }
        s.items.plan = await call('confirmSchedule', plain(change), execution)
        s.date = msg.date = s.today
        msg.answer = '已在工作规划中更新 ' + change.draft.length + ' 项任务的时间。'
        msg.draft = undefined
      }
      msg.appHash = undefined
      msg.toolState = msg.status === 'error' ? 'failed' : 'done'
      await save(chat)
    } catch (e) {
      if (msg.appHash) msg.toolState = 'failed'
      msg.error = errorText(e)
      if (automatic) {
        msg.status = 'error'
        msg.answer = msg.error
        msg.appHash = msg.query = msg.change = msg.draft = undefined
        await save(chat)
      }
    } finally {
      chat.running = ''
    }
  }
  return {
    fileSearch,
    updateFile,
    fileQuery,
    pendingPicker,
    list: computed(() => reader.value ? list.value.filter(c => c.app === s.sidebarId && c.article === reading.value?.id) : general.value),
    reading,
    reader,
    loaded,
    page,
    selected,
    toggleBranch,
    tools,
    canSchedule,
    connection,
    reveal,
    load,
    enter,
    start,
    updateChat,
    remove,
    send,
    stop,
    confirm,
    loadedPicture,
    previewReply,
    writeReply,
    updateProposal,
    cancel,
    selectModel,
    modelLabel,
    catalog,
  }
})
