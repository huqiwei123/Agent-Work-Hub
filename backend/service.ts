import { mentions, pagePrompt, type AssistantPages } from '../packages/shared/collaboration'
import { collaborate } from './collaboration'
import { cliHistory, historyKey } from './chatHistory'
import { activityCalls } from '../packages/shared/chatHistory'
import { watch } from 'chokidar'
import { dayKey } from '../packages/shared/model'
import { feedId } from '../packages/shared/feed'
import { Github } from './githubSync'
import { SyncData } from './syncData'
import { WorkspaceSync } from './sync'
import { AgentData } from './agentData'
import { appendAttachments, FileCenter } from './fileCenter'
import { cliChat, cliModels, cliSkills, codexPrograms, detect } from './agentCli'
import { chat, planInstructions, toolsForTurn } from './assistant'
import { codexOutput, generateNotebookImage, inlineImage } from './coverImage'
import { ChatImages } from './chatImages'
import { bindNotePictures } from '../apps/notebook/noteMarkdown'
import { layoutInstruction, packLayout, presentReply } from '../packages/shared/chatLayout'
import type { AssistantReply } from '../packages/shared/planActions'
import { readSource } from './publicSource'
import { planReply } from './planDraft'
import { finishSteps, recordStep, type ChatEvent, type ChatStep, type Report } from '../packages/shared/chatActivity'
import { readingInput } from './readerContext'
import { appInstructions, readCliProposal } from './appTools'
import { createHash } from 'node:crypto'
import { contextLimit, endpoint, forTurn, type Connection, type Turn } from '../packages/shared/agent'
import { Workshop } from './workshop'
import { developApplication } from './workshopAgent'
import { Workspace } from './workspace'
import { exportAppData, importAppData, previewAppData } from './appBackup'
import { checkFromWidget, widgetSummary } from './widgetSummary'
import { join } from 'node:path'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
const port = process.parentPort
let ws: Workspace
let studio: Workshop
let timer: NodeJS.Timeout
let agent: AgentData
let library: FileCenter
let sync: WorkspaceSync
let cliFolder: string
const runs = new Map<string, AbortController>()
const steering = new Map<string, (next: string, input: string) => Promise<boolean>>()

// IPC replies can overtake queued renderer events. Return the complete timeline with the answer too.
function chatStream(id: string, signal: AbortSignal, channel: 'delta' | 'workshop', building = false) {
  const steps: ChatStep[] = []
  let offset = 0
  function send({ event, chunk, stage }: { event?: ChatEvent; chunk?: string; stage?: string }) {
    if (signal.aborted) return
    const last = steps.at(-1)
    if (chunk && last?.type === 'thought' && last.seconds === undefined) event = { type: 'end' }
    if (event) recordStep(steps, event, offset)
    if (chunk && !building) offset += chunk.length
    port.postMessage({ event: channel, data: { id, chunk, stage, steps: event && steps } })
  }
  function redirect(next: string) {
    id = next
    steps.length = offset = 0
    send({ event: { type: 'thinking' } })
  }
  return { steps, send, redirect }
}

