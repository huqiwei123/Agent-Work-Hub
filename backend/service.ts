import { watch } from 'chokidar'
import { dayKey } from '../packages/shared/model'
import { AgentData } from './agentData'
import { FileCenter } from './fileCenter'
import { cliChat, cliModels, codexPrograms, detect } from './agentCli'
import { chat } from './assistant'
import { readCliProposal } from './appTools'
import { createHabitTool } from '../packages/shared/routineDraft'
import { createHash } from 'node:crypto'
import { endpoint, forTurn, type Connection, type Turn } from '../packages/shared/agent'
import { Workshop } from './workshop'
import { developApplication } from './workshopAgent'
import { Workspace } from './workspace'
import { checkFromWidget, widgetSummary } from './widgetSummary'
import { join } from 'node:path'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
const port = process.parentPort
let ws: Workspace
let studio: Workshop
let timer: NodeJS.Timeout
let agent: AgentData
let library: FileCenter
let cliFolder: string
const runs = new Map<string, AbortController>()

async function reply(c: Connection, text: string, turn?: Turn, testing = false, instructions = turn?.instructions) {
  const id = turn?.id ?? crypto.randomUUID()
  const controller = new AbortController()
  runs.set(id, controller)
  const emit = (chunk: string) => {
    if (turn && !controller.signal.aborted) port.postMessage({ event: 'delta', data: { id, chunk } })
  }
  try {
    const tools = turn ? ws.assistantTools(turn.active, turn.appHash) : []
    const { text: prompt, images } = turn
      ? await library.attach(text, turn.files, c.kind === 'api')
      : { text, images: [] }
    controller.signal.throwIfAborted()
    if (c.kind === 'api') {
      const result = await chat({ ...c, url: endpoint(c) }, prompt, instructions, turn ? {
        active: turn.active, tools: turn.tools ? tools : [], history: turn.history, images,
        signal: controller.signal, delta: emit,
      } : undefined)
      if (turn) return { ...result, model: c.model }
      if ('text' in result) return testing ? {} : result.text
      throw Error('此请求不支持工具调用')
    }
    const key = 'thread:' + turn?.thread
    const proposal = turn?.tools && turn.active === 'routine' && ws.app(turn.active).info.builtin
      ? tools.find(t => typeof t !== 'string' && t.name === createHabitTool) : undefined
    const habit = typeof proposal === 'object' ? proposal : undefined
    const signature = createHash('sha256').update(JSON.stringify([c.id, turn?.instructions, ...(habit ? [habit] : [])])).digest('hex')
    const saved = turn && JSON.parse(agent.get(key) || 'null')
    const session = saved?.signature === signature ? saved.id : undefined
    const mode = habit
      ? '当前是习惯打卡侧栏。你不能执行操作或声称已创建。普通问题用文字回答。创建习惯时只返回一个 JSON 对象，不加代码块，唯一键为 ' +
        habit.name + '，值为以下规范的参数对象，交给用户预览确认。\n' + JSON.stringify(habit)
      : '仅提供文字回复，不能执行任务。'
    const input = turn ? [turn.instructions, '本地日期：' + dayKey() + '。' + mode, prompt].join('\n') : [instructions, prompt].filter(Boolean).join('\n')
    const result = await cliChat(c, input, cliFolder, session,
      AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]), habit ? () => {} : emit)
    controller.signal.throwIfAborted()
    if (testing) return { model: result.model }
    if (!turn) return result.text
    agent.set(key, JSON.stringify({ signature, id: result.session }))
    const action = habit && readCliProposal(result.text, habit)
    if (action) return { action, model: result.model }
    return { text: result.text, model: result.model }
  } finally {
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
    case 'files':
      return library.list()
    case 'fileInfo':
      return library.info(id)
    case 'uploadFiles':
      return library.upload(id)
    case 'renameFile':
      return library.rename(id, data)
    case 'deleteFile':
      return library.delete(id)
    case 'saveFileAs':
      return library.saveAs(id, data)
    case 'previewFile':
      return library.preview(id)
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
    case 'testConnection':
      return reply(id, '连接测试，请回复 OK。', undefined, true)
    case 'assistant':
      return reply(forTurn(id, data.model), data.input, data)
    case 'model':
      return reply(id, data, undefined, false, extra)
    case 'stopChat':
      return runs.get(id)?.abort()
    case 'cancelAll':
      for (const controller of runs.values()) controller.abort()
      return
    case 'scan':
      return ws.scan()
    case 'workshopTurn': {
      const controller = new AbortController()
      const key = data.id
      runs.set(key, controller)
      return developApplication(studio, library, cliFolder, id, data, controller.signal, event => {
        if (!controller.signal.aborted) port.postMessage({ event: 'workshop', data: { id: key, ...event } })
      }).finally(() => runs.delete(key))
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
      return widgetSummary(ws, id, data)
    case 'widgetCheck':
      return checkFromWidget(ws, id, data, extra)
    case 'notebookBoards':
      return ws.notebookBoards(id)
    case 'get':
      return ws.storage(id, false)
    case 'addImage':
      return ws.addImage(id, data)
    case 'getImage':
      return ws.getImage(id, data)
    case 'put':
      return ws.storage(id, true, data)
    case 'confirmAppTool':
      return ws.confirmAppTool(id, data, extra)
    case 'confirmTask':
      return ws.confirmTask(id)
    case 'confirmSchedule':
      return ws.confirmSchedule(id)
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
port.on('message', async ({ data: { seq, action, args } }) => {
  try {
    port.postMessage({ seq, data: await handle(action, args) })
  } catch (error) {
    port.postMessage({ seq, error: (error as Error).message })
  }
})
