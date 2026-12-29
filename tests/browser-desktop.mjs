import { _electron as electron } from 'playwright-core'
import { detach, dock } from './detach.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/browser-'))
const database = join(root, '.awh/data/vault/data.db')
writeFileSync(join(root, 'workspace.txt'), root)
const partition = 'persist:browser-' + createHash('sha256').update(root).digest('hex')
const master = 'test-keys-are-temporary'
const user = 'sample.user@example.test'
const password = 'AWH-fake-password-42'
const iconPrompts = []
const questions = []
const server = createServer((request, response) => {
  if (request.method === 'POST') {
    let input = ''
    request.on('data', chunk => input += chunk)
    request.on('end', () => {
      const payload = JSON.parse(input)
      if (payload.messages[0].content.includes('浏览器助手')) {
        questions.push(payload)
        response.end(JSON.stringify({ choices: [{ message: { content: '网页回答 ' + questions.length } }] }))
        return
      }
      iconPrompts.push(payload)
      const content = JSON.stringify({ color: '#196397', path: 'M3 18L10 5L14 12L17 9L21 18Z' })
      response.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    return
  }
  const signed = request.headers.cookie?.includes('sample=kept')
  if (request.url === '/chart.svg') {
    response.setHeader('Content-Type', 'image/svg+xml')
    response.end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="blue"/></svg>')
    return
  }
  if (request.url === '/sign-in') response.setHeader('Set-Cookie', 'sample=kept; HttpOnly; SameSite=Lax; Max-Age=86400; Path=/')
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  if (request.url.startsWith('/context')) {
    response.end(`<title>网页测试</title><p>当前页面正文</p><p id="quote">选中这一段</p>
      <input type="password" value="password-secret"><textarea>draft-secret</textarea>
      <span hidden>hidden-secret</span><div contenteditable>editor-secret</div>
      <iframe srcdoc="frame-secret"></iframe><script>const secret="script-secret"</script>
      <img width="80" height="60" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='60'%3E%3Crect width='80' height='60' fill='red'/%3E%3C/svg%3E">`)
    return
  }
  response.end('<title>' + request.url + '</title><p>' + (signed ? 'active' : 'guest') + '</p><a href="/next" target="_blank">next</a>')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const site = 'http://127.0.0.1:' + server.address().port
const errors = []
let app, host, browser, web, vault
const sidebar = name => host.locator('.sidebar').getByTitle(name, { exact: true })
const button = name => vault.getByRole('button', { name, exact: true })
const field = name => vault.getByLabel(name, { exact: true })
const title = name => browser.getByTitle(name, { exact: true })
const prompts = () => app.evaluate(() => globalThis.asks)
const answer = response => app.evaluate((_, response) => { globalThis.answer = response }, response)

async function start(initial = '') {
  app = await electron.launch({
    executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
    args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'], env: { ...process.env, AWH_TEST_ROOT: root },
  })
  app.context().setDefaultTimeout(7000)
  app.context().on('page', p => p.on('pageerror', err => errors.push(String(err))))
  host = await app.firstWindow()
  await host.waitForSelector('.hero')
  await app.evaluate(({ dialog, session }, partition) => {
    globalThis.asks = []
    globalThis.answer = 0
    dialog.showMessageBox = async (_, options) => {
      globalThis.asks.push(options.detail)
      return { response: globalThis.answer }
    }
    // Only the test partition serves this HTTPS fixture. No credentials leave the test process.
    session.fromPartition(partition).protocol.handle('https', request => {
      const url = new URL(request.url)
      const htmlResponse = html => new Response(html, { headers: { 'Content-Type': 'text/html' } })
      if (url.origin === 'https://login.example.test' && url.pathname === '/popup')
        return htmlResponse(`
          <button onclick="window.open('https://accounts.google.com/o/oauth2/v2/auth','signin','width=500,height=600')">Sign in</button>
          <form method="post" action="https://accounts.google.com/gsi/transform" target="signin"><button>POST</button></form>
          <script>onmessage = e => {
            if (e.origin === 'https://accounts.google.com' && e.data === 'done') document.title = 'signed in'
          }</script>`)
      if (url.origin === 'https://accounts.google.com')
        return htmlResponse(`<p>${request.method}</p>
          <button onclick="opener.postMessage('done','https://login.example.test'); window.close()">Finish</button>`)
      if (url.host !== 'login.example.test') return new Response('', { status: 404 })
      const html = request.method === 'POST' ? '<p>submitted</p>' :
        '<form method="post"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>login</button></form>'
      return htmlResponse(html)
    })
  }, partition)
  await openBrowser(sidebar('浏览器'), initial)
}

async function openBrowser(trigger, url) {
  ;[browser] = await Promise.all([app.context().waitForEvent('page'), trigger.click()])
  await browser.getByRole('tab').first().waitFor()
  if (url) await activePage(url)
  else await browser.locator('.home').waitFor()
  web = app.context().pages().find(p => p.url() === url)
}

async function activePage(url) {
  await browser.waitForFunction(url => document.querySelector('[aria-label=地址栏]').value === url, url)
  await browser.getByRole('tab', { selected: true, name: new URL(url).pathname, exact: true }).waitFor()
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
    .filter(v => v.getVisible()).map(v => v.webContents.getURL()).filter(url => url.startsWith('http:'))), [url])
}

async function accountMenu(view) {
  await sidebar('切换侧栏').click()
  const width = (await host.locator('.app-view').boundingBox()).width
  await view.waitForFunction(w => innerWidth === w, width)
  await host.locator('.workspace').click()
  const menu = host.locator('#user-menu')
  const bounds = await menu.boundingBox()
  await view.waitForFunction(w => innerWidth < w, width)
  assert.equal(await host.locator('.app-view > img').count(), 0)
  const left = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
    .filter(v => v.getVisible()).map(v => v.getBounds().x))
  assert.ok(left.length && left.every(x => x >= bounds.x + bounds.width))
  await host.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await view.waitForFunction(w => innerWidth === w, width)
  await sidebar('切换侧栏').click()
}

async function settings() {
  await host.locator('.workspace').click()
  await host.locator('#user-menu button:has-text("设置")').click()
  const prefs = host.locator('.prefs')
  await prefs.locator('nav').getByText('应用配置').click()
  await prefs.locator('.app-entry[title=浏览器]').click()
  await prefs.getByLabel('默认网页', { exact: true }).waitFor()
  return prefs
}

async function closeBrowser() {
  await Promise.all([browser.waitForEvent('close'), host.locator('[aria-label=关闭浏览器]').click()])
}

async function go(url) {
  const address = browser.getByLabel('地址栏')
  await address.fill(url)
  if (!web) [web] = await Promise.all([app.context().waitForEvent('page'), address.press('Enter')])
  else await address.press('Enter')
  await web.waitForURL(url)
}

async function checkBrowserAssistant(initial) {
  await host.evaluate(url => window.desktop.call('saveConnection', {
    kind: 'api', id: '', name: '网页问答测试', url, model: 'browser-test', key: '', primary: true, remember: true,
  }), site)
  await app.close()
  await start(initial)
  await go(site + '/context?token=url-secret')
  await web.locator('#quote').evaluate(node => getSelection().selectAllChildren(node))
  await title('浏览器助手').click()
  const panel = host.locator('#right-panel-assistant')
  const input = panel.getByLabel('输入消息')
  async function expectDirectReply(n) {
    await panel.getByText('网页回答 ' + n, { exact: true }).waitFor()
    assert.equal(await panel.getByRole('button', { name: '确认发送', exact: true }).count(), 0)
    assert.equal(questions.length, n)
  }
  await panel.getByText('选中这一段', { exact: true }).waitFor()
  assert.equal(questions.length, 0)
  await panel.getByRole('button', { name: '概括网页', exact: true }).click()
  await expectDirectReply(1)
  const first = questions[0].messages.at(-1).content
  assert.match(first, /概括当前网页的要点/)
  assert.match(first, /当前页面正文/)
  assert.match(first, /"selection":"选中这一段"/)
  assert.doesNotMatch(first, /secret/)
  assert.equal(questions[0].tools, undefined)
  const quote = panel.locator('.reading-context .article-quote')
  await quote.waitFor({ state: 'hidden' })
  const line = await web.locator('p').first().boundingBox()
  await web.mouse.move(line.x + 1, line.y + line.height / 2)
  await web.mouse.down()
  await web.mouse.move(line.x + line.width - 1, line.y + line.height / 2, { steps: 8 })
  await web.mouse.up()
  await quote.getByText('当前页面正文', { exact: true }).waitFor()
  await web.locator('#quote').click({ clickCount: 3 })
  await quote.getByText('选中这一段', { exact: true }).waitFor()
  await input.fill('解释这段话')
  await quote.getByText('选中这一段', { exact: true }).waitFor()
  assert.equal(questions.length, 1)
  await web.locator('#quote').click()
  await quote.waitFor({ state: 'hidden' })
  await web.keyboard.press('ControlOrMeta+a')
  await quote.getByText('当前页面正文 选中这一段', { exact: true }).waitFor()
  await panel.getByTitle('清除选文').click()
  await web.locator('textarea').click({ clickCount: 3 })
  assert.equal(await quote.count(), 0)
  assert.equal(await input.inputValue(), '解释这段话')
  await app.evaluate(({ Menu }) => {
    // Exercise Chromium's real context-menu event without showing a native popup.
    Menu.prototype.popup = function () {
      const item = this.items.find(item => item.label.includes('浏览器助手'))
      item?.click()
    }
  })
  await web.locator('#quote').evaluate(node => getSelection().setBaseAndExtent(node.firstChild, 0, node.firstChild, 2))
  await web.locator('#quote').click({ button: 'right', position: { x: 8, y: 8 } })
  await panel.locator('.reading-context').getByText('选中', { exact: true }).waitFor()
  await panel.getByTitle('清除选文').click()
  await web.locator('img').click({ button: 'right' })
  await panel.getByText('网页图片.jpg').waitFor()
  await panel.locator('.web-page').click()
  await input.fill('图里有什么？')
  await title('新建标签页').click()
  if (initial) await activePage(initial)
  else await browser.locator('.home').waitFor()
  await panel.getByText('网页回答 1').waitFor({ state: 'hidden' })
  if (initial) assert.equal(await input.inputValue(), '')
  else await panel.getByText('打开网页后即可提问').waitFor()
  assert.equal(await panel.getByText('网页图片.jpg').count(), 0)
  await browser.getByRole('tab', { name: '网页测试' }).click()
  await panel.getByText('网页图片.jpg').waitFor()
  assert.equal(await input.inputValue(), '图里有什么？')
  await captureApp('browser-assistant', await panel.boundingBox(), true)
  await input.press('Enter')
  await expectDirectReply(2)
  const second = questions[1].messages.at(-1).content
  assert.match(second[0].text, /图里有什么？/)
  assert.doesNotMatch(second[0].text, /网页测试|当前页面正文|选中这一段|secret/)
  assert.match(second[1].image_url.url, /^data:image\/jpeg;base64,/)
  assert.equal(questions[1].messages.at(-2).content, '网页回答 1')
  await web.locator('p').first().click({ clickCount: 3 })
  await quote.getByText('当前页面正文', { exact: true }).waitFor()
  await input.fill('用一句话回答')
  await panel.getByTitle('发送', { exact: true }).click()
  await expectDirectReply(3)
  assert.match(questions[2].messages.at(-1).content, /用一句话回答/)
  assert.match(questions[2].messages.at(-1).content, /"selection":"当前页面正文"/)
  await quote.waitFor({ state: 'hidden' })
  await captureApp('browser-direct-send', await panel.boundingBox(), true)
  assert.ok(!(await host.evaluate(() => window.desktop.call('history'))).some(row => row.app === 'browser'))
  await web.locator('img').evaluate(async (img, src) => {
    img.src = src
    await img.decode()
  }, site.replace('127.0.0.1', 'localhost') + '/chart.svg')
  await web.locator('img').click({ button: 'right' })
  await panel.getByText('网页图片.jpg').waitFor()
  assert.ok(await panel.locator('.attachment img').evaluate(async img => {
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0, 10, 10)
    const [red, green, blue] = ctx.getImageData(5, 5, 1, 1).data
    return red < 25 && green < 25 && blue > 230
  }))
  await web.evaluate(() => history.pushState({}, '', '/new-document'))
  await panel.getByText('网页图片.jpg').waitFor({ state: 'hidden' })
  await panel.getByText('网页回答 2').waitFor({ state: 'hidden' })
  await input.fill('未发送的草稿')
  await go(site + '/next')
  await activePage(site + '/next')
  assert.equal(await input.inputValue(), '')
}

