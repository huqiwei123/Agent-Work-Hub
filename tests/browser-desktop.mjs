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
const server = createServer((request, response) => {
  if (request.method === 'POST') {
    let input = ''
    request.on('data', chunk => input += chunk)
    request.on('end', () => {
      iconPrompts.push(JSON.parse(input))
      const content = JSON.stringify({ color: '#196397', path: 'M3 18L10 5L14 12L17 9L21 18Z' })
      response.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    return
  }
  const signed = request.headers.cookie?.includes('sample=kept')
  if (request.url === '/sign-in') response.setHeader('Set-Cookie', 'sample=kept; HttpOnly; SameSite=Lax; Max-Age=86400; Path=/')
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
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
  await bookmarks.screenshot({ path: 'test-results/bookmarks-empty.png', scale: 'css' })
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
  await bookmarks.screenshot({ path: 'test-results/bookmarks.png', scale: 'css' })
  await bookmarks.getByTitle('画廊').click()
  await bookmarks.locator('.gallery').waitFor()
  await bookmarks.screenshot({ path: 'test-results/bookmarks-gallery.png', scale: 'css' })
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

try {
  await start()
  const partitionPath = await app.evaluate(({ session }, id) => session.fromPartition(id).storagePath, partition)
  const snapshot = join(partitionPath, 'awh-tabs.json')
  assert.ok(await title('收藏当前网页').isDisabled())
  await browser.screenshot({ path: 'test-results/browser-home.png', scale: 'css' })
  await go(site + '/sign-in')
  await accountMenu(web)
  await activePage(site + '/sign-in')
  const [planner, browserId] = await Promise.all([
    app.context().waitForEvent('page', p => p.waitForURL('awh://app/').then(() => true, () => false)),
    detach(app, host, '浏览器'),
  ])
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
  await vault.screenshot({ path: 'test-results/vault-detail.png', scale: 'css' })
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
  await vault.screenshot({ path: 'test-results/vault-dark.png', scale: 'css' })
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
  await prefs.screenshot({ path: 'test-results/browser-settings.png', scale: 'css' })
  const launch = prefs.getByRole('button', { name: '打开浏览器' })
  await openBrowser(launch, site + '/home')
  await go(site + '/one')
  ;[web] = await Promise.all([app.context().waitForEvent('page'), title('新建标签页').click()])
  await activePage(site + '/home')
  await go(site + '/two')
  await browser.getByRole('tab').first().click()
  await activePage(site + '/one')
  await browser.locator('.chrome').screenshot({ path: 'test-results/browser-tabs.png', scale: 'css' })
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
  assert.deepEqual(errors, [])
  console.log('浏览器多标签、启动设置、会话恢复、隔离、网页收藏、保存授权和密码箱桌面测试通过')
} finally {
  await app?.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
