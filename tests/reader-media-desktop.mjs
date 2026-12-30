import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const results = resolve('test-results')
mkdirSync(results, { recursive: true })
const root = mkdtempSync(join(results, 'reader-media-'))
writeFileSync(join(root, 'workspace.txt'), root)
const app = await electron.launch({
  executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
  args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'],
  env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
})
try {
  const page = await app.firstWindow()
  await page.waitForSelector('.hero', { timeout: 15000 })
  const [view] = await Promise.all([
    app.context().waitForEvent('page', { timeout: 10000 }),
    page.locator('.sidebar').getByTitle('信息订阅', { exact: true }).click(),
  ])
  view.setDefaultTimeout(8000)
  const button = name => view.getByRole('button', { name, exact: true })
  await view.locator('.desk-nav').getByText('添加订阅').click()
  await button('本地内容').click()
  await view.locator('dialog textarea').fill('<rss version="2.0"><channel><title>媒体回归</title><item>' +
    '<title>测试播放</title><link>https://example.org/article?secret=1</link>' +
    '<description>摘要</description><enclosure type="video/webm" url="https://cdn.example.org/blue.webm"/>' +
    '</item></channel></rss>')
  await button('订阅').click()
  await view.locator('.story').first().waitFor()

  // Use real Chromium decoders and the production protocol. Replace only DNS
  // and the remote HTTPS server in this isolated Electron test process.
  await app.evaluate((_, files) => {
    const dns = process.getBuiltinModule('node:dns/promises')
    const https = process.getBuiltinModule('node:https')
    const { Readable } = process.getBuiltinModule('node:stream')
    const originalLookup = dns.lookup, originalGet = https.get
    dns.lookup = (host, opts) => host.endsWith('example.org')
      ? Promise.resolve([{ address: '1.1.1.1', family: 4 }]) : originalLookup(host, opts)
    https.get = (url, options, done) => {
      if (!url.hostname?.endsWith('example.org')) return originalGet(url, options, done)
      const story = url.pathname === '/article'
      const picture = url.pathname === '/photo.webp'
      const html = '<article><p>' + '一段足够提取的文章正文，保留视频的原始位置。'.repeat(6) + '</p>' +
        '<video><source src="https://cdn.example.org/green.mp4" type="video/mp4"></video>' +
        '<p>视频和图片之间</p><img data-original="/photo.webp"><p>正文结束。</p></article>'
      const bytes = story ? Buffer.from(html) : Buffer.from(files[url.pathname] || '', 'base64')
      const range = options.headers.Range
      const start = range ? Number(range.split(/[=-]/)[1]) : 0
      const part = bytes.subarray(start)
      const res = Readable.from([part], { objectMode: false })
      res.setTimeout = () => {}
      res.headers = {
        'content-type': story ? 'text/html' : picture ? 'image/webp' : url.pathname.endsWith('mp4') ? 'video/mp4' : 'video/webm',
        'content-length': String(part.length),
        ...(range && { 'content-range': 'bytes ' + start + '-' + (bytes.length - 1) + '/' + bytes.length }),
      }
      res.statusCode = story || options.headers.Referer === 'https://example.org/' ? (range ? 206 : 200) : 403
      done(res)
      return res
    }
    process.getBuiltinModule('node:module').syncBuiltinESMExports()
  }, {
    '/photo.webp': readFileSync('apps/reader/cover.webp').toString('base64'),
    '/green.mp4': readFileSync('tests/reader-media/green.mp4').toString('base64'),
    '/blue.webm': readFileSync('tests/reader-media/blue.webm').toString('base64'),
  })
  await view.locator('.story').first().click()
  await view.locator('.article-text').getByText('视频和图片之间').waitFor()
  const clips = view.locator('.article-text video')
  assert.equal(await clips.count(), 2)
  await view.locator('.article-text .photo img').evaluate(img => img.decode())
  for (const clip of await clips.all()) {
    assert.match(await clip.getAttribute('src'), /^awh:\/\/app\/reader-video\?/)
    await clip.evaluate(video => video.play())
    await clip.evaluate(video => new Promise(resolve => {
      video.addEventListener('seeked', () => resolve(), { once: true })
      video.currentTime = 2
    }))
    assert.ok(await clip.evaluate(video => video.currentTime >= 2 && video.videoWidth === 64))
  }
  assert.ok(await clips.first().evaluate(video => video.paused))
  await page.locator('.sidebar [title=工作规划]').click()
  await view.waitForFunction(() => Array.from(document.querySelectorAll('video')).every(video => video.paused))
  await page.locator('header .tab:has-text("信息订阅")').click()
  await view.evaluate(async () => {
    const data = await window.awh.read()
    const item = data.items[0]
    delete item.videoChecked
    item.blocks = [{ kind: 'p', text: '保留旧正文' }]
    item.highlights = [{ id: 'existing', index: 0, start: 0, text: '保留' }]
    item.note = '旧批注'
    await window.awh.save(data)
  })
  await view.reload()
  await view.locator('.story').first().click()
  await button('查找原文视频').click()
  await clips.first().waitFor()
  assert.equal(await view.locator('.article-text .marked').innerText(), '保留')
  assert.match(await view.locator('.annotation').innerText(), /旧批注/)
  assert.equal(await button('查找原文视频').count(), 0)
  await button('返回文章列表').click()
  await view.locator('.desk-nav').getByText('添加订阅').click()
  await button('本地内容').click()
  await view.locator('dialog textarea').fill('<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title>' +
    '<entry><title>附件</title><link rel="enclosure" type="video/webm" href="https://cdn.example.org/blue.webm"/>' +
    '<link rel="enclosure" type="video/mp4" href="http://example.org/insecure.mp4"/></entry></feed>')
  await button('订阅').click()
  await view.locator('.story').filter({ hasText: '附件' }).click()
  await clips.first().waitFor()
  assert.equal(await clips.count(), 1)
  // The mock server requires an origin. A local feed without an article URL
  // cannot supply one. Show the user a retry instead of an empty video frame.
  await clips.first().evaluate(video => video.play().catch(() => {}))
  await button('重试').click()
  await clips.first().waitFor()
  console.log('信息订阅图片、正文 MP4、订阅 WebM、跳转、切换暂停与旧缓存补视频通过')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