async function checkBookmarks() {
  // Serve public-site fixtures in the test process, without live DNS or network requests.
  await app.evaluate(() => {
    const { Readable } = process.getBuiltinModule('node:stream')
    const dns = process.getBuiltinModule('node:dns/promises')
    const https = process.getBuiltinModule('node:https')
    dns.lookup = async () => [{ address: '1.1.1.1', family: 4 }]
    globalThis.iconRequests = []
    https.get = (url, options, done) => {
      globalThis.iconRequests.push(url.href)
      const svg = url.pathname === '/mark.svg'
      const text = svg ? '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="31" fill="red"/></svg>'
        : url.hostname === 'example.test' ? '<link rel="shortcut icon" href="/mark.svg">' : '<title>山野徒步</title>'
      const response = Readable.from([Buffer.from(text)])
      response.headers = { 'content-type': svg ? 'image/svg+xml' : 'text/html' }
      response.statusCode = url.pathname === '/favicon.ico' ? 404 : 200
      done(response)
      return response
    }
    process.getBuiltinModule('node:module').syncBuiltinESMExports()
  })
  await host.evaluate(url => window.desktop.call('saveConnection', {
    kind: 'api', id: '', name: '图标测试', url, model: 'icon-test', key: '', primary: true, remember: true,
  }), site)
  const star = title('收藏当前网页')
  const [bookmarks] = await Promise.all([app.context().waitForEvent('page'), star.click()])
  const address = bookmarks.getByRole('textbox', { name: '网址' })
  const name = bookmarks.getByLabel('标题', { exact: true })
  const save = bookmarks.getByRole('button', { name: '保存', exact: true })
  const add = bookmarks.getByRole('button', { name: '添加网页' })
  assert.equal(await address.inputValue(), site + '/link')
  assert.equal(await name.inputValue(), '/link')
  await bookmarks.keyboard.press('Escape')
  await add.waitFor()
  assert.equal(await bookmarks.getByRole('link').count(), 0)
  await captureApp('bookmarks-empty')
  await sidebar('浏览器').click()
  await star.click()
  await name.fill('项目指南')
  await save.click()
  await add.click()
  await address.fill('javascript:alert(1)')
  await save.click()
  await bookmarks.getByRole('alert').waitFor()
  await address.fill(site + '/link')
  await save.click()
  await bookmarks.getByText('这个网址已收藏').waitFor()
  await address.fill('Example.test/docs')
  await save.click()
  await bookmarks.locator('img.site-icon').waitFor()
  assert.equal(iconPrompts.length, 0)
  await bookmarks.getByRole('button', { name: '编辑 example.test' }).click()
  await name.fill('Design Notes')
  await address.fill('example.test/notes?q=1#start')
  await save.click()
  await add.click()
  await address.fill('hiking.test/private?token=secret')
  await name.fill('下周出行')
  await save.click()
  await bookmarks.locator('img.site-icon').nth(1).waitFor()
  assert.equal(iconPrompts.length, 1)
  assert.deepEqual(JSON.parse(iconPrompts[0].messages.at(-1).content), { domain: 'hiking.test', theme: '山野徒步' })
  assert.doesNotMatch(JSON.stringify(iconPrompts), /secret|private|下周出行/)
  assert.deepEqual(await app.evaluate(() => globalThis.iconRequests), [
    'https://example.test/', 'https://example.test/mark.svg', 'https://hiking.test/', 'https://hiking.test/favicon.ico',
  ])
  const search = bookmarks.getByLabel('搜索收藏')
  await search.fill('DESIGN')
  assert.equal(await bookmarks.getByRole('link').count(), 1)
  await search.fill('notes?q=1')
  assert.equal(await bookmarks.getByRole('link').getAttribute('href'), 'https://example.test/notes?q=1#start')
  await search.fill('没有这条收藏')
  await bookmarks.getByText('没有匹配的收藏').waitFor()
  await search.clear()
  await captureApp('bookmarks')
  await bookmarks.getByTitle('画廊').click()
  await bookmarks.locator('.gallery').waitFor()
  await captureApp('bookmarks-gallery')
  await Promise.all([bookmarks.waitForEvent('close'), host.getByLabel('关闭网页收藏', { exact: true }).click()])
  await sidebar('浏览器').click()
  const [again] = await Promise.all([app.context().waitForEvent('page'), star.click()])
  await again.getByRole('dialog', { name: '编辑收藏' }).waitFor()
  assert.equal(await again.getByLabel('标题').inputValue(), '项目指南')
  await again.getByText('取消', { exact: true }).click()
  assert.equal(await again.locator('.gallery img.site-icon').count(), 2)
  assert.equal(await app.evaluate(() => globalThis.iconRequests.length), 4)
  assert.equal(iconPrompts.length, 1)
  await again.getByTitle('列表', { exact: true }).click()
  await again.getByText('https://example.test/notes?q=1#start').waitFor()
  await again.getByRole('button', { name: '编辑 Design Notes' }).click()
  await again.getByText('删除收藏').click()
  await again.getByRole('button', { name: '删除', exact: true }).click()
  await again.getByText('Design Notes').waitFor({ state: 'hidden' })
  await again.getByTitle('画廊').click()
  await again.getByRole('link', { name: /项目指南/ }).click()
  await browser.getByRole('tab').nth(2).waitFor()
  await activePage(site + '/link')
  assert.equal(await browser.getByRole('tab').count(), 3)
}

