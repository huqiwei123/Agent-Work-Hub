import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/work-'))
const exe = process.env.AWH_EXE || require('electron')
writeFileSync(join(root, 'workspace.txt'), root)
let app, page
async function run() {
  app = await electron.launch({
    executablePath: exe,
    args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root },
    timeout: 16000,
  })
  app.context().on('page', (child) => {
    child.on('pageerror', (err) => console.error('app failed:', String(err)))
    child.on('console', (m) => {
      if (m.type() === 'error') console.error('app console:', m.text().slice(0, 250))
    })
  })
  app.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('该应用没有所需的存储权限'))
      console.error('main:', m.text())
  })
  page = await app.firstWindow({ timeout: 6500 })
  page.setDefaultTimeout(4800)
  page.on('pageerror', (e) => console.log('error', String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await page.waitForSelector('.hero')
}
const shot = async (name) => {
  await page.waitForTimeout(240)
  await page.screenshot({ path: 'test-results/' + name + '.png', scale: 'css' })
}
const click = async (selector) => page.locator(selector).first().click()
const go = (name) => click('.sidebar button:has-text("' + name + '")')
try {
  await run()
  await shot('home')
  await click('[title=新建待办]')
  await page.fill('input[placeholder=输入标题]', '本地保存验证')
  await click('.modal .primary')
  await page.getByText('本地保存验证').first().waitFor()
  await go('应用市场')
  await shot('market')
  await click('.meet .primary')
  await page.fill('input[placeholder*=清单名称]', '出差准备')
  await page.fill('textarea[placeholder*=初始事项]', '整理文件')
  await click('.modal .primary')
  await click('[title=管理出差准备]')
  await click('.modal .primary')
  await go('出差准备')
  await page.waitForTimeout(500)
  const custom = app
    .context()
    .pages()
    .find((w) => w.url().startsWith('awh:'))
  await custom.getByText('整理文件').first().waitFor({ timeout: 3000 })
  await custom.locator('.box').first().click()
  await custom.getByText('累计 1 天').first().waitFor({ timeout: 3000 })
  await click('[aria-label=关闭出差准备]')
  await go('应用市场')
  await click('[title=管理智能笔记]')
  await click('.modal .btn.danger')
  await page.locator('.sidebar button:has-text("智能笔记")').waitFor({ state: 'hidden' })
  await click('[title=管理智能笔记]')
  await click('.modal .primary')
  await page.locator('.sidebar button:has-text("智能笔记")').waitFor()
  await go('工作规划')
  await page.waitForTimeout(550)
  await click('button.aik')
  await click('button:has-text("帮我安排今天")')
  await shot('planner')
  if (await page.locator('.chatcard .primary').count()) {
    await click('.chatcard .primary')
    await page.locator('.answer').filter({ hasText: '添加到今天的日历' }).waitFor()
  }
  const planner = app
    .context()
    .pages()
    .find((p) => p.url().startsWith('awh:'))

  await planner.screenshot({ path: 'test-results/inside.png', scale: 'css' })
  assert.ok(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.some(
        (v) => v.getVisible() && v.getBounds().width > 350
      )
    )
  )
  await planner.getByText('本地保存验证').first().waitFor({ timeout: 3500 })
  await planner.getByText('新建任务').first().click({ timeout: 3000 })
  await page.locator('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await click('button.aik')
  await go('工作台')
  await click('.item')
  await page.waitForTimeout(400)
  const note = app
    .context()
    .pages()
    .filter((p) => p.url().startsWith('awh:'))
    .at(-1)
  await note.locator('.editor').waitFor({ timeout: 3000 })
  assert.equal(await note.locator('.editor input').first().inputValue(), 'AWH 产品规划书')
  console.log('opened recent note')
  await note.locator('.editor textarea').fill('本地笔记')
  await note.locator('.editor .primary').click()
  await note.getByText('本地笔记', { exact: false }).first().waitFor({ timeout: 3000 })
  const findApp = async () =>
    app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((w) => w.getURL().startsWith('awh://'))
        .map((w) => w.getURL())
    )

  await app.close()
  await run()
  await page.getByText('本地保存验证').first().waitFor()
  assert.equal(await page.locator('.item:has-text("AWH 产品规划书")').count(), 1)
  await go('应用市场')
  const dir = join(root, '.awh', 'apps', 'first-local')
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      id: 'first-local',
      version: '1.0.0',
      name: '本地测试',
      apiVersion: 1,
      entry: 'main.js',
      permissions: [],
    })
  )
  writeFileSync(join(dir, 'main.js'), 'document.body.textContent="ready"')
  await page.locator('[title=管理本地测试]').waitFor({ timeout: 7000 })
  assert.equal((await findApp()).length, 0)
  await click('[title=管理本地测试]')
  await shot('permission')
  await click('.modal .primary')
  await go('本地测试')
  await page.waitForTimeout(650)
  assert.equal((await findApp()).length, 1)
  const local = app
    .context()
    .pages()
    .find((p) => p.url().startsWith('awh:'))
  assert.equal(await local.locator('body').innerText(), 'ready')
  assert.equal(await local.evaluate(() => typeof window.require), 'undefined')
  assert.equal(
    await local.evaluate(() =>
      window.awh.read().then(
        () => false,
        () => true
      )
    ),
    true
  )
  writeFileSync(join(dir, 'main.js'), 'document.body.textContent="replacement"')
  await page.locator('.appList').getByText('本地测试').waitFor({ state: 'detached', timeout: 6000 })
  assert.equal((await findApp()).length, 0)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 730))
  await go('工作台')
  await shot('compact')
  await go('应用市场')
  await page.fill('[placeholder=搜索应用]', '并不存在的应用')
  await page.getByText('未找到匹配的应用', { exact: false }).waitFor()
  await shot('empty')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('输入关键词').waitFor()
  assert.ok(await page.getByPlaceholder('输入关键词').evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Escape')
  console.log('PASS workspace lifecycle')
} catch (e) {
  console.log(e)
  if (page && !page.isClosed()) {
    await shot('error')
    console.log((await page.locator('body').innerText()).slice(-280))
  }
  process.exitCode = 1
} finally {
  await app?.close()
}
