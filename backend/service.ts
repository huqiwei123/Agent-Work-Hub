import { watch } from 'chokidar'
import { dayKey } from '../packages/shared/model'
import { Workspace } from './workspace'
import { join } from 'node:path'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
const port = process.parentPort
let ws: Workspace
let timer: NodeJS.Timeout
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
    case 'planTools':
      return ws.planTools()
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
port.on('message', ({ data: { seq, action, args } }) => {
  try {
    port.postMessage({ seq, data: handle(action, args) })
  } catch (error) {
    port.postMessage({ seq, error: (error as Error).message })
  }
})
