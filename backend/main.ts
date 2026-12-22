import {
  app,
  BrowserWindow,
  screen,
  dialog,
  ipcMain,
  protocol,
  shell,
  nativeTheme,
  utilityProcess,
} from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { AppInfo } from '../packages/shared/model'
import { FeedAccess } from './feedAccess'
import { feedId, isFeed } from '../packages/shared/feed'
import { WorkshopPreview } from './workshopPreview'
import { AppViews } from './views'
import { Connections } from './connections'

protocol.registerSchemesAsPrivileged([
  { scheme: 'awh', privileges: { standard: true, secure: true, supportFetchAPI: true } },
])
const testRoot = process.env.AWH_TEST_ROOT
const devURL = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
if (testRoot && !app.isPackaged) app.setPath('userData', testRoot)
else if (devURL) {
  const profile = join(app.getPath('appData'), 'AWH Development')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
}
const device = app.getPath('userData')
const current = join(device, 'workspace.txt')
const builtin = join(
  app.isPackaged ? process.resourcesPath : join(app.getAppPath(), devURL ? 'build/dev' : 'build'),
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
async function start() {
  const root =
    testRoot && !app.isPackaged
      ? testRoot
      : existsSync(current)
        ? readFileSync(current, 'utf8')
        : join(app.getPath('documents'), devURL ? 'AWH Dev Workspace' : 'AWH Workspace')
  mkdirSync(root, { recursive: true })
  const icon = join(app.getAppPath(), devURL ? 'frontend/public/icon.png' : 'out/renderer/icon.png')
  if (!app.isPackaged) app.dock?.setIcon(icon)
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(width, 1440),
    height: Math.min(height, 932),
    minWidth: Math.min(width, 980),
    minHeight: Math.min(height, 660),
    frame: false,
    backgroundColor: '#ffffff',
    show: false,
    icon,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  const connections = new Connections(device)
  const service = utilityProcess.fork(join(import.meta.dirname, 'service.js'))
  const boundsFile = join(device, 'window-bounds.json')
  let rememberBounds = false
  let restored = false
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
  const feed = new FeedAccess(device, root)
  const preview = new WorkshopPreview(win)
  const views = new AppViews(win, request, emit, root)
  ipcMain.handle('feed', (event, method, data) => {
    const entry = views.owner(event.sender)
    if (event.senderFrame !== event.sender.mainFrame || !isFeed(entry.info)) throw Error('无订阅权限')
    return feed.read(method, data)
  })
  function syncViews(apps: AppInfo[]) {
    const hadFeed = views.entries.has(feedId)
    views.sync(apps)
    if (hadFeed && !views.entries.has(feedId)) feed.reset()
  }
  service.on('message', ({ seq, data, event, error }) => {
    if (event) {
      if (event === 'catalog') syncViews(data.apps)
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
    if (rememberBounds) {
      try {
        writeFileSync(boundsFile, JSON.stringify(win.getNormalBounds()))
      } catch (e) {
        console.error('无法保存窗口位置', e)
      }
    }
    for (const key of views.entries.keys()) views.close(key)
    feed.reset()
    void request('cancelAll').catch(() => {}).finally(() => setTimeout(() => service.kill(), 600))
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => {
    if (!devURL || e.url !== new URL(devURL).href) e.preventDefault()
  })
  // Child views belong to the current renderer session, including during development reloads.
  win.webContents.on('did-start-loading', () => {
    feed.reset()
    connections.reset()
    void request('cancelAll').catch(() => {})
    for (const key of views.entries.keys()) views.close(key)
  })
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
      case 'reload':
        win.webContents.reload()
        return
      case 'quit':
        win.close()
        return
      case 'choose':
        return choose()
      case 'folder':
        return shell.openPath(id === 'apps' ? join(root, '.awh', 'apps') : root)
      case 'importApp': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          title: '上传到本地应用市场',
          buttonLabel: '上传应用',
          properties: ['openFile'],
          filters: [
            { name: '应用脚本或清单（.js、manifest.json）', extensions: ['js', 'json'] },
          ],
        })
        if (canceled || !filePaths.length) return null
        const result = await request('importApp', filePaths[0])
        syncViews(result.catalog.apps)
        return result
      }
      case 'name':
        return process.env.USERNAME || '我'
      case 'open':
        return views.open(id)
      case 'place':
        return views.place(id, data)
      case 'planBackdrop': {
        const plan = views.entries.get('plan')
        if (!plan?.info.builtin || !plan.view.getVisible()) return ''
        const frame = await plan.view.webContents.capturePage()
        return frame.isEmpty() ? '' : 'data:image/jpeg;base64,' + frame.toJPEG(85).toString('base64')
      }
      case 'close':
        return views.close(id)
      case 'tell':
        if (data === 'assistant-tool') throw Error('应用工具需要用户确认。')
        return views.tell(id, data, value)
      case 'feedConfig':
      case 'feedAuthorize':
      case 'feedCancel': {
        if (!isFeed(views.entries.get(feedId)?.info)) throw Error('X 已停用')
        if (action === 'feedCancel') return feed.cancel()
        if (action === 'feedAuthorize') return feed.authorize(id)
        return feed.configure(id, data === true)
      }
      case 'connections':
        return connections.list()
      case 'saveConnection':
        if (id.kind !== 'api') id.path = (await request('detect', id.kind, id.path)).path
        return connections.save(id)
      case 'deleteConnection':
        return connections.remove(id)
      case 'pickProgram': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          title: '选择 CLI 程序',
          properties: ['openFile'],
        })
        if (!canceled) return filePaths[0]
        return
      }
      case 'uploadFiles': {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          title: '上传到文件中心', buttonLabel: '上传', properties: ['openFile', 'multiSelections'],
        })
        if (!canceled) return request('uploadFiles', filePaths)
        return
      }
      case 'saveFileAs': {
        const { name } = await request('fileInfo', id)
        const result = await dialog.showSaveDialog(win, { title: '另存为', defaultPath: name })
        if (!result.canceled && result.filePath) {
          await request('saveFileAs', id, result.filePath)
          return true
        }
        return false
      }
      case 'testConnection':
        return request('testConnection', connections.resolve(id))
      case 'workshopPreview':
        return id ? preview.open(id, data, value) : preview.close()
      case 'workshopPlace':
        return preview.place(id)
      case 'workshopPublish':
      case 'workshopRestore': {
        const result = await request(action, ...args)
        syncViews(result.catalog.apps)
        return result
      }
      case 'localOptions': {
        const values = await request(action, ...args)
        if (value) views.tell(id, 'app-settings', values)
        return values
      }
      case 'workshopHistory':
      case 'workshopPrevious':
      case 'workshopSource':
        return request(action, ...args)
      case 'workshopTurn':
      case 'model':
      case 'assistant':
        if (typeof id !== 'string') throw Error('请选择已保存的连接')
        if (action === 'assistant' && data.active !== 'bot') views.active(data.active, data.appHash)
        return request(action, connections.resolve(id), data, value)
      case 'detect':
      case 'codexPrograms':
      case 'cliModels':
      case 'files':
      case 'previewFile':
      case 'renameFile':
      case 'deleteFile':
      case 'history':
      case 'saveChat':
      case 'deleteChat':
      case 'stopChat':
        return request(action, ...args)
      case 'confirmAppTool':
        return views.confirmTool(id, data, value)
      case 'confirmSchedule':
      case 'confirmTask': {
        views.active('plan', id.hash)
        const rows = await request(action, id)
        views.tell('plan', 'refresh', rows)
        views.tell('plan', 'show-date', action === 'confirmTask' ? id.fields.date : id.day)
        return rows
      }
      case 'theme':
        if ((id === 'dark' || id === 'light' || id === 'system') && typeof data === 'boolean') {
          nativeTheme.themeSource = id
          views.setTheme(data, value === true)
        }
        return
      case 'zoom':
        if ([90, 100, 110, 125].includes(id)) win.webContents.setZoomFactor(id / 100)
        return
      case 'windowPreference':
        rememberBounds = id === true
        if (rememberBounds && !restored && existsSync(boundsFile)) {
          try {
            const rect = JSON.parse(readFileSync(boundsFile, 'utf8'))
            if ([rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger)) {
              const area = screen.getDisplayMatching(rect).workArea
              const w = Math.min(rect.width, area.width),
                h = Math.min(rect.height, area.height)
              if (w > 0 && h > 0)
                win.setBounds({
                  width: w,
                  height: h,
                  x: Math.max(area.x, Math.min(rect.x, area.x + area.width - w)),
                  y: Math.max(area.y, Math.min(rect.y, area.y + area.height - h)),
                })
            }
          } catch (e) {
            console.warn('无法恢复窗口位置', e)
          }
        }
        restored = true
        return
      case 'widgetCheck': {
        const rows = await request('widgetCheck', id, data, value)
        views.tell(id, 'refresh', rows)
        emit('changed', id)
        return
      }
      case 'widgetSummary':
      case 'settings':
      case 'widgets':
      case 'get':
        return request(action, ...args)
      case 'put': {
        await request('put', id, data)
        views.tell(id, 'refresh', data)
        return
      }
      case 'scan':
      case 'create':
      case 'removeApp':
      case 'toggle': {
        const catalog = await request(action, ...args)
        syncViews(catalog.apps)
        if (id === feedId && (action === 'removeApp' || (action === 'toggle' && !value))) feed.reset(true)
        return catalog
      }
      default:
        throw Error('不支持的操作')
    }
  })
  win.once('ready-to-show', () => win.show())
  if (devURL) await win.loadURL(devURL)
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
