import { watch } from 'chokidar'
import { dayKey } from '../packages/shared/model'
import { Workspace } from './workspace'
import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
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
    case 'toggle':
      return ws.enable(id, data, extra)
    case 'bundle':
      return ws.app(id)
    case 'get':
      return ws.storage(id, false)
    case 'put':
      return ws.storage(id, true, data)
    case 'settings':
      return ws.settings(id)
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
        permissions: ['storage.read', 'storage.write'],
      }
      const template = ws.bundles.get('habit')
      if (!template?.info.builtin) throw Error('清单模板不可用')
      mkdirSync(dir)
      const defaults = (Array.isArray(data) ? data : [])
        .slice(0, 30)
        .map((t) => ({ title: String(t).slice(0, 120), date: dayKey(), id: crypto.randomUUID() }))
      // The model only supplies JSON data. Executable code always comes from the bundled template.
      writeFileSync(
        join(dir, 'main.js'),
        'globalThis.initialChecklist=' + JSON.stringify(defaults) + ';\n' + template.js.toString('utf8')
      )
      writeFileSync(join(dir, 'styles.css'), template.css)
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
