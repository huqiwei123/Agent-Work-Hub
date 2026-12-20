import { _electron as electron } from 'playwright-core'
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
const server = createServer((request, response) => {
  const signed = request.headers.cookie?.includes('sample=kept')
  if (request.url === '/sign-in') response.setHeader('Set-Cookie', 'sample=kept; HttpOnly; SameSite=Lax; Max-Age=86400; Path=/')
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  response.end('<p>' + (signed ? 'active' : 'guest') + '</p><a href="/next" target="_blank">next</a>')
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

async function start() {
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
      if (new URL(request.url).host !== 'login.example.test') return new Response('', { status: 404 })
      const html = request.method === 'POST' ? '<p>submitted</p>' :
        '<form method="post"><input name="user" autocomplete="username"><input name="pass" type="password" autocomplete="current-password"><button>login</button></form>'
      return new Response(html, { headers: { 'Content-Type': 'text/html' } })
    })
  }, partition)
  ;[browser] = await Promise.all([app.context().waitForEvent('page'), sidebar('浏览器').click()])
  await browser.locator('.home').waitFor()
  web = undefined
}

async function go(url) {
  const address = browser.getByLabel('地址栏')
  await address.fill(url)
  if (!web) [web] = await Promise.all([app.context().waitForEvent('page'), address.press('Enter')])
  else await address.press('Enter')
  await web.waitForURL(url)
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
  await browser.screenshot({ path: 'test-results/browser-home.png', scale: 'css' })
  await go(site + '/sign-in')
  assert.deepEqual(await web.evaluate(() => [typeof window.awh, typeof window.desktop, typeof window.require]),
    ['undefined', 'undefined', 'undefined'])
  await web.getByText('next').click()
  await web.waitForURL(site + '/next')
  await web.getByText('active').waitFor()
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
  assert.equal(await vault.locator('.rail-link').count(), 1)
  await app.close()
  await start()
  await go(site + '/status')
  await web.getByText('active').waitFor()
  await answer(1)
  await title('清除浏览数据').click()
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
  assert.deepEqual(errors, [])
  console.log('浏览器会话、隔离、保存授权和密码箱桌面测试通过')
} finally {
  await app?.close()
  server.close()
  rmSync(root, { recursive: true, force: true })
}
