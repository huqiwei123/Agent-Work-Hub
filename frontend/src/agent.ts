import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { call, useHub } from './store'
import { shareDefaults } from './preferences'
import { schedule } from '../../packages/shared/schedule'
import { dayKey, type AppCall, type AppInfo, type Item } from '../../packages/shared/model'
import { localPlan } from '../../packages/shared/localPlan'
import { createHabitTool, habitArgs, habitFromArgs } from '../../packages/shared/routineDraft'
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
  CliModel,
  Connection,
  Conversation,
  SavedMessage,
  Source,
  Turn,
} from '../../packages/shared/agent'

type Message = SavedMessage & {
  appCall?: AppCall
  appHash?: string
  draft?: Item[]
  snapshot?: string
  change?: TaskChange
  error?: string
}
type Session = Omit<Conversation, 'messages'> & {
  messages: Message[]
  text: string
  files: Source[]
  running: string
  tools: boolean
  warning: string
  followsDefault: boolean
}
export function errorText(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method 'host': (?:Error: )?/, '')
    : String(e)
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
export const useAgent = defineStore('agent', () => {
  const s = useHub()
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
    return reactive({
      id: crypto.randomUUID(),
      title: '',
      updated: 0,
      app,
      connection,
      messages: [],
      ...data,
      model: data?.model ?? defaultModel(connection),
      followsDefault: !data,
      running: '',
      text: '',
      tools: true,
      warning: '',
      files: [],
    })
  }
  const loaded = ref(false)
  const list = ref<Session[]>([])
  const page = ref(session('', ''))
  const side = reactive<Record<string, Session>>({})
  const selected = computed(() => (s.activeApp ? (side[s.active] ?? page.value) : page.value))
  const sidebar = computed(() => {
    const app = s.activeApp
    if (app?.assistant && s.rightOpen && !s.page && !s.modal && selected.value.app === app.id) return app
  })
  const connection = computed(() => s.connections.find((c) => c.id === selected.value.connection))
  const tools = computed(() => {
    const app = sidebar.value
    if (!app || (app.id !== 'plan' && !(app.builtin && app.id === 'routine') && connection.value?.kind !== 'api')) return []
    return toolsForApp(app)
  })
  const canSchedule = computed(() => tools.value.includes('plan_schedule_today') && selected.value.tools)
  function modelLabel(chat: Pick<Session, 'connection' | 'model'>) {
    if (!chat.connection) return '本地助手'
    const c = s.connections.find((c) => c.id === chat.connection)
    return c ? c.name + ' · ' + (chat.model || '自动选择') : '连接已失效'
  }
  const reveal = ref<Source>()
  const pendingPicker = ref(false)
  const fileQuery = ref('')
  const consent = new Set<string>()
  const scope = () => 'awh:conversation:' + s.root
  const snapshot = () => JSON.stringify([s.find('plan')?.hash, dayKey(), s.items.plan, s.habits])
  function enter(chat: Session) {
    page.value = chat
    localStorage.setItem(scope(), chat.id)
    s.navigate('bot')
  }
  function start(connection = s.model.id, app = s.activeApp?.id || '') {
    const chat = session(app, connection)
    if (app) side[app] = chat
    else enter(chat)
    return chat
  }
  function selectModel(id: string, model: string) {
    const chat = selected.value
    if (chat.running || (chat.messages.length && chat.connection !== id)) return
    if (id && !s.connections.some((c) => c.id === id)) return
    chat.followsDefault = false
    chat.connection = id
    chat.model = model
    chat.warning = ''
    if (chat.messages.length) return save(chat)
  }
  function save(chat: Session) {
    const { id, title, updated, app, connection, model } = chat
    const messages = chat.messages.map(
      ({ ask, answer, status, time, files, date, tool, model, change, draft, appCall }) => ({
        ask,
        model,
        time,
        files,
        date,
        tool,
        status,
        answer: change || draft?.length || appCall ? '未确认的草稿已失效，请重新生成。' : answer,
      })
    )
    return call('saveChat', plain({ id, title, updated, app, connection, model, messages }))
  }
  async function remove(chat: Session) {
    if (chat.running) return
    await call('deleteChat', chat.id)
    list.value = list.value.filter((c) => c !== chat)
    for (const app of Object.keys(side)) if (side[app] === chat) delete side[app]
    if (page.value === chat) page.value = list.value[0] ?? session('', s.model.id)
    ensureSide()
  }
  function ensureSide() {
    if (loaded.value && s.activeApp && !side[s.active])
      side[s.active] = list.value.find((c) => c.app === s.active) ?? session(s.active, s.model.id)
  }
  async function load() {
    const saved: Conversation[] = await call('history')
    list.value = saved
      .sort((a, b) => b.updated - a.updated)
      .map((row) => {
        for (const msg of row.messages) {
          // Restored data must never re-enable an executable proposal.
          const m = msg as Message
          delete m.change
          delete m.draft
          delete m.appCall
          delete m.appHash
          if (m.status === 'pending') m.status = 'stopped'
        }
        return session(row.app, row.connection, row)
      })
    page.value =
      list.value.find((c) => c.id === localStorage.getItem(scope())) ??
      list.value[0] ??
      session('', s.model.id)
    loaded.value = true
    ensureSide()
  }
  watch(() => s.active, ensureSide, { flush: 'sync' })
  watch([() => s.model.id, () => s.model.model], ([id], [old]) => {
    if (!loaded.value) return
    if (id !== old) {
      s.share = { ...shareDefaults }
      consent.clear()
    }
    for (const chat of new Set([page.value, ...Object.values(side)])) {
      if (chat.connection !== old || chat.running) continue
      if (!chat.messages.length && chat.followsDefault) {
        chat.connection = id
        chat.model = defaultModel(id)
      } else if (
        id !== old &&
        chat.messages.length &&
        selected.value === chat &&
        !chat.text &&
        !chat.files.length &&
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
  function updateFile(id: string, name?: string) {
    for (const chat of new Set([page.value, ...list.value, ...Object.values(side)])) {
      if (!chat.files.some(f => f.id === id)) continue
      chat.files = name ? chat.files.map(f => f.id === id ? { ...f, path: name } : f)
        : chat.files.filter(f => f.id !== id)
      chat.warning = ''
    }
  }
  watch(
    () => s.token,
    () => {
      if (!loaded.value) return
      if (!s.request) return
      const chat = s.activeApp ? selected.value : start()
      if (fileSearch(s.request)) {
        pendingPicker.value = true
        return
      }
      const local = canSchedule.value && /^(帮我规划|帮我安排)今天的工作$/.test(s.request)
      if (!local) chat.text = s.request
      void send(chat, local).catch(s.fail)
    }
  )
  watch(
    () => s.loaded.filter(app => app.assistant).map(app => app.hash),
    hashes => {
      for (const chat of list.value) {
        if (chat.running === 'saving') continue
        for (const msg of chat.messages)
          if (msg.appHash && !hashes.includes(msg.appHash))
            void cancel(chat, msg, '应用或接入设置已变化，草稿已失效。')
      }
    }
  )
  window.desktop.listen(({ type, payload }) => {
    if (type !== 'delta') return
    const chat = list.value.find((c) => c.running === payload.id)
    const msg = chat?.messages.at(-1)
    if (msg?.status === 'pending') msg.answer += payload.chunk
  })
  function prepare(msg: Message, action: PlanAction | AppCall, app?: AppInfo) {
    const current = app && s.find(app.id)
    if (!app || !current?.enabled || !current.assistant || current.hash !== app.hash)
      throw Error('应用或接入设置已变化，请重新提问。')
    if ('tool' in action) {
      if (!toolsForApp(current).some(t => typeof t !== 'string' && t.name === action.tool))
        throw Error('应用工具不可用。')
      if (current.builtin && current.id === 'routine' && action.tool === createHabitTool)
        action.args = habitArgs(habitFromArgs(action.args))
      msg.status = 'local'
      msg.answer = ''
      msg.appCall = action
      msg.appHash = app.hash
      msg.tool = action.tool
      return
    }
    if (!availableTools(current).includes(action.name))
      throw Error('工作规划工具不可用，请检查应用是否已安装并授权。')
    msg.status = 'local'
    msg.tool = action.name
    msg.answer = ''
    switch (action.name) {
      case 'plan_find_tasks':
        msg.answer = findTasks(s.items.plan, action.args)
        break
      case 'plan_schedule_today':
        msg.draft = schedule(s.tasks, s.today, new Date(), s.habits)
        msg.snapshot = snapshot()
        msg.answer = msg.draft.length
          ? `每项预留 ${s.habits.duration} 分钟，避开已有的固定日程。`
          : '今天没有需要安排的任务，或工作时段内已没有空闲时间。'
        break
      default:
        msg.change = proposeChange(s.items.plan, action, app.hash)
    }
    if (msg.change || msg.draft?.length) msg.appHash = app.hash
  }
  async function send(chat: Session, scheduleLocal = false, confirmed = false) {
    if (chat.running) return
    const app = sidebar.value
    if (s.activeApp && (!app || chat !== selected.value)) return
    if (scheduleLocal && !canSchedule.value) return
    const useTools = chat.tools && tools.value.length > 0
    const plan = useTools && app?.builtin && app.id === 'plan'
    const input = scheduleLocal ? '帮我安排今天的工作' : chat.text.trim()
    if (!input) return
    const c = s.connections.find((row) => row.id === chat.connection)
    const files = scheduleLocal ? [] : chat.files.map((f) => ({ ...f }))
    chat.warning = ''
    let fallback: PlanAction | undefined
    try {
      if (scheduleLocal) fallback = { name: 'plan_schedule_today', args: {} }
      else if (plan && !files.length) fallback = localPlan(input, dayKey())
    } catch (e) {
      chat.warning = errorText(e)
      return
    }
    if (!c && (!fallback || files.length)) {
      chat.warning = chat.connection
        ? '原连接已失效，请新建对话并选择提供商。'
        : canSchedule.value ? '请先选择模型连接，或使用本地排程。' : '请先选择模型连接。'
      return
    }
    if (files.some(f => f.image) && c?.kind !== 'api') {
      chat.warning = '引用图片需要支持图片输入的第三方 API，请更换连接或移除图片。'
      return
    }
    if (files.length && c && !consent.has(c.id)) {
      if (!confirmed) {
        chat.warning = 'confirm'
        return
      }
      consent.add(c.id)
    }
    const local = scheduleLocal || (!files.length && c?.kind !== 'api' && fallback)
    const history = chat.messages
      .filter((m) => m.status === 'chat')
      .slice(-12)
      .map(({ ask, answer }) => ({ ask, answer }))
    const id = crypto.randomUUID()
    chat.running = id
    const msg = reactive<Message>({ ask: input, answer: '', time: Date.now(), status: 'pending', files })
    if (!local && chat.model) msg.model = chat.model
    chat.messages.push(msg)
    chat.updated = msg.time
    chat.title ||= input.slice(0, 32)
    if (!scheduleLocal) {
      chat.text = ''
      chat.files = files.filter((f) => f.pinned).map(f => ({ ...f }))
    }
    list.value = [chat, ...list.value.filter((row) => row !== chat)]
    try {
      if (page.value === chat) localStorage.setItem(scope(), chat.id)
      await save(chat)
      if (msg.status === 'stopped') return
      if (local && fallback) return prepare(msg, fallback, app)
      const turn: Turn = {
        id,
        thread: chat.id,
        model: chat.model,
        input,
        active: app?.id ?? 'bot',
        appHash: app?.hash,
        instructions: s.instructionsFor(chat.connection),
        history,
        files,
        tools: useTools,
      }
      const reply: AssistantReply & { model?: string } = await call('assistant', chat.connection, plain(turn))
      if (chat.running !== id || msg.status !== 'pending') return
      if (reply.model) msg.model = reply.model
      if ('action' in reply) return prepare(msg, reply.action, app)
      if (fallback) return prepare(msg, fallback, app)
      if (
        /记下了|已(?:经)?(?:为你|帮你|为您)?(?:记下|添加|创建|安排|保存|更新|修改|记录|设置|写入|加入|登记)/.test(
          reply.text
        )
      ) {
        msg.status = 'local'
        msg.answer = plan ? '模型没有调用工具，工作规划未更改。请说明任务标题、日期和时间。' : '模型没有调用工具，未执行应用操作。'
      } else {
        msg.status = 'chat'
        msg.answer = reply.text
      }
    } catch (e) {
      if (msg.status !== 'stopped') {
        msg.status = 'error'
        msg.error = errorText(e)
        msg.answer = [msg.answer, msg.error].filter(Boolean).join('\n')
        if (!scheduleLocal && !chat.text) {
          chat.text = input
          chat.files = files
        }
      }
    } finally {
      chat.running = ''
      await save(chat)
    }
  }
  function stop(chat: Session) {
    const msg = chat.messages.at(-1)
    if (!chat.running || msg?.status !== 'pending') return
    msg.status = 'stopped'
    return call('stopChat', chat.running)
  }
  function cancel(chat: Session, msg: Message, answer: string) {
    msg.change = msg.draft = undefined
    msg.appCall = msg.appHash = undefined
    msg.answer = answer
    return save(chat)
  }
  async function confirm(chat: Session, msg: Message) {
    const app = sidebar.value
    if (chat.running || !app || app.id !== chat.app || app.hash !== msg.appHash) return
    if (!msg.appCall && !msg.change && !msg.draft?.length) return
    chat.running = 'saving'
    msg.error = ''
    try {
      if (msg.appCall) {
        const action = msg.appCall
        msg.appCall = undefined
        msg.appHash = undefined
        msg.answer = '正在等待应用返回结果…'
        try {
          msg.answer = await call('confirmAppTool', app.id, app.hash, plain(action))
        } catch (error) {
          msg.status = 'error'
          msg.answer = errorText(error)
        }
      } else if (msg.change) {
        const fields = taskFields(msg.change.fields)
        s.items.plan = await call('confirmTask', plain({ ...msg.change, fields }))
        s.date = msg.date = fields.date
        msg.answer =
          (msg.change.original ? '已在工作规划中修改' : '已添加到工作规划') + '\n' + taskLabel(fields)
        msg.change = undefined
      } else if (msg.draft) {
        if (snapshot() !== msg.snapshot || !availableTools(s.find('plan')).includes('plan_schedule_today'))
          return cancel(chat, msg, '任务已变化，请重新生成。')
        const change = { hash: s.find('plan')?.hash, day: s.today, before: s.items.plan, draft: msg.draft }
        s.items.plan = await call('confirmSchedule', plain(change))
        s.date = msg.date = s.today
        msg.answer = '已在工作规划中更新 ' + change.draft.length + ' 项任务的时间。'
        msg.draft = undefined
      }
      msg.appHash = undefined
      await save(chat)
    } catch (e) {
      msg.error = errorText(e)
    } finally {
      chat.running = ''
    }
  }
  return {
    fileSearch,
    updateFile,
    fileQuery,
    pendingPicker,
    list,
    loaded,
    page,
    selected,
    tools,
    canSchedule,
    connection,
    reveal,
    load,
    enter,
    start,
    save,
    remove,
    send,
    stop,
    confirm,
    cancel,
    selectModel,
    modelLabel,
    catalog,
  }
})
