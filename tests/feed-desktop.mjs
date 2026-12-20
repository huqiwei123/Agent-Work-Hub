import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/feed-'))
writeFileSync(join(root, 'workspace.txt'), root)
const token = 'AWH-TEST-TOKEN'
const avatars = 'https://pbs.twimg.com/profile_images/123/'
let rssAvatar = 'field_normal.jpg'
let newer = false,
  app,
  page,
  reader
const errors = [],
  requests = [],
  messages = []
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  requests.push(url)
  if (url.pathname === '/chat/completions') {
    let body = ''
    for await (const chunk of req) body += chunk
    messages.push(JSON.parse(body))
    res.end(JSON.stringify({ choices: [{ message: { content: '模型回复 ' + messages.length } }] }))
    return
  }
  if (url.pathname === '/invalid') {
    res.end('<rss><channel><title>empty</title></channel></rss>')
    return
  }
  if (url.pathname === '/rss') {
    assert.equal(req.headers.authorization, undefined)
    res.end(
      `<rss version="2.0"><channel><title>Field Notes</title><image><url><![CDATA[${avatars}${rssAvatar}]]></url></image><item><link>https://x.com/fieldnotes/status/100</link><pubDate>${new Date().toUTCString()}</pubDate><description><![CDATA[<b>清晨的海边</b><img src="https://example.org/leak">]]></description></item><item><link>https://evil.example/fieldnotes/status/102</link><title>伪造链接</title></item></channel></rss>`
    )
    return
  }
  if (req.headers.authorization !== 'Bearer ' + token) {
    res.writeHead(401).end()
    return
  }
  const data = url.pathname.endsWith('/tweets')
    ? url.searchParams.has('since_id')
      ? newer
        ? [
            {
              id: '202',
              author_id: '42',
              text: '刚刚发布的消息',
              created_at: new Date().toISOString(),
            },
          ]
        : []
      : [
          {
            id: '201',
            author_id: '42',
            text: 'A day in sound. 一天的海浪声。',
            created_at: new Date().toISOString(),
            public_metrics: { like_count: 40 },
          },
          {
            id: '200',
            author_id: '42',
            text: '昨天的录音',
            created_at: new Date(Date.now() - 86400000).toISOString(),
          },
        ]
    : {
        id: '42',
        name: 'Orbit Research',
        username: 'orbit_lab',
        description: '声音实验室',
        profile_image_url: avatars + 'orbit_normal.jpg',
        verified: true,
      }
  res.end(JSON.stringify({ data }))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port
