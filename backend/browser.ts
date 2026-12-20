import { dialog, session, WebContentsView, type BrowserWindow } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { toolbarHeight, webAddress, type BrowserCommand, type BrowserState, type Login } from '../packages/shared/browser'
import type { Bounds } from '../packages/shared/model'

export function browserSession(root: string) {
  const partition = 'persist:browser-' + createHash('sha256').update(root).digest('hex')
  const bucket = session.fromPartition(partition)
  bucket.setPermissionCheckHandler(() => false)
  bucket.setPermissionRequestHandler((_wc, _permission, answer) => answer(false))
  bucket.on('will-download', e => e.preventDefault())
  bucket.webRequest.onBeforeRequest((request, answer) => {
    const allowed = request.resourceType === 'mainFrame'
      ? !!webAddress(request.url)
      : /^(https?|wss?|blob|data|about):/.test(request.url)
    answer({ cancel: !allowed })
  })
  return bucket
}

export class Browser {
  private page?: WebContentsView
  private bounds?: Bounds
  private error = ''
  private url = ''
  private window: BrowserWindow
  private session: Electron.Session
  private update: (state: BrowserState) => void
  private offer: (login: Login) => void

  constructor(win: BrowserWindow, bucket: Electron.Session, update: (state: BrowserState) => void,
    offer: (login: Login) => void) {
    this.window = win
    this.session = bucket
    this.update = update
    this.offer = offer
  }

  place(bounds?: Bounds) {
    this.bounds = bounds
    if (!this.page) return
    if (bounds) this.page.setBounds({
      ...bounds, y: bounds.y + toolbarHeight, height: Math.max(0, bounds.height - toolbarHeight),
    })
    this.page.setVisible(!!bounds && !this.error)
  }

  private refresh() {
    const wc = this.page?.webContents
    this.update({
      url: this.url, error: this.error, loading: !!wc?.isLoadingMainFrame(),
      back: !!wc?.navigationHistory.canGoBack(), forward: !!wc?.navigationHistory.canGoForward(),
    })
    this.place(this.bounds)
  }

  private create() {
    const page = new WebContentsView({
      webPreferences: {
        session: this.session, preload: join(import.meta.dirname, '../preload/login.cjs'),
        sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true,
        webviewTag: false, disableDialogs: true, navigateOnDragDrop: false,
      },
    })
    this.page = page
    this.window.contentView.addChildView(page)
    this.place(this.bounds)
    const wc = page.webContents
    wc.setWindowOpenHandler(({ url, postBody }) => {
      if (page.getVisible() && !postBody && webAddress(url)) void wc.loadURL(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', e => { if (!webAddress(e.url)) e.preventDefault() })
    wc.on('will-redirect', e => { if (e.isMainFrame && !webAddress(e.url)) e.preventDefault() })
    wc.on('will-attach-webview', e => e.preventDefault())
    wc.on('did-start-navigation', e => {
      if (!e.isMainFrame || this.page !== page) return
      this.error = ''
      // Keep the displayed origin tied to the committed document while a new page loads.
      this.url = wc.getURL() || e.url
      this.refresh()
    })
    const committed = () => {
      if (this.page !== page) return
      this.url = wc.getURL()
      this.refresh()
    }
    wc.on('did-navigate', committed)
    wc.on('did-navigate-in-page', committed)
    wc.on('did-stop-loading', () => { if (this.page === page) this.refresh() })
    wc.on('did-fail-load', (_, code, reason, url, main) => {
      if (!main || this.page !== page || code === -3) return
      this.error = reason || '无法连接网站'
      this.url = url
      this.refresh()
    })
    wc.on('render-process-gone', () => {
      if (this.page !== page) return
      this.error = '网页已停止响应'
      this.refresh()
    })

    // Ask without sending any field values. One approval applies only to this top-level document.
    let approved: Electron.WebFrameMain | undefined
    wc.ipc.on('ask-login', async event => {
      const frame = event.senderFrame
      const site = frame && webAddress(frame.url)
      if (!page.getVisible() || frame !== wc.mainFrame || !site || site.protocol !== 'https:') {
        event.returnValue = false
        return
      }
      const result = await dialog.showMessageBox(this.window, {
        type: 'question', message: '要将本次登录保存到密码箱吗？',
        detail: site.origin + '\n允许后，AWH 会读取本次提交的账号和密码。你可以在密码箱中核对后再保存。',
        buttons: ['不用', '在密码箱中查看'], defaultId: 0, cancelId: 0,
      }).catch(() => ({ response: 0 }))
      const ok = result.response === 1 && this.page === page && page.getVisible() &&
        !wc.isDestroyed() && wc.mainFrame === frame && frame.origin === site.origin
      approved = ok ? frame : undefined
      event.returnValue = ok
    })
    wc.ipc.on('review-login', (event, username, password) => {
      const frame = approved
      approved = undefined
      if (!frame || frame !== event.senderFrame || frame !== wc.mainFrame || !page.getVisible() ||
          typeof password !== 'string' || !password || password.length > 4096 ||
          typeof username !== 'string' || username.length > 512) return
      this.offer({ origin: frame.origin, username, password })
    })
    return wc
  }

  async run(command: BrowserCommand) {
    const wc = this.page?.webContents
    if (command === 'home' || command === 'clear') {
      if (command === 'clear') {
        const { response } = await dialog.showMessageBox(this.window, {
          type: 'warning', message: '清除此工作空间的浏览数据？',
          detail: '本机上的网站登录状态、缓存和站点数据会被清除。密码箱中的账号将保留。',
          buttons: ['取消', '清除'], defaultId: 0, cancelId: 0,
        })
        if (response !== 1) return
      }
      this.close()
      try {
        if (command === 'clear') {
          await this.session.clearData()
          await this.session.clearAuthCache()
        }
      } finally { this.refresh() }
    } else if (command === 'back') wc?.navigationHistory.goBack()
    else if (command === 'forward') wc?.navigationHistory.goForward()
    else if (command === 'stop') wc?.stop()
    else if (command === 'reload') wc?.reload()
    else if (typeof command === 'object' && webAddress(command?.url)) {
      void (wc ?? this.create()).loadURL(command.url)
    } else throw Error('仅支持 HTTP 或 HTTPS 网址')
  }

  close() {
    const page = this.page
    if (!page) return
    this.page = undefined
    this.error = this.url = ''
    this.window.contentView.removeChildView(page)
    page.webContents.close({ waitForBeforeUnload: false })
    this.session.flushStorageData()
    void this.session.cookies.flushStore()
  }
}
