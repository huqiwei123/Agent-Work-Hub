import { BrowserWindow, WebContentsView, session } from 'electron'
import type { Bounds } from '../packages/shared/model'
import type { Project } from '../packages/shared/workshop'
import appTheme from '../packages/ui/app-theme.css?raw'
import scrollbars from '../packages/ui/scrollbars.css?raw'

// No preload, storage IPC, native app identity or persistent browser partition.
export class WorkshopPreview {
  private view?: WebContentsView
  private win: BrowserWindow
  constructor(win: BrowserWindow) {
    this.win = win
    win.webContents.on('did-start-loading', () => this.close())
    win.on('close', () => this.close())
  }
  close() {
    const view = this.view
    if (!view) return
    this.view = undefined
    this.win.contentView.removeChildView(view)
    if (!view.webContents.isDestroyed()) {
      view.webContents.session.protocol.unhandle('awh')
      view.webContents.close({ waitForBeforeUnload: false })
    }
  }
  place(bounds?: Bounds) {
    if (bounds) this.view?.setBounds(bounds)
    this.view?.setVisible(!!bounds)
  }
  async open(project: Project, dark: boolean, reduce: boolean) {
    this.close()
    const bucket = session.fromPartition('preview-' + crypto.randomUUID())
    bucket.setPermissionCheckHandler(() => false)
    bucket.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    bucket.on('will-download', e => e.preventDefault())
    bucket.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('awh://preview/') }))
    const { manifest, js, css } = project
    const settings = Object.fromEntries((manifest.settings ?? []).map(field => [field.key, field.default]))
    const sdk = `(() => {
      const listeners = new Set(), permissions = ${JSON.stringify(manifest.permissions)}
      let data = null
      const send = (type, payload) => listeners.forEach(fn => fn({ type, payload }))
      window.awh = {
        async read() {
          if (!permissions.includes('storage.read')) throw Error('未申请读取权限')
          return structuredClone(data)
        },
        async save(value) {
          if (!permissions.includes('storage.write')) throw Error('未申请保存权限')
          const serialized = JSON.stringify(value)
          if (serialized.length > 2000000) throw Error('数据过大')
          data = JSON.parse(serialized)
        },
        ready() {
          send('name', ${JSON.stringify(manifest.name)})
          send('app-settings', ${JSON.stringify(settings)})
          console.info('awh-preview-ready')
        },
        listen(fn) { listeners.add(fn); return () => listeners.delete(fn) },
        request() {},
        async exportFile() { return false },
        async importVideo() { return null }
      }
      window.alert = window.prompt = window.confirm = () => null
    })()`
    const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'"
    bucket.protocol.handle('awh', req => {
      const path = new URL(req.url).pathname
      if (path === '/main.js' || path === '/sdk.js')
        return new Response(path === '/main.js' ? js : sdk, { headers: { 'Content-Type': 'text/javascript' } })
      if (path === '/styles.css') return new Response(css, { headers: { 'Content-Type': 'text/css' } })
      if (path !== '/') return new Response(null, { status: 404 })
      return new Response(`<!doctype html><html lang="zh-CN" data-awh-theme="${dark ? 'dark' : 'light'}"${reduce ? ' data-awh-reduce' : ''}>
        <meta charset="UTF-8"><meta name="color-scheme" content="light dark">
        <link rel="stylesheet" href="/styles.css"><style>${appTheme}\n${scrollbars}</style>
        <body><div id="app"></div><script src="/sdk.js"></script><script type="module" src="/main.js"></script></body></html>`,
      { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': csp } })
    })
    const view = new WebContentsView({
      webPreferences: { session: bucket, sandbox: true, nodeIntegration: false, contextIsolation: true, disableDialogs: true },
    })
    const wc = view.webContents
    this.view = view
    view.setVisible(false)
    this.win.contentView.addChildView(view)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', e => e.preventDefault())
    wc.on('will-attach-webview', e => e.preventDefault())
    const send = (error?: string) => {
      if (view === this.view) this.win.webContents.send('event', { type: 'previewStatus', payload: { error } })
    }
    let failed = false
    const fail = (message: string) => {
      if (!failed) send(message.slice(0, 400))
      failed = true
    }
    const timer = setTimeout(() => fail('预览未按时就绪，请检查初始化和 awh.ready()'), 10000)
    wc.once('destroyed', () => clearTimeout(timer))
    wc.on('console-message', (message) => {
      if (message.level === 'error') fail(message.message)
      if (message.message === 'awh-preview-ready' && !failed) {
        clearTimeout(timer)
        send()
      }
    })
    wc.on('render-process-gone', () => fail('预览进程已停止'))
    wc.on('unresponsive', () => { fail('预览没有响应'); if (view === this.view) this.close() })
    await wc.loadURL('awh://preview/')
  }
}