const button = (where, name) => where.getByRole('button', { name, exact: true })
const sidebar = (name) => page.locator('.sidebar').getByText(name, { exact: true }).first().click()
const card = () => page.locator('[data-app="x-feed"] .product')
async function start() {
  app = await electron.launch({
    executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
    args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root },
    timeout: 16000,
  })
  // Use the app icon as deterministic image bytes. No test should depend on the remote CDN.
  await app.context().route('https://pbs.twimg.com/**', (route) => {
    const request = route.request()
    assert.ok(request.url().startsWith(avatars))
    assert.equal(request.headers().authorization, undefined)
    assert.equal(request.headers().referer, undefined)
    if (request.url().endsWith('field_200x200.jpg')) return route.abort()
    return route.fulfill({
      path: 'local-apps/x-feed/icon.png',
      contentType: 'image/png',
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  app.context().on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await page.locator('.hero').waitFor()
}
async function enter() {
  await sidebar('X')
  await page.locator('.tab.live').getByText('X', { exact: true }).waitFor()
  reader = app
    .context()
    .pages()
    .find((p) => p.url().startsWith('awh:'))
  assert.ok(reader)
  reader.setDefaultTimeout(6000)
  await reader.locator('.x-welcome,.x-app').waitFor()
}
const snap = async (name) =>
  reader.screenshot({ path: 'test-results/x-' + name + '.png', scale: 'css' })
async function checkAvatar(scope, file) {
  const image = scope.locator('.portrait img[src="' + avatars + file + '"]').first()
  await image.waitFor()
  await image.evaluate((el) => el.decode())
  assert.ok(await image.evaluate((el) => el.naturalWidth > 0))
}

const menu = async (name) => {
  if (!(await reader.locator('.x-rail').isVisible())) await reader.getByTitle('订阅栏').click()
  await reader
    .locator('.x-rail')
    .getByText(name, { exact: name !== '未读' })
    .first()
    .click()
}
try {
  await start()
  assert.equal(await page.locator('.appList').getByText('X', { exact: true }).count(), 0)
  await sidebar('应用市场')
  await page.locator('.market .product').first().waitFor()
  assert.equal(await card().count(), 0)
  const upload = async () => {
    await app.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = original
        return { canceled: false, filePaths: [file] }
      }
    }, resolve('build/local-apps/x-feed/manifest.json'))
    await button(page, '上传应用').click()
    await card().getByText('本地应用', { exact: true }).waitFor()
  }
  await upload()
  await button(card(), '安装').click()
  await page.getByText(/联网读取已配置的推文/).waitFor()
  await button(page, '确认安装').click()
  await button(card(), '移除').waitFor()
  await enter()
  await snap('welcome')
  await reader.getByText('RSS 订阅源', { exact: true }).click()
  await page.locator('.modal input[type=url]').fill(url + '/invalid')
  await button(page, '添加订阅').click()
  await page.getByText(/订阅源中没有/).waitFor()
  assert.deepEqual(await reader.evaluate(async () => (await window.awh.feed('status')).ids), [])
  await page.locator('.modal input[type=url]').fill(url + '/rss?key=RSS-SECRET')
  await button(page, '测试连接').click()
  await page.getByText('已识别 1 条推文').waitFor()
  await button(page, '添加订阅').click()
  await reader.getByText('清晨的海边', { exact: true }).waitFor()
  assert.equal(await reader.locator('article .images img').count(), 0)
  await checkAvatar(reader.locator('article'), 'field_normal.jpg')
  await checkAvatar(reader.locator('.x-rail'), 'field_normal.jpg')
  rssAvatar = 'updated_normal.jpg'
  await reader.getByTitle('刷新', { exact: true }).click()
  await checkAvatar(reader.locator('article'), 'updated_200x200.jpg')
  assert.equal(await reader.locator('article').count(), 1)
  await reader.getByTitle('收藏', { exact: true }).click()
  await reader.getByTitle('翻译', { exact: true }).click()
  await page.getByText('尚未连接模型').waitFor()
  await button(page, '连接模型').click()
  const pref = page.locator('.prefs')
  await pref.getByLabel('地址类型').selectOption({ label: '完整地址' })
  await pref.getByLabel('完整请求地址').fill(url + '/chat/completions')
  await pref.getByLabel('模型名称').fill('test-model')
  await page.locator('.prefs form .primary').click()
  await pref.locator('fieldset:enabled .primary:disabled').waitFor()
  await page.keyboard.press('Escape')
  await pref.waitFor({ state: 'hidden' })
  await reader.getByTitle('翻译', { exact: true }).click()
  await page.locator('.excerpt').getByText('清晨的海边').waitFor()
  assert.equal(messages.length, 0)
  await button(page.locator('.modal'), '翻译').click()
  await reader.getByText('模型回复 1').waitFor()
  assert.equal(messages[0].tools, undefined)
  assert.equal(messages[0].model, 'test-model')
  assert.match(messages[0].messages[0].content, /仅返回翻译/)
  assert.deepEqual(messages[0].messages[1], { role: 'user', content: '清晨的海边' })
  await menu('同步设置')
  await button(reader, '管理数据源').click()
  await reader.getByText('第三方服务', { exact: true }).click()
  await page.locator('.modal input[type=url]').fill(url + '/2')
  await page.locator('.modal input[type=password]').fill(token)
  await button(page, '测试连接').click()
  await page.getByText('连接成功').waitFor()
  await button(page, '连接').click()
  await menu('添加订阅')
  await reader.getByPlaceholder(/输入 @用户名/).fill('@orbit_lab')
  await button(reader, '查找').click()
  await reader.getByText('声音实验室').waitFor()
  await checkAvatar(reader.locator('dialog'), 'orbit_200x200.jpg')
  const surface = await reader.locator('dialog:modal').evaluate((el) => {
    const style = getComputedStyle(el)
    return { clip: style.backgroundClip, filter: style.backdropFilter, shadow: style.boxShadow }
  })
  assert.equal(surface.clip, 'border-area, padding-box')
  assert.match(surface.filter, /blur\(/)
  assert.match(surface.shadow, /inset/)
  await button(reader.locator('dialog'), '新建分组').click()
  await reader.getByLabel('分组名称').fill('实验室')
  await button(reader, '创建分组').click()
  await reader.locator('dialog').getByRole('switch', { name: '特别关注' }).check()
  await button(reader, '确认订阅').click()
  await reader.getByText(/A day in sound/).waitFor()
  await snap('timeline')
  // Stub X in the isolated main process. Exercise the browser callback and real PKCE exchange logic.
  await app.evaluate(({ shell }) => {
    const original = globalThis.fetch
    const open = shell.openExternal
    globalThis.restoreX = () => {
      globalThis.fetch = original
      shell.openExternal = open
    }
    let challenge = ''
    shell.openExternal = async (address) => {
      const target = new URL(address)
      if (target.origin !== 'https://x.com' || target.pathname !== '/i/oauth2/authorize')
        throw Error('Unexpected authorization target')
      challenge = target.searchParams.get('code_challenge')
      const callback = new URL(target.searchParams.get('redirect_uri'))
      callback.searchParams.set('code', 'testcode')
      const invalid = await original(callback)
      if (invalid.status !== 400) throw Error('Missing OAuth state accepted')
      callback.searchParams.set('state', target.searchParams.get('state'))
      await original(callback)
    }
    globalThis.fetch = async (address, options) => {
      const u = new URL(address)
      if (u.origin !== 'https://api.x.com') return original(address, options)
      if (u.pathname === '/2/oauth2/token') {
        const value = options.body.get('code_verifier')
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
        if (
          Buffer.from(digest).toString('base64url') !== challenge ||
          options.body.get('code') !== 'testcode'
        )
          throw Error('Invalid challenge')
        return Response.json({ access_token: 'one-time-import' })
      }
      if (options.headers.Authorization !== 'Bearer one-time-import')
        throw Error('Wrong credentials')
      if (u.pathname === '/2/users/me')
        return Response.json({ data: { id: '40', username: 'localdemo' } })
      if (u.pathname === '/2/users/40/following')
        return Response.json({
          data: [
            { id: '42', username: 'orbit_lab' },
            { id: '43', username: 'another' },
            { id: '44', username: 'private', protected: true },
          ],
        })
      throw Error('Unexpected endpoint')
    }
  })
  await menu('添加订阅')
  await button(reader.locator('dialog'), '导入关注').click()
  await page.getByLabel('原生应用 Client ID').fill('exampleclient')
  await button(page, '前往 X 授权').click()
  await reader.getByText('选择要订阅的博主').waitFor()
  assert.equal(await reader.locator('.x-people input').count(), 2)
  assert.equal(await reader.locator('.x-people input:disabled').count(), 1)
  await reader.locator('.x-people input:enabled').check()
  await button(reader, '导入 1 位博主').click()
  await reader.locator('.x-rail').getByText('another').waitFor()
  await app.evaluate(() => {
    globalThis.restoreX()
    delete globalThis.restoreX
  })
  await reader.locator('[title=刷新]:enabled').waitFor()
  await reader.getByTitle('AI 解读', { exact: true }).first().click()
  await button(page, '确认发送').click()
  await page.locator('#right-panel-assistant').getByText('模型回复 2').waitFor()
  await reader.locator('.x-rail').waitFor({ state: 'hidden' })
  await snap('narrow')
  const panel = page.locator('#right-panel-assistant')
  await button(panel, '模型设置').click()
  await pref.getByLabel('完整请求地址').fill(url + '/chat/completions?other=1')
  await pref.locator('form .primary').click()
  await pref.locator('fieldset:enabled .primary:disabled').waitFor()
  await page.keyboard.press('Escape')
  await pref.waitFor({ state: 'hidden' })
  await button(panel, '今日摘要').waitFor()
  await panel.getByLabel('继续提问').fill('测试切换连接')
  await panel.getByTitle('发送').click()
  await panel.getByText('模型回复 3').waitFor()
  assert.deepEqual(messages[2].messages, [{ role: 'user', content: '测试切换连接' }])
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await reader.getByTitle('博主资料', { exact: true }).first().click()
  await page.locator('#right-panel-profile').getByText('声音实验室').waitFor()
  assert.deepEqual(await page.locator('#right-sidebar [role=tab]').allInnerTexts(), ['博主资料', 'AI 助手'])
  await checkAvatar(page.locator('#right-panel-profile'), 'orbit_200x200.jpg')
  await page.locator('header [aria-controls="right-sidebar"]').click()
  await reader.locator('.x-rail').waitFor()
  await menu('同步设置')
  await button(reader, '通知').click()
  await reader.getByRole('switch', { name: '允许通知' }).check()
  await menu('全部动态')
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.locator('[title=刷新]:enabled').waitFor()
  assert.equal(
    requests.findLast((u) => u.pathname.endsWith('/42/tweets')).searchParams.get('since_id'),
    '201'
  )
  newer = true
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.getByText('1 条新动态').click()
  await page.locator('.notify').click()
  await page.locator('dialog .result').filter({ hasText: 'Orbit Research' }).waitFor()
  await page.keyboard.press('Escape')
  await reader.getByText('刚刚发布的消息').click()
  await reader.getByText('推文详情', { exact: true }).waitFor()
  await reader.getByTitle('返回', { exact: true }).click()
  await reader.getByTitle('搜索', { exact: true }).click()
  await reader.getByPlaceholder('搜索本地推文或博主').fill('海浪')
  assert.equal(await reader.locator('article').count(), 1)
  await reader.getByTitle('返回', { exact: true }).click()
  await menu('未读')
  await button(reader, '全部标为已读').click()
  await button(reader.locator('dialog'), '全部标为已读').click()
  await reader.getByText('未读已清空').waitFor()
  await menu('我的收藏')
  await reader.getByText('清晨的海边', { exact: true }).waitFor()
  await page.evaluate(() => window.desktop.call('theme', 'dark', true))
  await reader.locator('html[data-awh-theme=dark]').waitFor()
  await snap('dark')
  await sidebar('应用市场')
  await button(card(), '配置').click()
  await button(pref, '同步设置').waitFor()
  assert.equal(await pref.getByRole('heading', { name: '组件台' }).count(), 0)
  assert.equal(await pref.getByText('已授权', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await sidebar('组件台')
  await button(page, '添加组件').click()
  const picker = page.getByRole('dialog', { name: '添加组件' })
  await picker.getByRole('checkbox', { name: '最新动态' }).check()
  await button(picker, '添加').click()
  await checkAvatar(page.locator('.feed-tile'), 'orbit_200x200.jpg')
  await page.locator('.feed-tile').getByText('刚刚发布的消息').click()
  await reader.getByText('推文详情', { exact: true }).waitFor()
  await app.close()
  const db = join(root, '.awh', 'data', 'x-feed', 'data.db')
  assert.ok(existsSync(db))
  for (const secret of [token, 'RSS-SECRET', 'one-time-import'])
    assert.equal(readFileSync(db).includes(secret), false)
  const before = requests.length
  await start()
  await enter()
  await reader
    .getByText(/清晨的海边/)
    .first()
    .waitFor()
  await reader.getByRole('alert').waitFor()
  await checkAvatar(reader.locator('article'), 'updated_200x200.jpg')
  assert.equal(requests.length, before)
  await menu('管理订阅')
  await reader.locator('.x-user').filter({ hasText: 'Field Notes' }).getByTitle('取消订阅').click()
  await button(reader.locator('dialog'), '取消订阅').click()
  await menu('我的收藏')
  await reader.getByText('清晨的海边').waitFor()
  await sidebar('应用市场')
  await button(card(), '卸载').click()
  await button(page, '确认卸载').click()
  await button(card(), '安装').waitFor()
  assert.ok(reader.isClosed())
  await button(card(), '移除').click()
  await button(page, '确认移除').click()
  await card().waitFor({ state: 'detached' })
  assert.ok(!existsSync(join(root, '.awh', 'apps', 'x-feed')))
  assert.ok(existsSync(db))
  await upload()
  await button(card(), '安装').click()
  await button(page, '确认安装').click()
  await enter()
  await menu('我的收藏')
  await reader.getByText('清晨的海边').waitFor()
  await sidebar('应用市场')
  await button(card(), '移除').click()
  await button(page, '确认移除').click()
  await card().waitFor({ state: 'detached' })
  assert.ok(reader.isClosed())
  assert.ok(existsSync(db))
  assert.deepEqual(errors, [])
  console.log('X desktop passed')
} catch (e) {
  console.error(
    errors,
    await page
      ?.locator('body')
      .innerText()
      .catch(() => ''),
    await reader
      ?.locator('body')
      .innerText()
      .catch(() => '')
  )
  throw e
} finally {
  await app?.close()
  server.close()
}
