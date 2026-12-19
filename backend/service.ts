import { watch } from 'chokidar'
import { dayKey } from '../packages/shared/model'
import { AgentData } from './agentData'
import { cliChat, cliModels, codexPrograms, detect } from './agentCli'
import { chat } from './assistant'
import { createHash } from 'node:crypto'
import { endpoint, forTurn, type Connection, type Turn } from '../packages/shared/agent'
import { Workspace } from './workspace'
import { join } from 'node:path'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
const port = process.parentPort
let ws: Workspace
let timer: NodeJS.Timeout
let agent: AgentData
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
    const prompt = turn ? agent.attach(text, turn.files) : text
    if (c.kind === 'api') {
      const result = await chat({ ...c, url: endpoint(c) }, prompt, instructions, turn ? {
        active: turn.active, tools: turn.tools ? tools : [], history: turn.history,
        signal: controller.signal, delta: emit,
      } : undefined)
      if (turn) return { ...result, model: c.model }
      if ('text' in result) return testing ? {} : result.text
      throw Error('此请求不支持工具调用')
    }
    const key = 'thread:' + turn?.thread
    const signature = createHash('sha256').update(JSON.stringify([c.id, turn?.instructions])).digest('hex')
    const saved = turn && JSON.parse(agent.get(key) || 'null')
    const session = saved?.signature === signature ? saved.id : undefined
    const input = turn ? [turn.instructions, '本地日期：' + dayKey() + '。仅提供文字回复，不能执行任务。', prompt].join('\n') : [instructions, prompt].filter(Boolean).join('\n')
    const result = await cliChat(c, input, cliFolder, session,
      AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]), emit)
    controller.signal.throwIfAborted()
    if (testing) return { model: result.model }
    if (!turn) return result.text
    agent.set(key, JSON.stringify({ signature, id: result.session }))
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
      agent = new AgentData(ws.historyPath(), extra, id)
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
    case 'bind':
      return agent.bind(id)
    case 'files':
      return agent.files()
    case 'previewFile':
      return agent.preview(id)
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
    case 'importApp':
      return ws.importApp(id)
    case 'toggle':
      return ws.enable(id, data, extra, args[3])
    case 'removeApp':
      return ws.removeApp(id, data, extra, args[3])
    case 'bundle':
      return ws.app(id)
    case 'get':
      return ws.storage(id, false)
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