async function reply(c: Connection, text: string, options: {
  turn?: Turn; testing?: boolean; instructions?: string; articleId?: string; feedHash?: string
  pages?: AssistantPages
  attachments?: Turn['attachments']; files?: Turn['files']; feedRequest?: string; feedQuestion?: string; feedHistory?: Turn['history']
} = {}) {
  const { turn, testing, articleId, feedHash } = options
  if (!testing) c = agent.tokens.track(c, turn?.active === 'bot' ? 'chat' : turn || feedHash ? 'app' : 'other')
  const id = articleId ?? turn?.id ?? options.feedRequest ?? crypto.randomUUID()
  const controller = new AbortController()
  const { steps, send, redirect } = chatStream(id, controller.signal, 'delta')
  runs.set(id, controller)
  try {
    const { prompt: appPrompt, tools: available } = ws.assistantContext(
      turn?.active ?? (feedHash ? feedId : 'bot'), turn?.appHash ?? feedHash
    )
    const requested = turn?.requestedTool
    const appRole = (turn || feedHash) && !requested && turn?.active !== 'notebook'
      ? [appPrompt, layoutInstruction].filter(Boolean).join('\n') : appPrompt
    const tools = toolsForTurn(available, requested)
    const role = requested ? appRole + '\n用户已指定本轮使用 ' + requested +
      '。按该工具的协议处理，不得改用其他工具。缺少必要信息时先追问，不得猜测或声称已执行。' : appRole
    const planMode = turn?.active === 'plan' && tools.length ? planInstructions(tools) : ''
    const now = new Date()
    const today = dayKey(now)
    const planContext = planMode && '当前本地时间为' + now.toTimeString().slice(0, 5) + '。' + planMode
    // Stream ordinary replies, but keep a structured rewrite private until it is validated.
    let structured: boolean | undefined
    const report: Report | undefined = turn || options.feedRequest ? event => send({ event }) : undefined
    const emit = (chunk: string) => {
      if (!report || controller.signal.aborted) return
      if (tools.length) {
        if (structured === undefined && !chunk.trim()) return
        structured ??= chunk.trimStart().startsWith('{')
        if (structured) return
      }
      send({ chunk })
    }
    const notebook = turn?.active === 'notebook' && ws.app('notebook').info.builtin
    const browser = turn?.active === 'browser' && ws.app('browser').info.builtin
    const pdf = turn?.active === 'pdf' && ws.app('pdf').info.builtin
    const reading = pdf || browser || notebook || (turn?.active === 'reader' && ws.app('reader').info.builtin)
    const instructions = reading ? '' : turn?.instructions ?? options.instructions
    const skill = turn?.skill
    if (skill) {
      const marker = (c.kind === 'codex' ? '$' : '/') + skill
      if (reading || c.kind === 'api' || text.split(/\s/, 1)[0] !== marker)
        throw Error('技能引用已变化，请重新选择。')
      if (c.kind === 'claude') text = text.slice(marker.length).trimStart()
    }
    const attachments = turn?.attachments ?? options.attachments
    const files = turn?.files ?? options.files ?? []
    const temporary = !!turn?.temporary || !!options.feedRequest || !!requested || !!attachments?.length || !!files.length || pdf || notebook || browser || !!articleId?.startsWith('notebook:')
    const article = reading ? readingInput(turn) : undefined
    const content = turn || files.length
      ? await library.attach(text, files, c.kind === 'api', article)
      : { text, images: [] }
    const readingLength = article ? article.text.length - text.length : 0
    if (attachments?.length) appendAttachments(content, attachments, content.text.length - readingLength)
    const source = turn?.active ?? (feedHash ? feedId : 'bot')
    const prompt = pagePrompt(options.pages?.[source]) + content.text
    const { images } = content
    const presentation = (result: AssistantReply) => {
      if ('text' in result) return presentReply(result, images)
      const action = result.action
      if (notebook && 'tool' in action && typeof action.args.body === 'string' &&
          (action.tool === 'notebook_create' || action.tool === 'notebook_edit' &&
            (action.args.operation === 'append' || action.args.operation === 'insertAfter' || action.args.operation === 'rewrite')))
        return { ...result, noteLayout: packLayout(action.args.body, images) }
      return result
    }
    controller.signal.throwIfAborted()
    if (reading && turn.reading) {
      const count = turn.reading.sources?.length
      const scope = turn.reading.referenceScope
      const detail = browser ? '网页引用' : scope
        ? (scope === 'note' ? turn.reading.title + ' 和 ' : '') + count + ' 篇引用笔记'
        : count ? count + ' 篇笔记' : turn.reading.title
      report?.({ type: 'tool', id: 'reading', name: count && !scope ? 'Search' : 'Read', detail, state: 'done' })
    }
    for (const file of files)
      report?.({ type: 'tool', id: 'file:' + file.id, name: 'Read', detail: file.path, state: 'done' })
    if (attachments?.length)
      report?.({ type: 'tool', id: 'attachments', name: 'Read', detail: attachments.length + ' 个临时附件', state: 'done' })
    const key = 'thread:' + turn?.thread
    const protocol = planMode || (tools.length ? appInstructions(tools) : '')
    // A one-turn tool selection must not change the conversation's normal CLI role.
    const normalProtocol = !requested ? protocol : planMode ? planInstructions(available) : appInstructions(available)
    const signature = createHash('sha256').update(JSON.stringify([
      c.id, instructions, ...(appRole ? [turn?.active, turn?.appHash, appRole, normalProtocol, available] : []),
    ])).digest('hex')
    const question = turn?.input ?? options.feedQuestion ?? ''
    const history = turn?.history ?? options.feedHistory ?? []
    if (report && source !== 'bot' && question.includes('@')) {
      const routes = mentions(question, [...ws.bundles.values()].map(b => b.info), source, true)
      if (routes.length) {
        if (requested) throw Error('请分开发送当前应用的工具指令和跨应用协作请求。')
        const origin = ws.app(source).info
        const revision = origin.policyRevision
        const previous = turn?.previousNoteImage && !images.length && routes.some(r => r.app.builtin && r.app.id === 'notebook')
          ? inlineImage(turn.previousNoteImage) : undefined
        const result = await collaborate({
          connection: c, source: origin, routes, input: question, prompt, images, pages: options.pages,
          hasPreviousImage: !!previous,
          history, cwd: cliFolder, signal: controller.signal, report, skill,
          context: app => app.id === source ? ws.assistantContext(source, turn?.appHash ?? feedHash)
            : ws.assistantContext(app.id, app.hash, true),
        })
        const active = ws.app(source).info
        if (active.hash !== origin.hash || active.policyRevision !== revision)
          throw Error('发起协作的应用或助手设置已变化，请重新提问。')
        // The next regular turn resumes from saved Q&A, never from the last guest's CLI role.
        // Resolve the local reference only after all agents have finished. In particular,
        // never serialize the original pixels into a later guest's prompt.
        for (const proposal of result.proposals)
          if (proposal.id === 'notebook' && 'tool' in proposal.action)
            bindNotePictures(proposal.action, previous ? [previous] : images)
        if (turn && !turn.temporary && !browser && c.kind !== 'api') agent.set(key, JSON.stringify({ signature }))
        return { ...result, ...presentReply(result, images), steps }
      }
    }
    report?.({ type: 'thinking' })
    if (c.kind === 'api') {
      const system = [role, instructions].filter(Boolean).join('\n')
      const result = await chat({ ...c, url: endpoint(c), fullArticle: !!articleId || reading }, prompt, system, turn ? {
        active: turn.active, tools, history: turn.history, images, planMode: planContext, today, requestedTool: requested,
        delta: emit, report,
      } : feedHash ? { active: feedId, tools: [], history, images, delta: emit, report } : undefined, controller.signal)
      if (planMode && 'text' in result && !result.images?.length)
        return { ...presentation(await planReply(result.text, tools, today, c, cliFolder, controller.signal, report)), steps, model: c.model }
      if (turn || options.feedRequest)
        return { ...presentation(result), model: c.model, steps }
      if ('text' in result) return testing ? {} : result.text
      throw Error('此请求不支持工具调用')
    }
    const saved = turn && !temporary && JSON.parse(agent.get(key) || 'null')
    // A CLI session containing a dropped file must never be resumed.
    const session = !temporary && saved?.signature === signature && saved.history === historyKey(history) ? saved.id : undefined
    const acceptImages = !!(turn || options.feedRequest)
    // A notebook proposal is a text response to AWH, not a request to run a CLI tool.
    const noteTools = notebook && tools.length > 0
    const cliRole = noteTools ? [
      role,
      '笔记工具由 AWH 按用户的审批设置执行。你只以纯文本 JSON 提交草稿，不调用 CLI 工具。正文内的换行需按 JSON 字符串规则转义。',
      protocol,
    ].join('\n') : role
    const mode = noteTools ? '请按笔记助手约定处理本轮请求。' :
      planContext || protocol || (acceptImages ? '可以回复文字或图片，不能执行其他任务。' : '仅提供文字回复，不能执行任务。')
    const input = [
      instructions, turn && '本地日期：' + today + '。' + mode,
      !session && cliHistory(history, contextLimit - (prompt.length - readingLength)), prompt,
    ].filter(Boolean).join('\n')
    let redirected = false
    const result = await cliChat({ ...c, report, acceptImages, onSteer: acceptImages ? steer => {
      steering.set(id, (next, correction) => steer(correction, () => {
        redirected = true
        structured = undefined
        redirect(next)
      }))
    } : undefined }, input, cliFolder, session,
      AbortSignal.any([controller.signal, AbortSignal.timeout(articleId || reading || acceptImages ? 600000 : 120000)]), emit, images, skill, cliRole, temporary)
    controller.signal.throwIfAborted()
    if (testing) return { model: result.model }
    if (!acceptImages) return result.text
    const pictures = new ChatImages()
    for (const image of result.pictures ?? [])
      pictures.add(await codexOutput({ thread: result.session, image }))
    if (noteTools) {
      const action = readCliProposal(result.text, tools)
      if (action) {
        bindNotePictures(action, images, pictures.images)
        return { ...presentation({ action }), steps, model: result.model }
      }
    }
    const reply = pictures.reply(result.text, images.length)
    if (!turn) return { ...presentReply(reply, images), steps }
    if (!browser && !turn.temporary) agent.set(key, JSON.stringify(temporary || redirected ? { signature } : {
      signature, id: result.session,
      history: historyKey([...history, { ask: turn.input, answer: reply.text, calls: activityCalls(steps) }]),
    }))
    if (notebook || pictures.images.length) return { ...presentation(reply), steps, model: result.model }
    if (planMode)
      return { ...presentation(await planReply(result.text, tools, today, c, cliFolder, controller.signal, report)), steps, model: result.model }
    const action = tools.length && readCliProposal(result.text, tools)
    if (action) return { action, steps, model: result.model }
    return { ...presentation(reply), steps, model: result.model }
  } finally {
    finishSteps(steps)
    steering.delete(id)
    runs.delete(id)
  }
}
function notify() {
  try {
    port.postMessage({ event: 'catalog', data: ws.scan() })
  } catch (e) {
    port.postMessage({ event: 'error', data: String(e) })
  }
}
function handle(action: string, args: any[]) {
  const [id, data, extra] = args
  switch (action) {
    case 'init': {
      ws = new Workspace(id, data, extra)
      studio = new Workshop(ws)
      agent = new AgentData(ws.historyPath(), extra, id)
      library = new FileCenter(id, extra)
      sync = new WorkspaceSync(new SyncData(ws, agent, library), extra, (event, data) => port.postMessage({ event, data }))
      cliFolder = join(extra, 'agent-runtime')
      watch(ws.appsDir, {
        ignoreInitial: true,
        depth: 1,
        followSymlinks: false,
        awaitWriteFinish: { stabilityThreshold: 450, pollInterval: 100 },
      })
        .on('all', () => {
          clearTimeout(timer)
          timer = setTimeout(notify, 160)
        })
        .on('error', (e) => port.postMessage({ event: 'error', data: String(e) }))
      return ws.scan()
    }
    case 'syncConnect':
      return new Github(id.repo, id.token).connect(id.create, id.secret)
    case 'syncSetup':
      return sync.setup(id, data)
    case 'syncConfigure':
      return sync.configure(id, data, extra)
    case 'syncGuard':
      return sync.views(id)
    case 'syncWake':
      return sync.wake()
    case 'syncModels':
      sync.data.models = id
      if (data) {
        const templates = ws.settings().syncModels
        if (Array.isArray(templates) && templates.some(row => row.id === data))
          ws.settings({ syncModels: templates.filter(row => row.id !== data) })
        sync.dirty()
      }
      return
    case 'syncPrefs':
      sync.data.prefs = id
      if (data && sync.state.options.appearance) sync.dirty()
      return
    case 'syncStatus':
      return sync.status()
    case 'syncPreview':
      return sync.preview(id)
    case 'syncRun':
      return sync.run(id, data)
    case 'syncPull':
      return sync.pull()
    case 'syncRestoreApps':
      return sync.restoreApps(id)
    case 'syncRestore':
      return sync.restore(id)
    case 'syncPackage':
      return sync.importPackage(id)
    case 'files':
      return library.list()
    case 'libraryFolders':
      return library.directories()
    case 'saveLibraryFolder':
      return library.saveDirectory(id, data, extra)
    case 'removeLibraryFolder':
      return library.removeDirectory(id)
    case 'moveLibraryFile':
      return library.moveFile(id, data)
    case 'linkFolder':
      return library.folders.link(id)
    case 'unlinkFolder':
      return library.folders.unlink(id)
    case 'linkedFiles':
      return library.folders.list(id === 'open')
    case 'noteMedia':
      return library.mediaChunk(id, data)
    case 'libraryVideo':
      return library.videoInfo(id)
    case 'libraryVideoChunk':
      return library.videoChunk(id, data, extra)
    case 'fileInfo':
      return library.info(id)
    case 'readChatImage':
      return readSource(id, AbortSignal.timeout(30000), undefined, 'ideas').then(inlineImage)
    case 'readChatFile':
      return library.readChatFile(id)
    case 'uploadFiles':
      return library.upload(id, data)
    case 'renameFile':
      return library.rename(id, data)
    case 'deleteFile':
      return library.delete(id)
    case 'saveFileAs':
      return library.saveAs(id, data)
    case 'officeFile':
      return library.office(id, data)
    case 'pdfFile':
      return library.pdf(id)
    case 'viewFile':
      return library.view(id)
    case 'previewFile':
      return library.preview(id)
    case 'tokenUsage':
      return agent.tokens.report()
    case 'history':
      return agent.history()
    case 'saveChat':
      return agent.save(id)
    case 'deleteChat':
      return agent.remove(id)
    case 'detect':
      return detect(id, data)
    case 'codexPrograms':
      return codexPrograms(id)
    case 'cliModels':
      return cliModels(id, data, cliFolder, AbortSignal.timeout(30000))
    case 'cliSkills':
      return cliSkills(id, data, cliFolder, AbortSignal.timeout(30000))
    case 'testConnection':
      return reply(id, '连接测试，请回复 OK。', { testing: true })
    case 'assistant':
      agent.checkConnection(data.thread, id.id)
      return reply(forTurn(id, data.model, data.effort, data.fast), data.input, { turn: data, pages: extra })
    case 'feedChat':
      return reply(forTurn(id, data.model, data.effort, data.fast), data.input, {
        feedHash: extra, feedRequest: data.id, feedQuestion: data.question, feedHistory: data.history, attachments: args[3], files: data.files, pages: args[4],
      })
    case 'model':
      return reply(id, data, { instructions: extra, articleId: args[3] })
    case 'notebookImage': {
      const requestId = args[3]
      const controller = new AbortController()
      runs.set(requestId, controller)
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600000)])
      return generateNotebookImage(agent.tokens.track(id, 'other'), data, extra, cliFolder, signal, args[4] === true)
        .finally(() => runs.delete(requestId))
    }
    case 'steerChat':
      return steering.get(id)?.(data, extra) ?? false
    case 'stopChat':
      return runs.get(id)?.abort()
    case 'cancelAll':
      for (const controller of runs.values()) controller.abort()
      return
    case 'scan':
      return ws.scan()
    case 'exportAppData':
      return exportAppData(ws, id, data)
    case 'previewAppData':
      return previewAppData(ws, id)
    case 'importAppData':
      return importAppData(ws, id, data, extra)
    case 'workshopTurn': {
      const controller = new AbortController()
      const key = data.id
      runs.set(key, controller)
      const { steps, send } = chatStream(key, controller.signal, 'workshop', data.phase === 'build')
      return developApplication(studio, library, cliFolder, agent.tokens.track(id, 'workshop'), data, controller.signal, send)
        .then(result => ({ ...result, steps }))
        .finally(() => {
          finishSteps(steps)
          runs.delete(key)
        })
    }
    case 'workshopSource':
      return studio.source(id)
    case 'workshopHistory':
      return studio.history(id)
    case 'workshopPrevious':
      return studio.previous(id)
    case 'workshopPublish':
      return studio.publish(id, data, extra)
    case 'workshopRestore':
      return studio.restore(id, data)
    case 'saveAssistant':
      return ws.saveAssistant(id, data, extra, args[3])
    case 'localOptions':
      return ws.localOptions(id, data, extra)
    case 'importApp':
      return ws.importApp(id)
    case 'toggle':
      return ws.enable(id, data, extra, args[3])
    case 'removeApp':
      return ws.removeApp(id, data, extra, args[3])
    case 'bundle':
      return ws.app(id)
    case 'widgetSummary':
      return widgetSummary(ws, id, data, undefined, extra)
    case 'widgetCheck':
      return checkFromWidget(ws, id, data, extra)
    case 'notebookBoards':
      return ws.notebookBoards(id)
    case 'get':
      return ws.storage(id, false)
    case 'importVideo':
      return ws.importVideo(id, data, extra)
    case 'videoChunk':
      return ws.videoChunk(id, data, extra, args[3])
    case 'addImage':
      return ws.addImage(id, data)
    case 'getImage':
      return ws.getImage(id, data)
    case 'put':
      return ws.storage(id, true, data)
    case 'confirmAppTool':
      ws.checkExecution(id, extra.tool, extra.tool, args[3] === true, args[4])
      if (args[6]) ws.checkExecution(id, 'notebook_create', 'notebook_create', true, args[4])
      return ws.confirmAppTool(id, data, extra, args[3] === true, args[5])
    case 'confirmTask':
    case 'confirmSchedule': {
      const tool = action === 'confirmSchedule' ? 'plan_schedule_today' : id.tasks ? 'plan_create_tasks' :
        id.operation?.name ?? (id.original ? 'plan_update_task' : 'plan_create_task')
      ws.checkExecution('plan', data?.requested ?? tool, tool, !!data?.delegated, data?.auto)
      return action === 'confirmTask' ? ws.confirmTask(id, !!data?.delegated) : ws.confirmSchedule(id, !!data?.delegated)
    }
    case 'settings':
      return ws.settings(id)
    case 'widgets':
      return id === undefined ? ws.widgetLayout() : ws.widgets(id, data)
    case 'create': {
      if (typeof id !== 'string' || !id.trim() || id.length > 35) throw Error('请输入应用名称')
      const key = 'my-' + crypto.randomUUID().slice(0, 8)
      const dir = join(ws.appsDir, key)
      const manifest = {
        id: key,
        name: id,
        description: '自定义清单 · ' + id,
        version: '1.0.0',
        apiVersion: 1,
        entry: 'main.js',
        cardBackground: { light: 'card.webp' },
        permissions: ['storage.read', 'storage.write'],
      }
      const template = join(ws.builtin, '..', 'templates', 'checklist')
      mkdirSync(dir)
      const defaults = (Array.isArray(data) ? data : [])
        .slice(0, 30)
        .map((t) => ({ title: String(t).slice(0, 120), date: dayKey(), id: crypto.randomUUID() }))
      // Starter rows belong to the workspace data, not the retained application files.
      copyFileSync(join(template, 'main.js'), join(dir, 'main.js'))
      copyFileSync(join(template, 'styles.css'), join(dir, 'styles.css'))
      copyFileSync(join(template, 'card.webp'), join(dir, 'card.webp'))
      ws.initializeChecklist(key, defaults)
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
      return ws.scan()
    }
    default:
      throw Error('无效操作')
  }
}
const mutations = new Set(['put', 'confirmAppTool', 'confirmTask', 'confirmSchedule', 'widgetCheck', 'saveChat',
  'deleteChat', 'uploadFiles', 'renameFile', 'deleteFile', 'importAppData', 'toggle', 'removeApp', 'importApp',
  'create', 'workshopPublish', 'workshopRestore'])
port.on('message', async ({ data: { seq, action, args } }) => {
  try {
    const data = await handle(action, args)
    const playback = action === 'put' && args[0] === 'video-player' && ws.bundles.get(args[0])?.info.builtin
    if ((mutations.has(action) && !playback) || (['settings', 'widgets'].includes(action) && args[0] !== undefined) ||
        (action === 'localOptions' && args[2] !== undefined)) sync.dirty()
    port.postMessage({ seq, data })
  } catch (error) {
    port.postMessage({ seq, error: (error as Error).message })
  }
})
