import { BrowserWindow, WebContentsView, clipboard, ipcMain, powerMonitor, session, type WebContents } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import appTheme from '../packages/ui/app-theme.css?raw'
import dialogs from '../packages/ui/dialog.css?raw'
import scrollbars from '../packages/ui/scrollbars.css?raw'
import type { AppCall, AppInfo, Bounds } from '../packages/shared/model'
import { isFeed } from '../packages/shared/feed'
import { isChecklist, readCountdown } from '../packages/shared/widgets'
import { isCreativeApp, mediaKey, usesImages, type BoardReference } from '../packages/shared/creative'
import { creativeAction } from './creative'
import { Browser, browserSession } from './browser'
import type { Login } from '../packages/shared/browser'
type Entry = {
  lifetime: AbortController
  view: WebContentsView
  info: AppInfo
  ready: boolean
  boardImages?: Set<string>
  boardsChanged?: boolean
  tool?: { id: string; finish: (text?: string, error?: string) => void }
  queue: Array<{ type: string; payload: unknown }>
}
type Request = (method: string, ...args: any[]) => Promise<any>
export class AppViews {
  private browser: Browser
  private theme: 'light' | 'dark' = 'light'
  private reduce = false
  setTheme(dark: boolean, reduce: boolean) {
    this.reduce = reduce
    this.theme = dark ? 'dark' : 'light'
    for (const { view } of this.entries.values()) {
      if (!view.webContents.isDestroyed()) view.webContents.send('awh-theme', this.theme, this.reduce)
    }
  }
  entries = new Map<string, Entry>()
  private window: BrowserWindow
  private reading?: { view: WebContentsView; rect: Bounds; wasFullscreen: boolean }
  private request: Request
  private emit: (type: string, payload: any) => void
  constructor(win: BrowserWindow, request: Request, emit: (type: string, payload: any) => void, root: string) {
    this.window = win
    this.request = request
    this.emit = emit
    this.browser = new Browser(win, browserSession(root),
      state => this.tell('browser', 'browser-state', state),
      login => void this.reviewLogin(login).catch(() => emit('error', '无法打开密码箱，未保存此次登录')))
    powerMonitor.on('lock-screen', () => this.tell('vault', 'lock', null))
    powerMonitor.on('suspend', () => this.tell('vault', 'lock', null))
    win.on('resize', () => this.fitReader())
    win.on('leave-full-screen', () => this.exitReading())
    ipcMain.handle('builtin', async (e, action, value) => {
      const { info, lifetime, view, boardImages } = this.owner(e.sender)
      if (e.senderFrame !== e.sender.mainFrame) throw Error('无效请求')
      if (boardImages && action === 'whiteboards') {
        const boards: BoardReference[] = await request('notebookBoards', value)
        if (value !== null) {
          boardImages.clear()
          for (const board of boards) for (const el of board.elements ?? [])
            if (el.kind === 'image' && el.src) boardImages.add(el.src)
        }
        return boards
      }
      if (info.builtin && info.enabled && view.getVisible()) {
        if (info.id === 'browser' && action === 'browse') return this.browser.run(value)
        if (info.id === 'vault' && action === 'copyLogin' && typeof value === 'string')
          return copyLogin(value)
      }
      return creativeAction(win, info, lifetime.signal, request, action, value)
    })
    ipcMain.handle('storage', async (e, method, value) => {
      const { info } = this.owner(e.sender)
      if (e.senderFrame !== e.sender.mainFrame || !['read', 'write'].includes(method))
        throw Error('无效请求')
      if (method === 'read') return request('get', info.id)
      await request('put', info.id, value)
      if (info.builtin && info.id === 'whiteboard') {
        const notebook = this.entries.get('notebook')
        if (notebook?.boardImages) {
          if (notebook.view.getVisible()) this.tell('notebook', 'whiteboards-changed', null)
          else notebook.boardsChanged = true
        }
      }
      if (info.builtin || isChecklist(info)) emit('changed', info.id)
    })
    ipcMain.on('app-action', (e, type, data) => {
      const entry = this.find(e.sender)
      if (!entry || e.senderFrame !== e.sender.mainFrame) return
      if (type === 'ready') {
        entry.ready = true
        this.tell(entry.info.id, 'name', entry.info.name)
        if (!entry.info.builtin && entry.info.settings?.length) {
          void request('localOptions', entry.info.id, entry.info.hash).then(values => {
            if (this.find(e.sender) === entry) this.tell(entry.info.id, 'app-settings', values)
          }).catch(() => emit('error', '应用配置读取失败'))
        }
        for (const msg of entry.queue.splice(0)) this.tell(entry.info.id, msg.type, msg.payload)
      } else if (type === 'reader-fullscreen' && entry.info.builtin && entry.info.id === 'reader' && entry.view.getVisible()) {
        if (data === true && !this.reading) {
          const wasFullscreen = win.isFullScreen() || (process.platform === 'darwin' && win.isSimpleFullScreen())
          this.reading = { view: entry.view, rect: entry.view.getBounds(), wasFullscreen }
          this.fitReader()
          if (!wasFullscreen) this.setReaderFullscreen(true)
        } else if (data === false) this.exitReading()
      } else if (type === 'assistant-result') {
        if (entry.tool && entry.tool.id === data?.id) entry.tool.finish(data.text, data.error)
      } else if (type === 'countdown' && entry.info.widget?.type === 'countdown') {
        const state = readCountdown(data)
        if (state) emit('countdown', { id: entry.info.id, hash: entry.info.hash, state })
      } else if (entry.info.builtin || isFeed(entry.info)) emit('action', { id: entry.info.id, type, data })
    })
  }
  private async reviewLogin(login: Login) {
    const browser = this.entries.get('browser')
    if (!browser?.info.builtin || !browser.view.getVisible()) return
    await this.open('vault')
    const vault = this.entries.get('vault')
    if (!vault?.info.builtin || !vault.info.enabled || browser.lifetime.signal.aborted ||
        !browser.view.getVisible()) throw Error('应用已关闭')
    this.emit('action', { id: 'browser', type: 'open-vault' })
    this.tell('vault', 'review-login', login)
  }
  find(sender: WebContents) {
    return [...this.entries.values()].find((e) => e.view.webContents === sender)
  }
  owner(sender: WebContents) {
    const entry = this.find(sender)
    if (!entry) throw Error('应用会话已结束')
    return entry
  }
  active(id: string, hash: string) {
    const entry = this.entries.get(id)
    if (!entry || entry.info.hash !== hash || !entry.view.getVisible())
      throw Error('请在对应应用的助手侧栏中操作。')
    return entry
  }
  async confirmTool(id: string, hash: string, call: AppCall) {
    const action: AppCall = await this.request('confirmAppTool', id, hash, call)
    const entry = this.active(id, hash)
    if (!entry.ready || entry.tool) throw Error('应用尚未就绪或正在执行其他操作。')
    return new Promise<string>((resolve, reject) => {
      const key = crypto.randomUUID()
      const timer = setTimeout(() => entry.tool?.finish(), 30000)
      entry.tool = {
        id: key,
        finish(text, error) {
          clearTimeout(timer)
          entry.tool = undefined
          if (typeof error === 'string' && error) reject(Error(error.slice(0, 500)))
          else if (typeof text === 'string' && text.trim()) resolve(text.slice(0, 4096))
          else reject(Error('未收到应用的执行结果，请先在应用中核对。'))
        },
      }
      this.tell(id, 'assistant-tool', { id: key, ...action })
    })
  }
  tell(id: string, type: string, payload: any) {
    const entry = this.entries.get(id)
    if (!entry) return
    if (!entry.ready) {
      entry.queue.push({ type, payload })
      return
    }
    entry.view.webContents.send('app-message', { type, payload })
  }
  private setReaderFullscreen(value: boolean) {
    // Stay on the same macOS Space so a quick second toggle cannot race the native transition.
    if (process.platform === 'darwin') this.window.setSimpleFullScreen(value)
    else this.window.setFullScreen(value)
  }
  private fitReader() {
    if (!this.reading) return
    const [width, height] = this.window.getContentSize()
    this.reading.view.setBounds({ x: 0, y: 0, width, height })
  }
  private exitReading() {
    if (!this.reading) return
    const { view, rect, wasFullscreen } = this.reading
    this.reading = undefined
    view.setBounds(rect)
    if (!view.webContents.isDestroyed()) this.tell('reader', 'exit-fullscreen', null)
    if (!wasFullscreen) this.setReaderFullscreen(false)
  }
  close(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    if (id === 'browser') this.browser.close()
    if (id === 'reader') this.exitReading()
    entry.tool?.finish()
    this.entries.delete(id)
    entry.lifetime.abort()
    const wc = entry.view.webContents
    this.window.contentView.removeChildView(entry.view)
    if (!wc.isDestroyed()) {
      wc.session.protocol.unhandle('awh')
      wc.close({ waitForBeforeUnload: false })
    }
  }
  sync(apps: AppInfo[]) {
    for (const [key, { info }] of this.entries) {
      if (!apps.some((a) => a.enabled && a.id === key && a.hash === info.hash)) this.close(key)
    }
  }
  place(id: string, rect?: Bounds) {
    if (this.reading) {
      if (id === 'reader' && rect) {
        this.reading.rect = rect
        return
      }
      this.exitReading()
    }
    for (const [key, entry] of this.entries) {
      const { view } = entry
      if (key === 'vault' && view.getVisible() && (!rect || id !== key)) this.tell(key, 'lock', null)
      view.setVisible(!!rect && key === id)
      if (key === id && rect) view.setBounds(rect)
      if (entry.boardsChanged && view.getVisible()) {
        entry.boardsChanged = false
        this.tell(key, 'whiteboards-changed', null)
      }
    }
    this.browser.place(id === 'browser' ? rect : undefined)
  }
  async open(id: string) {
    if (this.entries.has(id)) return
    const { info, js, css } = await this.request('bundle', id)
    if (this.entries.has(id)) return
    const bucket = session.fromPartition('app-' + crypto.randomUUID())
    bucket.setPermissionCheckHandler(() => false)
    bucket.setPermissionRequestHandler((_w, _p, cb) => cb(false))
    bucket.on('will-download', (e) => e.preventDefault())
    const feed = isFeed(info)
    const media = usesImages(info)
    const boardImages = info.builtin && info.enabled && id === 'notebook' && info.permissions.includes('storage.read')
      ? new Set<string>() : undefined
    const worker = isCreativeApp(info) && id === 'devtools' ? 'blob:' : "'none'"
    bucket.webRequest.onBeforeRequest((d, cb) => {
      const image = d.resourceType === 'image' && d.url.startsWith('https://pbs.twimg.com/')
      const video = d.resourceType === 'media' && d.url.startsWith('https://video.twimg.com/')
      cb({ cancel: !(d.url.startsWith('awh://app/') || (feed && (image || video))) })
    })
    const csp =
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:" + (media || boardImages ? " 'self'" : '') + (media ? "; connect-src 'self'" : '') + (feed ? " https://pbs.twimg.com; media-src https://video.twimg.com" : "") + "; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src " + worker
    bucket.protocol.handle('awh', async (req) => {
      const path = new URL(req.url).pathname
      if ((media || boardImages?.has(req.url)) && path.startsWith('/media/') && mediaKey.test(path.slice(7))) {
        const image = await this.request('getImage', media ? id : 'whiteboard', path.slice(7))
        if (!image) return new Response(null, { status: 404 })
        return new Response(image, { headers: { 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff' } })
      }
      if (path === '/main.js')
        return new Response(js, { headers: { 'Content-Type': 'text/javascript' } })
      if (path === '/styles.css') return new Response(css, { headers: { 'Content-Type': 'text/css' } })
      if (path === '/')
        return new Response(
          `<!doctype html><html lang="zh-CN" data-awh-theme="${this.theme}"${this.reduce ? ' data-awh-reduce' : ''}><meta charset="UTF-8">
          <meta name="color-scheme" content="light dark">
          <link rel="stylesheet" href="/styles.css"><style>${appTheme}\n${scrollbars}\n${feed ? dialogs : ''}</style>
          <body><div id="app"></div><script type="module" src="/main.js"></script></body></html>`,
          { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': csp } }
        )
      return new Response(null, { status: 404 })
    })
    const view = new WebContentsView({
      webPreferences: {
        session: bucket,
        preload: join(import.meta.dirname, '../preload/sdk.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
      },
    })
    const wc = view.webContents
    // A theme change can race the initial navigation, before the preload is listening.
    wc.on('dom-ready', () => wc.send('awh-theme', this.theme, this.reduce))
    this.entries.set(id, { view, info, boardImages, ready: false, queue: [], lifetime: new AbortController() })
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.on('will-attach-webview', (e) => e.preventDefault())
    wc.on('before-input-event', (e, k) => {
      if ((feed || isCreativeApp(info) || (info.builtin && ['routine', 'notebook', 'browser', 'vault'].includes(id))) && k.key === 'Escape') return
      if (k.type === 'keyDown' && ((k.control && k.key.toLowerCase() === 'k') || k.key === 'Escape')) {
        e.preventDefault()
        this.emit('shortcut', k.key)
      }
    })
    wc.on('render-process-gone', () => {
      if (this.entries.has(id)) {
        this.close(id)
        this.emit('failure', id)
      }
    })
    this.window.contentView.addChildView(view)
    view.setVisible(false)
    try {
      await wc.loadURL('awh://app/')
    } catch (error) {
      this.close(id)
      throw error
    }
  }
}

let clipboardTimer: NodeJS.Timeout
async function copyLogin(text: string) {
  await clipboard.writeText(text)
  clearTimeout(clipboardTimer)
  const digest = (value: string) => createHash('sha256').update(value).digest('hex')
  const copied = digest(text)
  clipboardTimer = setTimeout(async () => {
    const current = await clipboard.readText().catch(() => '')
    if (current && digest(current) === copied) clipboard.clear()
  }, 30000)
}
