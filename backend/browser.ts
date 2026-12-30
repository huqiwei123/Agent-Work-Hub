import { dialog, Menu, session, WebContentsView, type BaseWindow, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import scrollbars from '../packages/ui/scrollbars.css?raw'
import {
  browserPreferences, toolbarHeight, webAddress, type BrowserCommand, type BrowserPreferences, type BrowserState, type Login,
} from '../packages/shared/browser'
import type { Bounds } from '../packages/shared/model'
import type { BrowserPages, BrowserQuestion, BrowserQuote } from '../packages/shared/browser'
import { browserImage, browserText } from './browserContext'
import { BrowserHistory } from './browserHistory'

// The page follows nativeTheme independently of the browser toolbar. Keep site styles authoritative.
const darkScrollbars = `@media (prefers-color-scheme: dark) and (forced-colors: none) {
  ${scrollbars}
  :root {
    --awh-scroll-ink: #a8b5c8;
    --awh-thumb: color-mix(in srgb, var(--awh-scroll-ink) 22%, transparent);
  }
  ::-webkit-scrollbar { background: transparent; }
}`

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

function loginEndpoint(url: URL) {
  if (url.origin === 'https://accounts.google.com')
    return ['/o/oauth2/v2/auth', '/o/oauth2/auth', '/gsi/select', '/gsi/transform'].includes(url.pathname)
  return url.origin === 'https://appleid.apple.com' && url.pathname === '/auth/authorize'
}

type Tab = { id: number; url: string; error: string; page?: WebContentsView; auth?: AbortController; document?: string; history?: boolean }

export class Browser {
  private tabs: Tab[] = []
  private active?: Tab
  private nextId = 0
  private bounds?: Bounds
  private prefs = browserPreferences()
  private sessionFile: string
  private history: BrowserHistory
  private window: BaseWindow
  private session: Electron.Session
  private update: (state: BrowserState) => void
  private offer: (login: Login) => void

  constructor(win: BrowserWindow, bucket: Electron.Session, update: (state: BrowserState) => void,
    offer: (login: Login) => void, private activate: () => void,
    private pages: (pages: BrowserPages) => void, private quote: (quote: BrowserQuote, open: boolean) => void,
    private warn: (message: string) => void, private assistantEnabled: () => boolean) {
    this.window = win
    this.session = bucket
    this.sessionFile = join(bucket.storagePath!, 'awh-tabs.json')
    this.history = new BrowserHistory(join(bucket.storagePath!, 'awh-history.json'), warn)
    this.update = update
    this.offer = offer
  }

  configure(value?: BrowserPreferences) {
    const next = browserPreferences(value)
    if (this.prefs.restore && !next.restore) rmSync(this.sessionFile, { force: true })
    this.prefs = next
  }

  open(url?: string, auth?: AbortController) {
    if (!this.active && this.prefs.restore && existsSync(this.sessionFile)) {
      try {
        const { urls, selected } = JSON.parse(readFileSync(this.sessionFile, 'utf8'))
        if (Array.isArray(urls) && urls.length && urls.every(url => url === '' || webAddress(url))) {
          this.tabs = urls.map(url => this.tab(url))
          this.active = this.tabs.find((_, index) => index === selected) ?? this.tabs[0]
        }
      } catch { /* A damaged session must not prevent opening the homepage. */ }
      for (const tab of this.tabs) if (tab.url) this.load(tab, tab.url, true)
    }
    if (url || !this.active) return this.add(url, auth)
    this.refresh()
  }

  private tab(url: string): Tab {
    return { id: ++this.nextId, url, error: '' }
  }

  private add(url = this.prefs.homepage, auth?: AbortController) {
    const tab = this.tab(url)
    if (auth) {
      tab.auth = auth
      auth.signal.addEventListener('abort', () => {
        if (tab.auth) this.remove(tab)
      }, { once: true })
    }
    this.tabs.push(tab)
    this.active = tab
    if (url) this.load(tab, url)
    this.refresh()
  }

  private remove(tab: Tab) {
    const index = this.tabs.indexOf(tab)
    this.tabs.splice(index, 1)
    this.destroy(tab)
    if (!this.tabs.length) return this.add()
    if (this.active === tab) this.active = this.tabs[index] ?? this.tabs[index - 1]
    this.refresh()
  }

  private showHistory() {
    let tab = this.tabs.find(item => item.history)
    if (!tab) {
      tab = this.tab('')
      tab.history = true
      this.tabs.push(tab)
    }
    this.active = tab
    this.refresh()
  }

  moveTo(win: BaseWindow) {
    for (const { page } of this.tabs) {
      if (!page) continue
      this.window.contentView.removeChildView(page)
      win.contentView.addChildView(page)
    }
    this.window = win
  }

  place(bounds?: Bounds) {
    this.bounds = bounds
    for (const tab of this.tabs) {
      if (!tab.page) continue
      const visible = tab === this.active && !!bounds && !tab.error
      if (visible) tab.page.setBounds({
        ...bounds, y: bounds.y + toolbarHeight, height: Math.max(0, bounds.height - toolbarHeight),
      })
      tab.page.setVisible(visible)
    }
  }

  get bookmark() {
    const tab = this.active
    if (!tab?.page || tab.auth || tab.error) return
    const wc = tab.page.webContents
    const url = wc.getURL()
    if (!wc.isLoadingMainFrame() && webAddress(url)) return { url, title: wc.getTitle() }
  }

  private currentDocument(id: string) {
    const tab = this.active
    if (!id || tab?.document !== id || !tab.page?.getVisible() || !this.bookmark)
      throw Error('当前网页已变化，请重新选择。')
    return tab.page.webContents
  }

  async read(question: BrowserQuestion) {
    const wc = this.currentDocument(question?.id)
    const { includePage, selection } = question
    if (typeof includePage !== 'boolean' || typeof selection !== 'string' || selection.length > 24100)
      throw Error('网页引用无效，请重新选择。')
    const body = includePage ? await browserText(wc, false) : ''
    this.currentDocument(question.id)
    const name = wc.getTitle()
    const title = includePage ? [new URL(wc.getURL()).host, !webAddress(name) && name.slice(0, 300)].filter(Boolean).join(' · ') : ''
    return { title, body, selection, images: [] }
  }

  private async ask(id: string, image?: Electron.ContextMenuParams, open = true) {
    if (!this.assistantEnabled()) return
    const wc = this.currentDocument(id)
    const content = image ? { image: await browserImage(wc, image) } : { selection: await browserText(wc, true) }
    this.currentDocument(id)
    this.quote({ id, ...content }, open)
  }

  private refresh() {
    const tab = this.active
    if (!tab) return
    const wc = tab.page?.webContents
    const ready = this.bookmark
    this.pages({
      open: this.tabs.flatMap(t => t.document ? [t.document] : []),
      current: ready && tab.document ? { id: tab.document, title: ready.title.slice(0, 300) || new URL(ready.url).host } : undefined,
    })
    this.update({
      history: tab.history ? this.history.visits : undefined,
      tabs: this.tabs.map(({ id, url, page, history }) => ({
        id, title: history ? '历史记录' : page?.webContents.getTitle() || webAddress(url)?.host || '新标签页',
      })),
      active: tab.id, url: tab.url, error: tab.error, loading: !!wc?.isLoadingMainFrame(),
      canBookmark: !!ready,
      back: !!wc?.navigationHistory.canGoBack(), forward: !!wc?.navigationHistory.canGoForward(),
      position: wc?.navigationHistory.getActiveIndex() ?? 0,
    })
    this.place(this.bounds)
  }

  private load(tab: Tab, url: string, restoring = false) {
    tab.history = false
    const wc = tab.page?.webContents ?? this.create(tab, restoring)
    void wc.loadURL(url)
  }

  private create(tab: Tab, restoring: boolean) {
    const preferences = {
      session: this.session, sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true,
      webviewTag: false, disableDialogs: true, navigateOnDragDrop: false,
    }
    const page = new WebContentsView({
      webPreferences: { ...preferences, preload: tab.auth ? undefined : join(import.meta.dirname, '../preload/login.cjs') },
    })
    tab.page = page
    page.setVisible(false)
    this.window.contentView.addChildView(page)
    const wc = page.webContents
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.key.toLowerCase() !== 'h' || !input.control || input.alt || input.shift ||
          tab !== this.active || !page.getVisible()) return
      event.preventDefault()
      this.showHistory()
    })
    if (!tab.auth) wc.on('dom-ready', () => {
      void wc.insertCSS(darkScrollbars, { cssOrigin: 'user' }).catch(() => {
        if (!wc.isDestroyed() && !wc.isLoadingMainFrame()) console.warn('无法应用网页滚动条样式')
      })
    })
    wc.on('before-mouse-event', (_, mouse) => {
      if (mouse.type === 'mouseDown') this.activate()
    })
    wc.ipc.on('browser-selection', event => {
      const id = tab.document
      if (!id || tab.auth || tab.page !== page || tab !== this.active || !page.getVisible() ||
          event.senderFrame !== wc.mainFrame || !this.bookmark) return
      void this.ask(id, undefined, false).catch(() => {
        // Navigation or a tab switch can invalidate a passive selection before it arrives.
      })
    })
    wc.on('context-menu', (_, params) => {
      const id = tab.document
      if (!id || tab !== this.active || !page.getVisible() || !this.bookmark ||
          params.isEditable || params.frame !== wc.mainFrame) return
      const image = params.mediaType === 'image' && params.hasImageContents
      if (!image && !params.selectionText.trim()) return
      const options: Electron.MenuItemConstructorOptions[] = []
      if (this.assistantEnabled()) options.push({
        label: image ? '向浏览器助手询问这张图片' : '向浏览器助手询问选文',
        click: () => void this.ask(id, image ? params : undefined).catch(e => this.warn(e.message)),
      })
      if (params.selectionText) options.push({ role: 'copy' })
      if (!options.length) return
      const menu = Menu.buildFromTemplate(options)
      menu.popup({ window: this.window })
    })
    let loginWindow: BrowserWindow | undefined
    wc.setWindowOpenHandler(({ url, postBody, disposition }) => {
      const target = webAddress(url)
      if (!page.getVisible() || !target) return { action: 'deny' }
      // Chromium must create the original window to preserve opener, POST data and window.close().
      if ((disposition === 'new-window' || postBody) && loginEndpoint(target)) {
        if (webAddress(wc.getURL())?.protocol !== 'https:') return { action: 'deny' }
        if (loginWindow) {
          loginWindow.focus()
          return { action: 'deny' }
        }
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.window, title: target.origin, frame: true, autoHideMenuBar: true,
            width: 540, height: 700, fullscreenable: false, webPreferences: preferences,
          },
        }
      }
      if (!postBody) this.add(url)
      return { action: 'deny' }
    })
    wc.on('did-create-window', popup => {
      loginWindow = popup
      popup.once('closed', () => { loginWindow = undefined })
      popup.on('page-title-updated', e => e.preventDefault())
      const child = popup.webContents
      child.setWindowOpenHandler(() => ({ action: 'deny' }))
      child.on('will-navigate', e => { if (webAddress(e.url)?.protocol !== 'https:') e.preventDefault() })
      child.on('will-redirect', e => { if (e.isMainFrame && webAddress(e.url)?.protocol !== 'https:') e.preventDefault() })
      child.on('did-navigate', (_, url) => popup.setTitle(new URL(url).origin))
    })
    wc.on('will-navigate', e => { if (!webAddress(e.url)) e.preventDefault() })
    wc.on('will-redirect', e => { if (e.isMainFrame && !webAddress(e.url)) e.preventDefault() })
    wc.on('will-attach-webview', e => e.preventDefault())
    wc.on('did-start-navigation', e => {
      if (!e.isMainFrame || tab.page !== page) return
      if (!e.isSameDocument) {
        loginWindow?.destroy()
        tab.document = undefined
      }
      tab.error = ''
      // Keep the displayed origin tied to the committed document while a new page loads.
      if (!e.isSameDocument) tab.url = wc.getURL() || e.url
      this.refresh()
    })
    let visit: ReturnType<BrowserHistory['add']>
    const committed = (success: boolean, sameDocument = false) => {
      if (tab.page !== page) return
      tab.url = wc.getURL()
      if (!tab.auth) tab.document = randomUUID()
      visit = !tab.auth && !restoring && success
        ? this.history.add(tab.url, sameDocument ? wc.getTitle() : '') : undefined
      restoring = false
      this.refresh()
    }
    wc.on('did-navigate', (_, _url, status) => committed(status >= 200 && status < 400))
    wc.on('did-navigate-in-page', (_, url, main) => {
      if (main && url !== tab.url) committed(true, true)
    })
    const changed = () => {
      if (tab.page !== page) return
      if (wc.getURL() && !tab.auth && !tab.error && !wc.isLoadingMainFrame()) tab.document ??= randomUUID()
      if (visit && visit.url === wc.getURL()) this.history.rename(visit, wc.getTitle())
      this.refresh()
    }
    wc.on('did-stop-loading', changed)
    wc.on('page-title-updated', changed)
    wc.on('did-fail-load', (_, code, reason, url, main) => {
      if (!main || tab.page !== page || code === -3) return
      restoring = false
      tab.error = reason || '无法连接网站'
      tab.document = undefined
      tab.url = url
      this.refresh()
    })
    wc.on('render-process-gone', () => {
      if (tab.page !== page) return
      tab.error = '网页已停止响应'
      tab.document = undefined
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
      const ok = result.response === 1 && this.active === tab && tab.page === page && page.getVisible() &&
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
    const tab = this.active
    if (!tab) return
    const wc = tab.page?.webContents
    if (command === 'assistant') return this.ask(tab.document ?? '')
    if (command === 'history') return this.showHistory()
    if (command === 'clearHistory') {
      if (!tab.history) return
      const { response } = await dialog.showMessageBox(this.window, {
        type: 'warning', message: '清空此工作空间的历史记录？',
        detail: '此操作无法撤销。已打开的标签页、收藏和网站登录状态会保留。',
        buttons: ['取消', '清空'], defaultId: 0, cancelId: 0,
      })
      if (response !== 1 || this.active !== tab || !tab.history) return
      this.history.remove()
      return this.refresh()
    }
    if (command === 'new') this.add()
    else if (command === 'home') {
      if (this.prefs.homepage) this.load(tab, this.prefs.homepage)
      else {
        this.destroy(tab)
        tab.history = false
        tab.url = tab.error = ''
        this.refresh()
      }
    } else if (command === 'clear') {
      const { response } = await dialog.showMessageBox(this.window, {
        type: 'warning', message: '清除此工作空间的浏览数据？',
        detail: '将关闭所有网页标签，清除本机的网站登录状态、缓存、历史记录和标签记录。密码箱中的账号将保留。',
        buttons: ['取消', '清除'], defaultId: 0, cancelId: 0,
      })
      if (response !== 1 || !this.tabs.includes(tab)) return
      for (const item of this.tabs) this.destroy(item)
      this.active = this.tab('')
      this.tabs = [this.active]
      try {
        rmSync(this.sessionFile, { force: true })
        this.history.remove()
        await this.session.clearData()
        await this.session.clearAuthCache()
      } finally { this.refresh() }
    } else if (command === 'back') wc?.navigationHistory.goBack()
    else if (command === 'forward') wc?.navigationHistory.goForward()
    else if (command === 'stop') wc?.stop()
    else if (command === 'reload') wc?.reload()
    else if (command && typeof command === 'object') {
      if ('openVisit' in command || 'removeVisit' in command) {
        if (!tab.history) return
        const id = 'openVisit' in command ? command.openVisit : command.removeVisit
        const visit = this.history.visits.find(row => row.id === id)
        if (!visit) throw Error('这条历史记录已删除')
        if ('openVisit' in command) return this.add(visit.url)
        this.history.remove(visit.id)
        return this.refresh()
      }
      if ('url' in command) {
        if (!webAddress(command.url)) throw Error('仅支持 HTTP 或 HTTPS 网址')
        this.load(tab, command.url)
        return
      }
      const target = this.tabs.find(t => t.id === ('select' in command ? command.select : command.close))
      if (!target) return
      if ('close' in command) return this.remove(target)
      this.active = target
      this.refresh()
    }
  }

  private destroy(tab: Tab) {
    tab.document = undefined
    const auth = tab.auth
    tab.auth = undefined
    auth?.abort()
    const page = tab.page
    if (!page) return
    tab.page = undefined
    page.setVisible(false)
    this.window.contentView.removeChildView(page)
    page.webContents.close({ waitForBeforeUnload: false })
  }

  close() {
    this.history.flush()
    if (this.active && this.prefs.restore) {
      const saved = this.tabs.filter(tab => !tab.auth && !tab.history)
      const urls = saved.map(tab => tab.url)
      try {
        if (urls.length > 1 || urls[0]) {
          const selected = Math.max(0, saved.indexOf(this.active))
          writeFileSync(this.sessionFile, JSON.stringify({ urls, selected }), { mode: 0o600 })
        } else rmSync(this.sessionFile, { force: true })
      } catch { console.warn('无法保存浏览器标签页') }
    }
    for (const tab of this.tabs) this.destroy(tab)
    this.tabs = []
    this.pages({ open: [] })
    this.bounds = undefined
    this.active = undefined
    this.session.flushStorageData()
    void this.session.cookies.flushStore()
  }
}