async function loginPopup() {
  await go('https://login.example.test/popup')
  const open = async name => {
    const [popup] = await Promise.all([app.context().waitForEvent('page'), web.getByText(name, { exact: true }).click()])
    await popup.getByText('Finish').waitFor()
    assert.equal(await browser.getByRole('tab').count(), 1)
    return popup
  }
  const popup = await open('Sign in')
  assert.deepEqual(await popup.evaluate(() => [!!opener, typeof window.awh, typeof window.desktop, typeof window.require]),
    [true, 'undefined', 'undefined', 'undefined'])
  assert.ok(await app.evaluate(({ BrowserWindow, session }, partition) => {
    const child = BrowserWindow.getAllWindows().find(w => w.getParentWindow())
    const prefs = child?.webContents.getLastWebPreferences()
    return child && child.webContents.session === session.fromPartition(partition) && !prefs.preload &&
      prefs.sandbox && prefs.contextIsolation && !prefs.nodeIntegration && prefs.webSecurity
  }, partition))
  assert.ok(await popup.evaluate(() => window.open('https://login.example.test/') === null))
  await Promise.all([popup.waitForEvent('close'), popup.getByText('Finish').click()])
  await web.waitForFunction(() => document.title === 'signed in')
  const cancel = await open('POST')
  await cancel.getByText('POST').waitFor()
  await cancel.close()
  assert.equal(await web.title(), 'signed in')
  assert.equal(await browser.getByLabel('地址栏').inputValue(), web.url())
  const pending = await open('Sign in')
  await Promise.all([pending.waitForEvent('close'), browser.getByRole('button', { name: /^关闭标签页 / }).last().click()])
  await browser.locator('.home').waitFor()
  web = undefined
}

