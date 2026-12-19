import { BrowserWindow, WebContentsView, ipcMain, session, type WebContents } from 'electron'
import { join } from 'node:path'
import appTheme from '../packages/ui/app-theme.css?raw'
import dialogs from '../packages/ui/dialog.css?raw'
import scrollbars from '../packages/ui/scrollbars.css?raw'
import type { AppCall, AppInfo, Bounds } from '../packages/shared/model'
import { isFeed } from '../packages/shared/feed'
import { readCountdown } from '../packages/shared/widgets'
type Entry = {
  view: WebContentsView
  info: AppInfo
  ready: boolean
  tool?: { id: string; finish: (text?: string, error?: string) => void }
  queue: Array<{ type: string; payload: unknown }>
}
type Request = (method: string, ...args: any[]) => Promise<any>
export class AppViews {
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
  private request: Request
  private emit: (type: string, payload: any) => void
  constructor(win: BrowserWindow, request: Request, emit: (type: string, payload: any) => void) {
    this.window = win
    this.request = request
    this.emit = emit
    ipcMain.handle('storage', async (e, method, value) => {
      const { info } = this.owner(e.sender)
      if (e.senderFrame !== e.sender.mainFrame || !['read', 'write'].includes(method))
        throw Error('无效请求')
      if (method === 'read') return request('get', info.id)
      await request('put', info.id, value)
      if (info.builtin) emit('changed', info.id)
    })
    ipcMain.on('app-action', (e, type, data) => {
      const entry = this.find(e.sender)
      if (!entry || e.senderFrame !== e.sender.mainFrame) return
      if (type === 'ready') {
        entry.ready = true
        this.tell(entry.info.id, 'name', entry.info.name)
        for (const msg of entry.queue.splice(0)) this.tell(entry.info.id, msg.type, msg.payload)
      } else if (type === 'assistant-result') {
        if (entry.tool && entry.tool.id === data?.id) entry.tool.finish(data.text, data.error)
      } else if (type === 'countdown' && entry.info.widget?.type === 'countdown') {
        const state = readCountdown(data)
        if (state) emit('countdown', { id: entry.info.id, hash: entry.info.hash, state })
      } else if (entry.info.builtin || isFeed(entry.info)) emit('action', { id: entry.info.id, type, data })
    })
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
  close(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.tool?.finish()
    this.entries.delete(id)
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
    for (const [key, { view }] of this.entries) {
      view.setVisible(!!rect && key === id)
      if (key === id && rect) view.setBounds(rect)
    }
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
    bucket.webRequest.onBeforeRequest((d, cb) => {
      const image = d.resourceType === 'image' && d.url.startsWith('https://pbs.twimg.com/')
      const video = d.resourceType === 'media' && d.url.startsWith('https://video.twimg.com/')
      cb({ cancel: !(d.url.startsWith('awh://app/') || (feed && (image || video))) })
    })
    const csp =
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:" + (feed ? " https://pbs.twimg.com; media-src https://video.twimg.com" : "") + "; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'"
    bucket.protocol.handle('awh', (req) => {
      const path = new URL(req.url).pathname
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
    this.entries.set(id, { view, info, ready: false, queue: [] })
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (e) => e.preventDefault())
    wc.on('will-attach-webview', (e) => e.preventDefault())
    wc.on('before-input-event', (e, k) => {
      if (feed && k.key === 'Escape') return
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
