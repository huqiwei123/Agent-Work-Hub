import { app, BrowserWindow, screen, dialog, ipcMain, protocol, shell, utilityProcess } from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { AppViews } from './views'

protocol.registerSchemesAsPrivileged([
  { scheme: 'awh', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const testRoot = process.env.AWH_TEST_ROOT
if (testRoot && !app.isPackaged) app.setPath('userData', testRoot)
const device = app.getPath('userData')
const current = join(device, 'workspace.txt')
const builtin = join(
  app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'build'),
  'builtin-apps'
)
async function choose() {
  const result = await dialog.showOpenDialog({
    title: '选择 AWH 工作空间',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (!result.canceled) {
    writeFileSync(current, result.filePaths[0])
    app.relaunch()
    app.quit()
  }
}
async function chat(config: { url: string; model: string; key: string }, text: string) {
  const url = new URL(config.url)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  )
    throw Error('请使用 HTTPS 或本机地址')
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    headers: {
      'Content-Type': 'application/json',
      ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: 'user', content: text }],
      stream: false,
    }),
  })
  if (!response.ok) throw Error('模型请求失败 ' + response.status)
  const message = ((await response.json()) as any).choices?.[0]?.message?.content
  if (typeof message !== 'string') throw Error('模型返回的内容格式不正确')
  return message
}
async function start() {
  const root =
    testRoot && !app.isPackaged
      ? testRoot
      : existsSync(current)
        ? readFileSync(current, 'utf8')
        : join(app.getPath('documents'), 'AWH Workspace')
  mkdirSync(root, { recursive: true })
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(width, 1440),
    height: Math.min(height, 932),
    minWidth: Math.min(width, 980),
    minHeight: Math.min(height, 660),
    frame: false,
    backgroundColor: '#ffffff',
    show: false,
    icon: join(app.getAppPath(), 'out/renderer/icon.png'),
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  const service = utilityProcess.fork(join(import.meta.dirname, 'service.js'))
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  let seq = 0,
    dead = false
  function request(action: string, ...args: any[]): Promise<any> {
    return new Promise((resolve, reject) => {
      if (dead) return reject(Error('本地服务已退出，请重启软件'))
      pending.set(++seq, { resolve, reject })
      service.postMessage({ seq, action, args })
    })
  }
  function emit(type: string, payload: any) {
    if (!win.isDestroyed()) win.webContents.send('event', { type, payload })
  }
  const views = new AppViews(win, request, emit)
  service.on('message', ({ seq, data, event, error }) => {
    if (event) {
      if (event === 'catalog') views.sync(data.apps)
      emit(event, data)
      return
    }
    const cb = pending.get(seq)
    pending.delete(seq)
    if (error) cb?.reject(Error(error))
    else cb?.resolve(data)
  })
  service.on('exit', () => {
    dead = true
    for (const cb of pending.values()) cb.reject(Error('本地服务已退出'))
    pending.clear()
    emit('error', '本地服务已退出，请重启软件')
  })
  win.on('close', () => {
    for (const key of views.entries.keys()) views.close(key)
    service.kill()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  await request('init', root, builtin, device)
  ipcMain.handle('host', async (e, action, ...args) => {
    if (e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame)
      throw Error('无权访问')
    const [id, data, value] = args
    switch (action) {
      case 'min':
        win.minimize()
        return
      case 'max':
        win.isMaximized() ? win.unmaximize() : win.maximize()
        return
      case 'quit':
        win.close()
        return
      case 'choose':
        return choose()
      case 'folder':
        return shell.openPath(id === 'apps' ? join(root, '.awh', 'apps') : root)
      case 'name':
        return process.env.USERNAME || '我'
      case 'open':
        return views.open(id)
      case 'place':
        return views.place(id, data)
      case 'close':
        return views.close(id)
      case 'tell':
        return views.tell(id, data, value)
      case 'model':
        return chat(id, data)
      case 'settings':
      case 'get':
        return request(action, ...args)
      case 'put': {
        await request('put', id, data)
        views.tell(id, 'refresh', data)
        return
      }
      case 'scan':
      case 'create':
      case 'toggle': {
        const catalog = await request(action, ...args)
        views.sync(catalog.apps)
        return catalog
      }
      default:
        throw Error('不支持的操作')
    }
  })
  win.once('ready-to-show', () => win.show())
  if (process.env.ELECTRON_RENDERER_URL && !app.isPackaged)
    await win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await win.loadFile(join(app.getAppPath(), 'out/renderer/index.html'))
}
app.on('window-all-closed', () => app.quit())
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    win?.restore()
    win?.focus()
  })
  app
    .whenReady()
    .then(start)
    .catch(async (e) => {
      console.error(e)
      const answer = await dialog.showMessageBox({
        type: 'error',
        message: '无法打开 AWH',
        detail: String(e),
        buttons: ['选择其他工作空间', '退出'],
      })
      if (answer.response === 0) await choose()
      app.quit()
    })
}