async function submit(secret, open = false) {
  await go('https://login.example.test/')
  await web.locator('[name=user]').fill(user)
  await web.locator('[name=pass]').fill(secret)
  if (open) [vault] = await Promise.all([app.context().waitForEvent('page'), web.getByText('login').click()])
  else await web.getByText('login').click()
  await web.getByText('submitted').waitFor()
}

// Hidden child views don't reliably produce Playwright compositor screenshots on Windows.
async function captureApp(name, rect, workspace = false) {
  const data = await app.evaluate(async ({ BrowserWindow }, { rect, workspace }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const view = workspace ? win : win.contentView.children.find(v =>
      v.getVisible() && v.webContents.getURL() === 'awh://app/')
    await view.webContents.executeJavaScript('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
    return (await view.webContents.capturePage(rect, { stayHidden: true, stayAwake: true })).toDataURL()
  }, { rect: rect && Object.fromEntries(Object.entries(rect).map(([key, n]) => [key, Math.round(n)])), workspace })
  assert.ok(data.startsWith('data:image/png;base64,'))
  writeFileSync('test-results/' + name + '.png', Buffer.from(data.split(',')[1], 'base64'))
}

async function checkHistory() {
  const history = () => browser.locator('header').getByTitle('历史记录', { exact: true })
  const rows = () => browser.locator('.history .visit')
  const search = () => browser.getByLabel('搜索历史记录')
  async function checkCaret(field) {
    await field.focus()
    // With no inner padding, rounded input corners clip the caret at either end.
    assert.equal(await field.evaluate(el => getComputedStyle(el).borderRadius), '0px')
  }
  await checkCaret(browser.getByLabel('地址栏'))
  await checkCaret(browser.getByLabel('搜索或输入网址'))
  await history().click()
  await browser.getByText('暂无历史记录').waitFor()
  await checkCaret(search())
  await search().fill('网页')
  await search().press('Home')
  await search().press('Delete')
  assert.equal(await search().inputValue(), '页')
  await search().press('End')
  await search().press('Backspace')
  assert.equal(await search().inputValue(), '')
  await checkCaret(search())
  await browser.getByLabel('关闭标签页 历史记录').click()
  await go(site + '/sign-in')
  await activePage(site + '/sign-in')
  await go(site + '/context?token=url-secret')
  await web.locator('#quote').waitFor()
  await go(site + '/context')
  await web.locator('#quote').waitFor()
  await web.evaluate(() => history.pushState({}, '', '/chapter'))
  // CDP key events skip Electron's before-input-event. Exercise the native shortcut path.
  await app.evaluate(({ webContents }) => {
    const page = webContents.getAllWebContents().find(w => w.getURL().endsWith('/chapter'))
    page.sendInputEvent({ type: 'keyDown', keyCode: 'H', modifiers: ['control'] })
    page.sendInputEvent({ type: 'keyUp', keyCode: 'H', modifiers: ['control'] })
  })
  await rows().first().getByText(site + '/chapter').waitFor()
  assert.equal(await rows().count(), 3)
  assert.doesNotMatch(await browser.locator('.history').innerText(), /secret/)
  await history().click()
  assert.equal(await browser.getByRole('tab', { name: '历史记录' }).count(), 1)
  await captureApp('browser-history')
  await app.close()
  await start()
  await history().click()
  await rows().first().waitFor()
  assert.equal(await rows().count(), 3)
  await search().fill('网页测试')
  assert.equal(await rows().count(), 2)
  await search().fill('/CHAPTER')
  await rows().getByTitle('删除记录').click()
  await browser.getByText('没有找到匹配的网页').waitFor()
  await search().fill('/sign-in')
  ;[web] = await Promise.all([app.context().waitForEvent('page'), rows().locator('.open').click()])
  await activePage(site + '/sign-in')
  await history().click()
  await answer(0)
  await browser.getByText('清空历史记录').click()
  await browser.evaluate(() => window.awh.builtin('browse', 'history'))
  assert.equal(await rows().count(), 3)
  await answer(1)
  await browser.getByText('清空历史记录').click()
  await browser.getByText('暂无历史记录').waitFor()
  await browser.getByRole('tab', { name: '/sign-in' }).click()
  await go(site + '/status')
  await web.getByText('active').waitFor()
  await title('清除浏览数据').click()
  await browser.locator('.home').waitFor()
  web = undefined
  await history().click()
  await browser.getByText('暂无历史记录').waitFor()
  await browser.getByLabel('关闭标签页 历史记录').click()
}

async function checkBrowser() {
  const partitionPath = await app.evaluate(({ session }, id) => session.fromPartition(id).storagePath, partition)
  const snapshot = join(partitionPath, 'awh-tabs.json')
  assert.ok(await title('收藏当前网页').isDisabled())
  await captureApp('browser-home')
  await go(site + '/sign-in')
  await accountMenu(web)
  await activePage(site + '/sign-in')
  const browserId = await detach(app, host, '浏览器')
  const planner = app.context().pages().find(p => p !== browser && p.url() === 'awh://app/') ??
    await app.context().waitForEvent('page', p => p.waitForURL('awh://app/').then(() => true, () => false))
  await planner.locator('.planner').waitFor()
  const urls = await app.evaluate(({ BaseWindow }, id) => BaseWindow.fromId(id).contentView.children
    .filter(view => view.getVisible()).map(view => view.webContents.getURL()), browserId)
  assert.deepEqual(urls, ['awh://app/', site + '/sign-in'])
  await dock(app, host, browserId, '浏览器')
  await activePage(site + '/sign-in')
  assert.deepEqual(await web.evaluate(() => [typeof window.awh, typeof window.desktop, typeof window.require]),
    ['undefined', 'undefined', 'undefined'])
  const [linked] = await Promise.all([app.context().waitForEvent('page'), web.getByText('next').click()])
  await linked.getByText('active').waitFor()
  await activePage(site + '/next')
  assert.equal(await browser.getByRole('tab').count(), 2)
  await browser.getByRole('tab').first().click()
  await activePage(site + '/sign-in')
  await browser.getByRole('button', { name: '关闭标签页 /next' }).click()
  await go(site + '/next')
  await title('后退').click()
  await web.waitForURL(site + '/sign-in')
  await title('前进').click()
  await web.waitForURL(site + '/next')
  await sidebar('工作规划').click()
  await host.waitForSelector('.tab.live:has-text("工作规划")')
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
    .some(view => view.getVisible() && view.webContents.getURL().startsWith('http://'))), false)
  await sidebar('浏览器').click()
  await assert.rejects(browser.evaluate(() => window.awh.builtin('browse', { url: 'file:///tmp/test' })), /仅支持/)
  await loginPopup()
  await go('https://login.example.test/')
  await web.locator('[name=pass]').evaluate(el => el.autocomplete = 'one-time-code')
  await web.getByText('login').click()
  await web.getByText('submitted').waitFor()
  assert.equal((await prompts()).length, 0)
  await submit(password)
  assert.equal((await prompts()).length, 1)
  assert.match((await prompts())[0], /https:\/\/login.example.test/)
  assert.ok(!existsSync(database))
  await answer(1)
  await submit(password, true)
  await field('主密码').fill(master)
  await field('确认主密码').fill('different')
  await button('创建密码箱').click()
  await vault.getByRole('alert').waitFor()
  await field('确认主密码').fill(master)
  await button('创建密码箱').click()
  await vault.getByRole('dialog', { name: '保存浏览器登录' }).waitFor()
  assert.equal(await field('账号').inputValue(), user)
  assert.equal(await field('网站').inputValue(), 'https://login.example.test')
  assert.equal(await field('密码').inputValue(), password)
  await button('保存').click()
  await vault.locator('.details').waitFor()
  await accountMenu(vault)
  await vault.locator('.details').waitFor()
  await vault.locator('aside').getByRole('button', { name: '收藏' }).click()
  await host.evaluate(() => window.desktop.call('navigate', 'vault', -1))
  await vault.locator('.details').waitFor()
  await captureApp('vault-detail')
  assert.ok(!await vault.locator('.details').innerText().then(text => text.includes(password)))
  for (const secret of [user, password, master, 'login.example.test'])
    assert.ok(!readFileSync(database).includes(secret))
  await assert.rejects(browser.evaluate(() => window.awh.builtin('copyLogin', 'forbidden')), /无权/)
  await assert.rejects(vault.evaluate(() => window.awh.builtin('browse', { url: 'https://example.test' })), /无权/)
  await sidebar('浏览器').click()
  await button('解锁').waitFor()
  await submit('replacement test password')
  await field('主密码').fill(master)
  await button('解锁').click()
  await button('更新密码').click()
  await vault.locator('.details').waitFor()
  await host.evaluate(() => window.desktop.call('navigate', 'vault', 1))
  await vault.locator('.details').waitFor()
  assert.equal(await vault.locator('.rail-link').count(), 1)
  await app.close()
  await start()
  await go(site + '/status')
  await web.getByText('active').waitFor()
  for (let i = 0; i < 12; i++) await title('新建标签页').click()
  await browser.getByRole('tab').nth(12).waitFor()
  const lastTab = await browser.locator('.tab:has([aria-selected=true])').boundingBox()
  assert.ok(lastTab.x + lastTab.width <= (await title('新建标签页').boundingBox()).x)
  await answer(1)
  await title('清除浏览数据').click()
  await browser.getByRole('tab').nth(1).waitFor({ state: 'detached' })
  await browser.locator('.home').waitFor()
  web = undefined
  await go(site + '/status')
  await web.getByText('guest').waitFor()
  ;[vault] = await Promise.all([app.context().waitForEvent('page'), title('打开密码箱').click()])
  await field('主密码').fill('wrong')
  await button('解锁').click()
  await vault.getByRole('alert').waitFor()
  await field('主密码').fill(master)
  await button('解锁').click()
  await vault.getByTitle('显示密码').click()
  await vault.getByText('replacement test password').waitFor()
  await vault.getByTitle('删除账号').click()
  await button('删除').click()
  await button('添加第一个账号').waitFor()
  await button('新建账号').click()
  await field('名称').fill('Manual')
  await field('账号').fill('test')
  await button('生成').click()
  assert.equal((await field('密码').inputValue()).length, 24)
  await button('保存').click()
  await vault.getByTitle('收藏', { exact: true }).click()
  await vault.locator('button[title=收藏][aria-pressed=true]').waitFor()
  await button('收藏').first().click()
  const search = vault.getByPlaceholder('搜索名称、网站或账号')
  await search.fill('no results')
  await vault.getByText('没有匹配的账号').waitFor()
  await search.clear()
  await button('编辑').click()
  await field('名称').fill('Edited')
  await button('保存').click()
  await vault.getByRole('heading', { name: 'Edited' }).waitFor()
  await host.evaluate(() => window.desktop.call('theme', 'dark', true, true))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(990, 680))
  await vault.waitForFunction(() => innerWidth < 790 && document.documentElement.dataset.awhTheme === 'dark')
  assert.ok(await vault.evaluate(() => document.querySelector('.columns').scrollWidth <= innerWidth))
  await captureApp('vault-dark')
  await vault.getByTitle('锁定密码箱').click()
  await button('解锁').waitFor()
  await closeBrowser()
  assert.ok(!existsSync(snapshot))
  const prefs = await settings()
  const homepage = prefs.getByLabel('默认网页', { exact: true })
  await homepage.fill('javascript:alert(1)')
  await homepage.press('Enter')
  await prefs.getByRole('alert').waitFor()
  await homepage.fill(site + '/home')
  await homepage.press('Enter')
  await prefs.getByRole('button', { name: '恢复上次的标签页' }).click()
  await prefs.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)))
  await captureApp('browser-settings', await prefs.boundingBox(), true)
  const launch = prefs.getByRole('button', { name: '打开浏览器' })
  await openBrowser(launch, site + '/home')
  await go(site + '/one')
  ;[web] = await Promise.all([app.context().waitForEvent('page'), title('新建标签页').click()])
  await activePage(site + '/home')
  await go(site + '/two')
  await browser.getByRole('tab').first().click()
  await activePage(site + '/one')
  await captureApp('browser-tabs', await browser.locator('.chrome').boundingBox())
  await app.close()

  await start(site + '/one')
  await browser.getByRole('tab', { name: '/two', exact: true }).waitFor()
  assert.deepEqual(await browser.getByRole('tab').allTextContents(), ['/one', '/two'])
  await browser.getByRole('tab').first().press('ArrowRight')
  await activePage(site + '/two')
  // Closing the active app also opens the adjacent planner for the first time.
  await Promise.all([app.context().waitForEvent('page'), closeBrowser()])
  await openBrowser(sidebar('浏览器'), site + '/two')
  assert.ok(existsSync(snapshot))
  await title('主页').click()
  await activePage(site + '/home')
  await browser.getByRole('button', { name: '关闭标签页 /home' }).click()
  await activePage(site + '/one')
  await browser.getByRole('button', { name: '关闭标签页 /one' }).click()
  await activePage(site + '/home')
  await answer(1)
  await title('清除浏览数据').click()
  await browser.locator('.home').waitFor()
  assert.ok(!existsSync(snapshot))
  web = undefined
  await go(site + '/last')
  await title('新建标签页').click()
  await browser.getByRole('tab').nth(1).waitFor()
  await closeBrowser()
  assert.ok(existsSync(snapshot))
  const again = await settings()
  assert.equal(await again.getByLabel('默认网页', { exact: true }).inputValue(), site + '/home')
  await again.getByRole('button', { name: '打开默认网页' }).click()
  await openBrowser(again.getByRole('button', { name: '打开浏览器' }), site + '/home')
  assert.equal(await browser.getByRole('tab').count(), 1)
  assert.ok(!existsSync(snapshot))
  await closeBrowser()

  // A cold link launch should skip the configured homepage. Further clicks keep the first tab.
  const [ideas] = await Promise.all([app.context().waitForEvent('page'), sidebar('灵感收集').click()])
  await ideas.waitForFunction(() => !!window.awh)
  await host.locator('.tab.live').getByText('灵感收集', { exact: true }).waitFor()
  await assert.rejects(ideas.evaluate(() => window.awh.builtin('open', 'file:///private')), /仅支持/)
  await assert.rejects(ideas.evaluate(() => window.awh.builtin('open', 'https://user:pass@example.org/')), /仅支持/)
  ;[browser] = await Promise.all([
    app.context().waitForEvent('page'), ideas.evaluate(url => window.awh.builtin('open', url), site + '/article'),
  ])
  await activePage(site + '/article')
  assert.equal(await browser.getByRole('tab').count(), 1)
  await assert.rejects(ideas.evaluate(url => window.awh.builtin('open', url), site), /无权/)
  await sidebar('灵感收集').click()
  await ideas.evaluate(url => {
    const link = document.createElement('a')
    link.href = url
    link.textContent = '测试链接'
    link.target = '_blank'
    link.style.cssText = 'position:fixed;top:20px;left:20px;z-index:9999'
    document.body.append(link)
    link.click()
  }, site + '/link')
  await ideas.getByText('测试链接').click()
  await activePage(site + '/link')
  assert.equal(await browser.getByRole('tab').count(), 2)
  assert.equal(await host.locator('.tab').getByText('浏览器', { exact: true }).count(), 1)
  await checkBookmarks()
}

try {
  await start()
  const onlyAssistant = process.argv.includes('--assistant')
  const onlyHistory = process.argv.includes('--history')
  if (!onlyAssistant) await checkHistory()
  if (!onlyHistory) {
    if (!onlyAssistant) {
      await app.close()
      await start()
      await checkBrowser()
    }
    await checkBrowserAssistant(onlyAssistant ? '' : site + '/home')
  }
  assert.deepEqual(errors, [])
  console.log(onlyHistory ? '历史记录测试通过' : onlyAssistant ? '浏览器助手测试通过' : '浏览器、网页收藏、浏览器助手和密码箱桌面测试通过')
} finally {
  await app?.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
