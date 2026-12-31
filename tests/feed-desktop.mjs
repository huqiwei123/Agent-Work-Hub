import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/feed-'))
const partition = 'persist:browser-' + createHash('sha256').update(root).digest('hex')
writeFileSync(join(root, 'workspace.txt'), root)
const token = 'AWH-TEST-TOKEN'
const avatars = 'https://pbs.twimg.com/profile_images/123/'
let rssAvatar = 'field_normal.jpg'
let limitRss = false, rssRetry
let newer = false,
  app,
  page,
  reader
const errors = [],
  requests = [],
  messages = []
const translation = Promise.withResolvers()
async function withTimeout(promise) {
  const timeout = AbortSignal.timeout(6000)
  await Promise.race([promise, new Promise((_, reject) =>
    timeout.addEventListener('abort', () => reject(timeout.reason), { once: true }))])
}
const started = Promise.withResolvers()
const cancelStarted = Promise.withResolvers()
const cancelled = Promise.withResolvers()
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  requests.push(url)
  if (url.pathname === '/chat/completions') {
    let body = ''
    for await (const chunk of req) body += chunk
    const n = messages.push(JSON.parse(body))
    if (n === 1) {
      started.resolve()
      await translation.promise
    }
    if (n === 6) {
      res.on('close', cancelled.resolve)
      cancelStarted.resolve()
      return
    }
    res.end(JSON.stringify({ choices: [{ message: { content: '模型回复 ' + n } }] }))
    return
  }
  if (url.pathname === '/invalid') {
    res.end('<rss><channel><title>empty</title></channel></rss>')
    return
  }
  if (url.pathname === '/rss') {
    assert.equal(req.headers.authorization, undefined)
    if (limitRss) {
      limitRss = false
      res.writeHead(429, { 'Retry-After': '65' }).end()
      return
    }
    rssRetry?.resolve()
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
            text: '昨天的录音\n' + '雨点落在窗台上，远处传来电车的声音。'.repeat(20) + '录音结束。',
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
  await app.evaluate(({ shell, session }, partition) => {
    session.fromPartition(partition).protocol.handle('https', request => {
      const url = new URL(request.url)
      if (url.hostname !== 'x.com') return new Response('', { status: 404 })
      return new Response('<title>' + url.pathname + '</title>', { headers: { 'Content-Type': 'text/html' } })
    })
    const original = globalThis.fetch
    const ids = new Map()
    globalThis.rssCalls = []
    globalThis.opened = []
    shell.openExternal = async address => { globalThis.opened.push(address) }
    globalThis.fetch = async (address, options) => {
      const url = new URL(address)
      if (url.hostname === '127.0.0.1') return original(address, options)
      if (url.href === 'https://api.fxtwitter.com/status/333' && !options.headers.Authorization)
        return Response.json({ tweet: {
          id: '333', author: { protected: false, verification: { verified: true } }, possibly_sensitive: false,
          media: { videos: ['other', 'skate'].map(name => ({
            thumbnail_url: 'https://pbs.twimg.com/amplify_video_thumb/77/img/' + name + '.jpg',
            url: 'https://video.twimg.com/' + name + '.mp4',
          })) },
        } })
      if (!['teapawt.org', 'nitter.netbub.com', 'ruf.st'].includes(url.hostname) || options.headers.Authorization)
        throw Error('Unexpected network request')
      const handle = url.pathname.split('/')[1]
      globalThis.rssCalls.push(address)
      if (globalThis.outage && url.hostname === 'nitter.netbub.com')
        return new Response('denied', { status: 403, headers: { 'Retry-After': '120' } })
      if (globalThis.outage) return url.hostname === 'teapawt.org'
        ? new Response('rate limit', { status: 429, headers: { 'Retry-After': '90' } })
        : new Response('unavailable', { status: 503 })
      if (handle === globalThis.offline) return new Response('missing', { status: 404 })
      if (handle === 'karpathy' && url.hostname === 'teapawt.org')
        return new Response('<rss><channel><title>Other / @other</title></channel></rss>')
      if (!ids.has(handle)) ids.set(handle, 1000 + ids.size)
      const id = ids.get(handle)
      const recent = new Date(Date.now() - (handle === 'karpathy' ? 3600000 : 172800000))
      // Only ruf.st may identify itself with its legacy host, including in quotes.
      const origin = handle === 'karpathy' ? 'http://nitter.mizuki.st' : url.origin
      const link = origin + '/' + handle + '/status/'
      const extra = handle === 'karpathy'
        ? '<img src="https://pbs.twimg.com/media/one.jpg"/><img src="https://pbs.twimg.com/media/two.jpg"/>' +
          '<hr/><b>Link</b><br><a href="https://example.com/"><img src="https://pbs.twimg.com/card_img/1"/><b>Low Sun</b></a>' +
          '<hr/><blockquote><b>Other (@other)</b><p><p>引用内容 https://' + url.hostname + '/t.co/example<br>\n<br>\n' +
          '第二段 <a href="https://example.com/path">example.com/…</a></p>' +
          '<a href="' + origin + '/other/status/333#m"><br>Video<br>' +
          '<img src="https://pbs.twimg.com/amplify_video_thumb/77/img/skate.jpg"/></a></p><footer><cite><a href="' +
          origin + '/other/status/333#m">引用链接</a></cite></footer></blockquote>' : ''
      return new Response('<rss><channel><title>' + handle + ' / @' + handle + '</title>' +
        '<image><url>https://pbs.twimg.com/profile_images/123/' + handle + '_normal.jpg</url></image>' +
        '<item><link>' + link + id + '#m</link><pubDate>' + recent.toUTCString() +
        '</pubDate><description><![CDATA[<p>公开推文 ' + handle + '</p>' + extra + ']]></description></item>' +
        '<item><link>' + link + '9' + id + '</link><title>R to @other: 一条回复</title><pubDate>' +
        recent.toUTCString() + '</pubDate><description>一条回复</description></item>' +
        '<item><link>' + url.origin + '/wrong/status/888</link><title>错误博主</title><pubDate>' +
        recent.toUTCString() + '</pubDate></item></channel></rss>')
    }
  }, partition)
  // Use the app icon as deterministic image bytes. No test should depend on the remote CDN.
  await app.context().route('https://pbs.twimg.com/**', (route) => {
    const request = route.request()
    assert.match(request.url(), /^https:\/\/pbs\.twimg\.com\/(profile_images|amplify_video_thumb|media)\//)
    assert.equal(request.headers().authorization, undefined)
    assert.equal(request.headers().referer, undefined)
    if (request.url().endsWith('field_200x200.jpg')) return route.abort()
    return route.fulfill({
      path: 'apps/x-feed/icon.png',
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
  await sidebar('X 订阅')
  await page.locator('.tab.live').getByText('X 订阅', { exact: true }).waitFor()
  reader = app.context().pages().find(p => p.url().startsWith('awh:')) ??
    await app.context().waitForEvent('page')
  assert.ok(reader)
  reader.setDefaultTimeout(6000)
  await reader.locator('.x-app').waitFor()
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
  assert.equal(await page.locator('.appList').getByText('X 订阅', { exact: true }).count(), 1)
  let pref = page.locator('.prefs')
  async function settings() {
    await sidebar('应用市场')
    await button(card(), '配置').click()
    await pref.getByRole('heading', { name: '同步与阅读' }).waitFor()
  }
  await settings()
  assert.equal(await pref.getByLabel('刷新间隔', { exact: false }).inputValue(), '60')
  assert.equal(await page.locator('.tab').getByText('X 订阅').count(), 0)
  assert.deepEqual(await app.evaluate(() => globalThis.rssCalls), [])
  await page.keyboard.press('Escape')
  await enter()
  await reader.getByText('公开推文 karpathy', { exact: true }).waitFor()
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
  assert.equal(await reader.locator('article').count(), 15)
  assert.equal(await reader.getByText('一条回复').count(), 0)
  assert.equal(await reader.getByText('错误博主').count(), 0)
  assert.equal(await reader.locator('.x-groups [aria-expanded]').count(), 4)
  assert.equal(await reader.getByText('同步设置').count(), 0)
  await checkAvatar(reader.locator('article'), 'karpathy_200x200.jpg')
  const first = reader.locator('article').first()
  const quote = first.locator('.x-quote')
  const player = quote.locator('video[controls]')
  await player.waitFor()
  assert.equal(await player.getAttribute('src'), 'https://video.twimg.com/skate.mp4')
  assert.equal(await first.locator('.images').count(), 2)
  const thumbnails = first.getByTitle('图片预览')
  assert.equal(await thumbnails.count(), 2)
  await thumbnails.first().click()
  const preview = reader.locator('dialog.photo-preview .stage img')
  await preview.waitFor()
  await preview.evaluate(img => img.decode())
  const original = await preview.boundingBox()
  await preview.dblclick()
  const enlarged = await preview.boundingBox()
  assert.ok(enlarged.width > original.width)
  await reader.mouse.down()
  await reader.mouse.move(6, 6, { steps: 5 })
  await reader.mouse.up()
  const moved = await preview.boundingBox()
  assert.ok(moved.x < enlarged.x && moved.y < enlarged.y)
  await reader.keyboard.press('Escape')
  await reader.locator('.photo-preview .film button').nth(1).click()
  await preview.waitFor()
  await preview.evaluate(img => img.decode())
  assert.deepEqual(await preview.boundingBox(), original)
  await reader.getByTitle('放大', { exact: true }).click()
  assert.ok((await preview.boundingBox()).width > original.width)
  await reader.locator('.photo-preview [title="重置"]').click()
  assert.deepEqual(await preview.boundingBox(), original)
  await preview.hover()
  await reader.mouse.wheel(0, -100)
  await reader.waitForFunction(width => document.querySelector('.photo-preview .stage img').getBoundingClientRect().width > width, original.width)
  await reader.mouse.click(6, 6)
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await quote.locator('.verified').count(), 1)
  assert.equal(await first.locator('.tweet-text').innerText(), '公开推文 karpathy')
  assert.match(await quote.innerText(), /引用内容 https:\/\/t\.co\/example\n\n第二段/)
  assert.equal(await quote.locator('a').getAttribute('href'), 'https://example.com/path')
  await player.dispatchEvent('error')
  await quote.getByText('在 X 播放 ↗').waitFor()
  const more = reader.locator('article').first().getByTitle('更多操作')
  const menuPanel = reader.locator('.tweet-menu:popover-open')
  await more.click()
  const readToggle = menuPanel.getByRole('button')
  await readToggle.hover()
  assert.deepEqual(await readToggle.allInnerTexts(), ['标为已读'])
  assert.equal(await readToggle.evaluate(el => getComputedStyle(el).textDecorationLine), 'none')
  const anchor = await more.boundingBox()
  const panelBox = await menuPanel.boundingBox()
  assert.ok(panelBox.y >= anchor.y + anchor.height && panelBox.y < anchor.y + anchor.height + 10)
  assert.ok(Math.abs(panelBox.x + panelBox.width - anchor.x - anchor.width) < 1)
  await readToggle.click()
  await more.click()
  assert.deepEqual(await readToggle.allInnerTexts(), ['标为未读'])
  await readToggle.click()
  let [browser] = await Promise.all([
    app.context().waitForEvent('page'), quote.locator('strong').click(),
  ])
  browser.setDefaultTimeout(6000)
  await page.locator('.tab.live').getByText('浏览器', { exact: true }).waitFor()
  await browser.getByRole('tab', { name: '/i/status/333', selected: true }).waitFor()
  assert.equal(await browser.getByRole('tab').count(), 1)
  assert.deepEqual(await app.evaluate(() => globalThis.opened), [])
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), 17)
  await sidebar('X 订阅')
  await reader.locator('[title=刷新]:enabled').waitFor()
  await menu('近 24 小时')
  assert.equal(await reader.locator('article').count(), 1)
  await menu('LLM')
  assert.equal(await reader.locator('article').count(), 4)
  await menu('全部动态')
  await snap('public')
  await app.evaluate(() => { globalThis.offline = 'karpathy' })
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.getByRole('alert').getByText(/karpathy.*404/).waitFor()
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
  await reader.getByText('公开推文 karpathy', { exact: true }).waitFor()
  const attempts = await app.evaluate(() => { globalThis.offline = ''; return globalThis.rssCalls.length })
  await button(reader, '重试').click()
  await reader.getByRole('alert').waitFor({ state: 'detached' })
  await reader.locator('[title=刷新]:enabled').waitFor()
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), attempts + 3)
  await menu('添加订阅')
  await reader.getByPlaceholder(/输入 @用户名/).fill('@KARPATHY')
  await button(reader, '查找').click()
  await reader.getByText('已订阅这位博主').waitFor()
  await reader.getByPlaceholder(/输入 @用户名/).fill('x.com/research_test')
  await button(reader, '查找').click()
  await checkAvatar(reader.locator('dialog'), 'research_test_200x200.jpg')
  await button(reader, '确认订阅').click()
  await reader.getByText('公开推文 research_test', { exact: true }).waitFor()
  await menu('添加订阅')
  await button(reader, '使用 RSS 地址').click()
  await page.locator('.modal input[type=url]').fill(url + '/invalid')
  await button(page, '添加订阅').click()
  await page.getByText(/订阅源中没有/).waitFor()
  assert.deepEqual(await reader.evaluate(async () => (await window.awh.feed('status')).ids), [])
  await page.locator('.modal input[type=url]').fill(url + '/rss?key=RSS-SECRET')
  await button(page, '测试连接').click()
  await page.getByText('已识别 1 条推文').waitFor()
  await button(page, '添加订阅').click()
  await reader.getByText('清晨的海边', { exact: true }).waitFor()
  assert.equal(await reader.locator('article').filter({ hasText: '清晨的海边' }).locator('.images img').count(), 0)
  await checkAvatar(reader.locator('article'), 'field_normal.jpg')
  await checkAvatar(reader.locator('.x-rail'), 'field_normal.jpg')
  rssAvatar = 'updated_normal.jpg'
  await reader.getByTitle('刷新', { exact: true }).click()
  await checkAvatar(reader.locator('article'), 'updated_200x200.jpg')
  assert.equal(await reader.locator('article').count(), 17)
  await reader.getByTitle('收藏', { exact: true }).first().click()
  await reader.getByTitle('翻译', { exact: true }).first().click()
  await page.getByText('尚未连接模型').waitFor()
  await button(page, '连接模型').click()
  await pref.getByLabel('地址类型').selectOption({ label: '完整地址' })
  await pref.getByLabel('完整请求地址').fill(url + '/chat/completions')
  await pref.getByLabel('模型名称').fill('test-model')
  await page.locator('.prefs form .primary').click()
  await pref.locator('fieldset:enabled .primary:disabled').waitFor()
  await page.keyboard.press('Escape')
  await pref.waitFor({ state: 'hidden' })
  const timeline = reader.locator('.x-scroll')
  const translate = reader.getByTitle('翻译', { exact: true }).first()
  const backdrop = page.locator('.app-view > img')
  const beforeTranslation = await timeline.evaluate(el => {
    el.scrollTop = 45
    return el.scrollTop
  })
  assert.ok(Math.abs(beforeTranslation - 45) < 1)
  await translate.click()
  await page.locator('.excerpt').getByText('清晨的海边').waitFor()
  await backdrop.evaluate(img => img.decode())
  assert.deepEqual(await backdrop.boundingBox(), await page.locator('.app-view').boundingBox())
  await button(page.locator('.modal'), '取消').click()
  await backdrop.waitFor({ state: 'detached' })
  assert.equal(await timeline.evaluate(el => el.scrollTop), beforeTranslation)
  assert.equal(messages.length, 0)
  await translate.click()
  await backdrop.waitFor()
  await button(page.locator('.modal'), '翻译').click()
  await backdrop.waitFor({ state: 'detached' })
  await reader.getByText('翻译中…').waitFor()
  assert.ok(await translate.isDisabled())
  assert.equal(await timeline.evaluate(el => el.scrollTop), beforeTranslation)
  await withTimeout(started.promise)
  const other = reader.locator('article').filter({ hasText: '公开推文 karpathy' })
  await other.getByTitle('翻译', { exact: true }).click()
  await page.locator('.modal select').selectOption('日本語')
  await button(page.locator('.modal'), '翻译').click()
  await other.getByText('模型回复 2').waitFor()
  assert.match(messages[1].messages[0].content, /日本語/)
  await reader.getByText('翻译中…').waitFor()
  await snap('translation')
  assert.equal(messages[0].tools, undefined)
  assert.equal(messages[0].model, 'test-model')
  assert.match(messages[0].messages[0].content, /仅返回翻译/)
  assert.deepEqual(messages[0].messages[1], { role: 'user', content: '清晨的海边' })
  await settings()
  const size = pref.getByLabel('推文译文缓存大小')
  assert.match(await size.innerText(), /^[1-9]\d* B$/)
  await pref.getByLabel('选择 API 服务').selectOption('custom')
  await pref.locator('.api-form input[type=url]').fill(url + '/2')
  await pref.locator('.api-form input[type=password]').fill(token)
  await button(pref, '测试连接').click()
  await pref.getByText('连接成功').waitFor()
  await button(pref, '连接').click()
  await button(pref, '断开 API').waitFor()
  await page.keyboard.press('Escape')
  await enter()
  await menu('添加订阅')
  await button(reader.locator('dialog'), '兼容服务').click()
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
  await app.evaluate(() => {
    const original = globalThis.fetch
    globalThis.restoreX = () => {
      globalThis.fetch = original
      delete globalThis.authorize
    }
    let challenge = ''
    globalThis.authorize = async (address) => {
      const target = new URL(address)
      if (target.origin !== 'https://x.com' || target.pathname !== '/i/oauth2/authorize')
        throw Error('Unexpected authorization target')
      challenge = target.searchParams.get('code_challenge')
      const callback = new URL(target.searchParams.get('redirect_uri'))
      callback.searchParams.set('code', 'testcode')
      const invalid = await original(callback)
      if (invalid.status !== 400) throw Error('Missing OAuth state accepted')
      callback.searchParams.set('state', target.searchParams.get('state'))
      return callback.href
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
  async function authorize() {
    await menu('添加订阅')
    await button(reader.locator('dialog'), '导入关注').click()
    await page.getByLabel('原生应用 Client ID').fill('exampleclient')
    await button(page, '前往 X 授权').click()
    await browser.getByRole('tab', { name: '/i/oauth2/authorize', selected: true }).waitFor()
    assert.equal(await browser.getByRole('tab').count(), 2)
  }
  await authorize()
  await button(browser, '关闭标签页 /i/oauth2/authorize').click()
  await page.locator('.tab.live').getByText('X 订阅', { exact: true }).waitFor()
  await page.evaluate(() => window.desktop.call('settings', { browser: { restore: true } }))
  await authorize()
  await Promise.all([browser.waitForEvent('close'), page.locator('[aria-label=关闭浏览器]').click()])
  const storage = await app.evaluate(({ session }, id) => session.fromPartition(id).storagePath, partition)
  assert.deepEqual(JSON.parse(readFileSync(join(storage, 'awh-tabs.json'))).urls, ['https://x.com/i/status/333'])
  await page.locator('.tab.live').getByText('X 订阅', { exact: true }).waitFor()
  ;[browser] = await Promise.all([app.context().waitForEvent('page'), sidebar('浏览器')])
  browser.setDefaultTimeout(6000)
  await browser.getByRole('tab', { name: '/i/status/333', selected: true }).waitFor()
  await sidebar('X 订阅')
  await authorize()
  const address = await browser.getByLabel('地址栏').inputValue()
  const callback = await app.evaluate((_, url) => globalThis.authorize(url), address)
  const authPage = app.context().pages().find(p => p.url() === address)
  await authPage.evaluate(url => { location.href = url }, callback)
  await page.locator('.tab.live').getByText('X 订阅', { exact: true }).waitFor()
  await reader.getByText('选择要订阅的博主').waitFor()
  assert.equal(await browser.getByRole('tab').count(), 1)
  assert.deepEqual(await app.evaluate(() => globalThis.opened), [])
  assert.equal(await reader.locator('.x-people input').count(), 2)
  assert.equal(await reader.locator('.x-people input:disabled').count(), 1)
  await reader.locator('.x-people input:enabled').check()
  await button(reader, '导入 1 位博主').click()
  await reader.locator('.x-rail').getByText('another').waitFor()
  await app.evaluate(() => {
    globalThis.restoreX()
    delete globalThis.restoreX
  })
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
  await button(page, '关闭X 订阅').click()
  await page.locator('.tab').getByText('X 订阅').waitFor({ state: 'detached' })
  translation.resolve()
  await reader.waitForFunction(async () => (await window.awh.read()).posts.find(p => p.id === '100')?.translations?.texts.简体中文 === '模型回复 1')
  await enter()
  const field = reader.locator('article[data-id="100"]')
  await field.getByText('模型回复 1').waitFor()
  await button(field, '隐藏译文').click()
  await button(field, '显示译文').click()
  await field.getByText('模型回复 1').waitFor()
  assert.equal(messages.length, 2)
  await reader.getByTitle('AI 解读', { exact: true }).first().click()
  await button(page, '确认发送').click()
  await page.locator('#right-panel-assistant').getByText('模型回复 3').waitFor()
  await page.locator('.feedchat strong').getByText('X 观察员').waitFor()
  assert.match(messages[2].messages[0].content, /你是 X 订阅助手/)
  assert.equal(messages[2].tools, undefined)
  assert.doesNotMatch(messages[0].messages[0].content, /X 订阅助手/)
  await reader.locator('.x-rail').waitFor({ state: 'hidden' })
  await snap('narrow')
  const panel = page.locator('#right-panel-assistant')
  assert.equal(await button(panel, '模型设置').count(), 0)
  await button(panel, '选择提供商和模型').click()
  await panel.locator('.model-menu:popover-open').waitFor()
  assert.equal(await panel.locator('.providers button').count(), 1)
  await page.keyboard.press('Escape')
  await panel.locator('.model-menu:popover-open').waitFor({ state: 'hidden' })
  assert.ok(await panel.isVisible())
  await page.locator('.workspace').click()
  await page.locator('#user-menu button:has-text("设置")').click()
  await pref.locator('nav').getByText('模型连接').click()
  await pref.getByLabel('完整请求地址').fill(url + '/chat/completions?other=1')
  await pref.locator('form .primary').click()
  await pref.locator('fieldset:enabled .primary:disabled').waitFor()
  await page.keyboard.press('Escape')
  await pref.waitFor({ state: 'hidden' })
  await button(panel, '今日摘要').waitFor()
  assert.equal(await panel.locator('.greeting svg').innerHTML(), await page.locator('#right-tab-assistant svg').innerHTML())
  await panel.getByLabel('继续提问').fill('测试切换连接')
  await panel.getByLabel('推理强度').selectOption('medium')
  await panel.getByTitle('发送').click()
  await panel.getByText('模型回复 4').waitFor()
  assert.deepEqual(messages[3].messages, [messages[2].messages[0], { role: 'user', content: '测试切换连接' }])
  assert.equal(messages[3].tools, undefined)
  assert.equal(messages[3].reasoning_effort, 'medium')
  await panel.locator('.feedchat').evaluate(el => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['本轮对比资料'], '额外内容.md'))
    dataTransfer.items.add(new File([Uint8Array.from(atob('iVBORw0KGgo='), c => c.charCodeAt(0))], '对照.png'))
    el.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })
  await panel.locator('form .image-tag.attachment').waitFor()
  assert.equal(messages.length, 4)
  await panel.getByLabel('继续提问').fill('请对比')
  await panel.getByTitle('发送').click()
  assert.equal(await button(panel, '确认发送').count(), 0)
  await panel.getByText('模型回复 5').waitFor()
  assert.equal(messages.length, 5)
  assert.equal(messages[4].tools, undefined)
  const [note, picture] = messages[4].messages.at(-1).content
  assert.match(note.text, /本轮对比资料/)
  assert.match(picture.image_url.url, /^data:image\/png;base64,/)
  assert.equal(await panel.locator('.attachment').count(), 0)
  assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  // Returning from authorization refreshes the feed and can reorder the posts.
  await reader.locator('article').filter({ hasText: 'A day in sound' }).getByTitle('博主资料', { exact: true }).click()
  await page.locator('#right-panel-profile').getByText('声音实验室').waitFor()
  assert.deepEqual(await page.locator('#right-sidebar [role=tab]').allInnerTexts(), ['博主资料', 'X 观察员'])
  await checkAvatar(page.locator('#right-panel-profile'), 'orbit_200x200.jpg')
  await page.locator('header [aria-controls="right-sidebar"]').click()
  await reader.locator('.x-rail').waitFor()
  await settings()
  await pref.getByRole('switch', { name: '允许通知' }).check()
  await page.keyboard.press('Escape')
  await enter()
  await menu('全部动态')
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
  assert.equal(
    requests.findLast((u) => u.pathname.endsWith('/42/tweets')).searchParams.get('since_id'),
    '201'
  )
  newer = true
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.getByText('1 条新动态').click()
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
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
  await page.evaluate(() => window.desktop.call('navigate', 'x-feed', 1))
  assert.equal(await reader.getByPlaceholder('搜索本地推文或博主').inputValue(), '海浪')
  await reader.getByTitle('返回', { exact: true }).click()
  await reader.getByTitle('搜索', { exact: true }).waitFor()
  await menu('未读')
  await button(reader, '全部标为已读').click()
  await button(reader.locator('dialog'), '全部标为已读').click()
  await reader.getByText('未读已清空').waitFor()
  await menu('我的收藏')
  await reader.getByText('清晨的海边', { exact: true }).waitFor()
  await page.evaluate(() => window.desktop.call('theme', 'dark', true))
  await reader.locator('html[data-awh-theme=dark]').waitFor()
  await snap('dark')
  await menu('全部动态')
  await reader.locator('article').filter({ hasText: '公开推文 karpathy' }).getByTitle('更多操作').click()
  await button(reader.locator('.tweet-menu:popover-open'), '标为未读').click()
  await sidebar('应用市场')
  await button(card(), '配置').click()
  await pref.getByRole('heading', { name: '同步与阅读' }).waitFor()
  assert.equal(await pref.getByRole('heading', { name: '组件台' }).count(), 0)
  assert.equal(await pref.getByText('已授权', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await sidebar('组件台')
  await button(page, '添加组件').click()
  const picker = page.getByRole('dialog', { name: '添加组件' })
  await button(picker, 'X 订阅').click()
  assert.equal(await picker.getByRole('checkbox').count(), 2)
  assert.equal(await picker.getByText('超大号').count(), 1)
  assert.equal(await picker.getByText('刚刚发布的消息').count(), 0)
  await picker.getByRole('checkbox', { name: '最新动态' }).check()
  await picker.getByRole('checkbox', { name: 'X 订阅动态' }).check()
  await button(picker, '添加').click()
  const medium = page.locator('[data-widget="app:x-feed"]')
  const overview = page.locator('[data-widget="x-feed:latest"]')
  await checkAvatar(medium, 'orbit_200x200.jpg')
  await checkAvatar(overview, 'orbit_200x200.jpg')
  for (const widget of [medium, overview]) {
    assert.equal(await widget.locator('.panel').getAttribute('aria-label'), 'Orbit Research')
    assert.equal(await button(widget, '下一个订阅源').count(), 0)
    assert.equal(await widget.getByText(/条未读|公开推文|清晨的海边/).count(), 0)
    const long = widget.getByText(/昨天的录音.*录音结束。/s)
    await long.waitFor()
    assert.ok(await long.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && getComputedStyle(el).webkitLineClamp === 'none'))
    assert.ok(await widget.locator('.stories').evaluate(el => el.scrollWidth <= el.clientWidth))
  }

  async function setStar(handle, enabled) {
    await reader.locator('.x-user').filter({ hasText: '@' + handle }).getByTitle('编辑订阅').click()
    const editor = reader.locator('dialog')
    await editor.getByRole('switch', { name: '特别关注', exact: true }).setChecked(enabled)
    await button(editor, '保存').click()
  }
  await sidebar('X 订阅')
  await menu('管理订阅')
  await setStar('orbit_lab', false)
  await sidebar('组件台')
  await button(overview, '设置特别关注').waitFor()
  await button(medium, '设置特别关注').click()
  await reader.locator('.x-user').first().waitFor()
  const source = reader.locator('.x-indent').filter({ hasText: /karpathy/i })
  const stars = reader.locator('.x-rail .star-drop')
  await source.dragTo(stars.getByText('拖到这里'))
  await stars.locator('.x-nav').filter({ hasText: /karpathy/i }).waitFor()
  await source.dragTo(stars.locator('.x-cap'))
  assert.equal(await stars.locator('.x-nav').count(), 1)
  assert.equal(await source.count(), 1)
  await reader.waitForFunction(async () => (await window.awh.read()).authors.some(a =>
    a.handle === 'karpathy' && a.star && !a.alert && a.group === 'LLM'))
  for (const handle of ['orbit_lab', 'hwchase17', 'simonw', 'DrJimFan']) await setStar(handle, true)
  await sidebar('组件台')
  await overview.getByText('1 条未读').waitFor()
  for (const widget of [medium, overview]) {
    await widget.getByText('刚刚发布的消息').waitFor()
    await button(widget, '下一个订阅源').click()
    await checkAvatar(widget, 'karpathy_200x200.jpg')
    assert.equal(await widget.locator('.panel').count(), 1)
    assert.equal(await widget.locator('.stories button').count(), 1)
    assert.match(await widget.locator('.quote').innerText(), /引用内容[\s\S]*第二段/)
    assert.doesNotMatch(await widget.innerText(), /刚刚发布的消息/)
    await button(widget, '上一个订阅源').click()
  }
  const wide = await overview.boundingBox()
  const compact = await medium.boundingBox()
  assert.ok(wide.width > 2 * compact.width && wide.height > 2 * compact.height)
  await overview.scrollIntoViewIfNeeded()
  await overview.screenshot({ path: 'test-results/x-overview.png', scale: 'css' })
  await button(overview, '下一个订阅源').click()
  await overview.locator('.source').click()
  await reader.locator('.x-profile').filter({ hasText: /karpathy/i }).waitFor()
  await sidebar('组件台')
  await button(overview, '下一个订阅源').click()
  await overview.getByText('公开推文 karpathy', { exact: true }).click()
  await reader.getByText('推文详情', { exact: true }).waitFor()
  assert.equal(await reader.locator('article.detail .tweet-text').innerText(), '公开推文 karpathy')
  await sidebar('组件台')
  await medium.getByText('刚刚发布的消息').click()
  await reader.getByText('推文详情', { exact: true }).waitFor()

  const beforeDiscovery = await app.evaluate(() => globalThis.rssCalls.length)
  await menu('发现订阅')
  await reader.getByTitle('已订阅 @karpathy').waitFor()
  const icon = reader.locator('.account').filter({ hasText: '@thsottiaux' }).locator('.x-avatar')
  const position = await icon.evaluate(async el => {
    const style = getComputedStyle(el)
    const image = new Image()
    image.src = style.backgroundImage.slice(5, -2)
    await image.decode()
    if (image.naturalWidth !== 1536 || image.naturalHeight !== 1536) throw Error('头像图集尺寸不匹配')
    return style.backgroundPosition
  })
  await snap('discovery')
  const topic = reader.getByLabel('筛选主题')
  const discover = reader.getByPlaceholder('搜索博主、@用户名或主题')
  await topic.selectOption('具身智能')
  await discover.fill('Codex @THSOTTIAUX')
  await reader.getByText('未找到匹配的博主').waitFor()
  await topic.selectOption('Harness 工程')
  const subscribe = reader.getByTitle('订阅 @thsottiaux', { exact: true })
  await subscribe.click()
  const form = reader.locator('dialog')
  assert.equal(await form.locator('.x-avatar').evaluate(el => getComputedStyle(el).backgroundPosition), position)
  assert.equal(await form.getByLabel('订阅分组').inputValue(), 'Harness 工程')
  await button(form, '取消').click()
  assert.equal(await reader.evaluate(async () => (await window.awh.read()).groups.some(g => g.name === 'Harness 工程')), false)
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), beforeDiscovery)
  await subscribe.click()
  await form.getByRole('switch', { name: '特别关注' }).check()
  await button(form, '确认订阅').click()
  await reader.getByTitle('已订阅 @thsottiaux').waitFor()
  assert.equal(await subscribe.count(), 0)
  await reader.waitForFunction(async () => {
    const { authors, groups } = await window.awh.read()
    const matches = authors.filter(a => a.handle.toLowerCase() === 'thsottiaux')
    return matches.length === 1 && matches[0].star && matches[0].synced && matches[0].group === 'Harness 工程' &&
      groups.filter(g => g.name === 'Harness 工程').length === 1
  })
  await checkAvatar(reader.locator('.account'), 'thsottiaux_200x200.jpg')
  await reader.getByTitle('已订阅 @thsottiaux').click()
  await reader.locator('article').filter({ hasText: '公开推文 thsottiaux' }).waitFor()

  await menu('全部动态')
  await reader.clock.install()
  const baseCalls = await app.evaluate(() => { globalThis.outage = true; return globalThis.rssCalls.length })
  const requestCount = requests.length
  await reader.getByTitle('刷新', { exact: true }).click()
  const notice = reader.getByRole('alert')
  await notice.getByText(/teapawt.org.*429.*nitter.netbub.com.*403.*ruf.st.*503.*17 个订阅等待补同步.*自动重试/).waitFor()
  assert.ok(requests.slice(requestCount).some(u => u.pathname === '/rss'))
  assert.ok(requests.slice(requestCount).some(u => u.pathname.endsWith('/42/tweets')))
  await snap('sources-paused')
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), baseCalls + 3)
  const healthy = requests.length
  await button(notice, '立即重试').click()
  await notice.getByText(/17 个订阅等待补同步/).waitFor()
  assert.deepEqual(await app.evaluate((_, start) => globalThis.rssCalls.slice(start).map(u => new URL(u).hostname), baseCalls + 3),
    ['ruf.st'])
  assert.equal(requests.length, healthy)
  limitRss = true
  await reader.getByTitle('刷新', { exact: true }).click()
  await notice.getByText(/自定义 RSS.*429.*1 个订阅等待补同步/).waitFor()
  await reader.locator('[title=刷新]:enabled').waitFor()
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), baseCalls + 5)
  await reader.getByTitle('关闭提示').click()
  await app.evaluate(() => { globalThis.outage = false })
  rssRetry = Promise.withResolvers()
  const afterManual = requests.length
  await reader.clock.fastForward(61000)
  await reader.locator('[title=刷新]:disabled').waitFor()
  assert.equal(new URL(await app.evaluate((_, i) => globalThis.rssCalls[i], baseCalls + 5)).hostname, 'ruf.st')
  await reader.clock.fastForward(5000)
  await withTimeout(rssRetry.promise)
  assert.ok(await reader.getByTitle('刷新', { exact: true }).isDisabled())
  // An unrelated author can refresh before the public catch-up queue finishes.
  await reader.locator('article[data-id="100"]').getByRole('button', { name: 'Field Notes' }).click()
  await reader.locator('[title=刷新]:enabled').waitFor()
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.locator('[title=刷新]:enabled').waitFor()
  await reader.getByTitle('返回', { exact: true }).click()
  assert.ok(await reader.getByTitle('刷新', { exact: true }).isDisabled())
  await reader.locator('[title=刷新]:enabled').waitFor({ timeout: 30000 })
  assert.equal(await app.evaluate(() => globalThis.rssCalls.length), baseCalls + 5 + 17)
  assert.deepEqual(requests.slice(afterManual).map(u => u.pathname), ['/rss', '/rss'])
  assert.equal(await notice.count(), 0)
  await app.close()
  const db = join(root, '.awh', 'data', 'x-feed', 'data.db')
  assert.ok(existsSync(db))
  for (const secret of [token, 'RSS-SECRET', 'one-time-import'])
    assert.equal(readFileSync(db).includes(secret), false)
  const before = requests.length
  await start()
  pref = page.locator('.prefs')
  await enter()
  await reader
    .getByText(/清晨的海边/)
    .first()
    .waitFor()
  await reader.getByRole('alert').getByText(/X API.*请先连接.*需要检查配置/).waitFor()
  // The previous renderer fast-forwarded past this fresh session's wall clock.
  await reader.locator('article[data-id="100"]').getByRole('button', { name: 'Field Notes' }).click()
  await reader.getByTitle('刷新', { exact: true }).click()
  await reader.getByRole('alert').getByText(/自定义 RSS.*请重新添加.*需要检查配置/).waitFor()
  await reader.getByTitle('返回', { exact: true }).click()
  await checkAvatar(reader.locator('article'), 'updated_200x200.jpg')
  assert.equal(requests.length, before)
  await reader.locator('article').filter({ hasText: '公开推文 thsottiaux' }).waitFor()
  await reader.locator('article[data-id="100"]').getByText('模型回复 1').waitFor()
  await reader.locator('article').filter({ hasText: '公开推文 karpathy' }).getByText('模型回复 2').waitFor()
  await settings()
  await pref.getByLabel('翻译语言').selectOption('English')
  await page.keyboard.press('Escape')
  await enter()
  const cachedPost = reader.locator('article[data-id="100"]')
  await cachedPost.getByTitle('翻译', { exact: true }).click()
  await page.locator('.modal select').selectOption('简体中文')
  await button(page.locator('.modal'), '显示译文').click()
  await cachedPost.getByText('模型回复 1').waitFor()
  assert.equal(messages.length, 5)
  await reader.locator('article[data-id="202"]').getByTitle('翻译', { exact: true }).click()
  await button(page.locator('.modal'), '翻译').click()
  await reader.getByText('翻译中…').waitFor()
  await withTimeout(cancelStarted.promise)
  await settings()
  const cache = page.locator('.prefs').getByLabel('推文译文缓存大小')
  await page.screenshot({ path: 'test-results/x-translation-cache.png', scale: 'css' })
  const previous = await cache.innerText()
  assert.match(previous, /^[1-9]\d* B$/)
  const clear = button(page, '清除所有缓存')
  await clear.click()
  const confirm = page.getByRole('dialog', { name: '确认清除' })
  await confirm.getByText(/正在进行的翻译将停止/).waitFor()
  await button(confirm, '取消').click()
  assert.equal(await cache.innerText(), previous)
  await clear.click()
  await button(confirm, '确认清除').click()
  await cache.filter({ hasText: /^0 B$/ }).waitFor()
  assert.ok(await clear.isDisabled())
  await withTimeout(cancelled.promise)
  await reader.waitForFunction(async () => (await window.awh.read()).posts.every(p => !p.translations))
  const saved = await reader.evaluate(async () => (await window.awh.read()).posts.find(p => p.id === '100'))
  assert.ok(saved.read && saved.saved && saved.text === '清晨的海边')
  await page.keyboard.press('Escape')
  await enter()
  assert.equal(await reader.locator('.x-translation').count(), 0)
  await menu('管理订阅')
  await reader.locator('.x-user').filter({ hasText: 'Field Notes' }).getByTitle('取消订阅').click()
  await button(reader.locator('dialog'), '取消订阅').click()
  await menu('我的收藏')
  await reader.getByText('清晨的海边').waitFor()
  await sidebar('应用市场')
  assert.deepEqual(await card().getByRole('button').allInnerTexts(), ['打开', '配置'])
  assert.ok(!existsSync(join(root, '.awh', 'apps', 'x-feed')))
  assert.ok(existsSync(db))
  assert.deepEqual(await app.evaluate(() => globalThis.rssCalls), [])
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
  translation.resolve()
  await app?.close()
  server.close()
}
