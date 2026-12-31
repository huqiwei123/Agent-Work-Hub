import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/video-player-'))
const device = join(root, 'device')
const linked = join(root, '本机录像')
mkdirSync(device)
mkdirSync(linked)
const sample = readFileSync('tests/fixtures/player.webm') // 24 seconds of silent, changing colour bars.
const files = ['示例.WebM', '损坏.mp4', '说明.txt'].map(name => join(root, name))
const local = join(linked, '本机样片.webm')
const subtitle = join(root, '字幕.srt')
writeFileSync(files[0], sample)
writeFileSync(files[1], 'invalid')
writeFileSync(files[2], '正文')
writeFileSync(local, sample)
writeFileSync(subtitle, '1\n00:00:00,000 --> 00:00:23,000\n此处显示中文字幕')

const args = process.env.AWH_EXE ? ['--user-data-dir=' + device] : ['.']
// Keep hidden Windows test frames advancing without bringing the app to the foreground.
if (process.platform === 'win32') args.unshift('--disable-frame-rate-limit')
const app = await electron.launch({
  executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
  args,
  env: { ...process.env, AWH_TEST_ROOT: device, AWH_TEST_VISIBLE: '0' },
})
let view
try {
  const host = await app.firstWindow()
  host.setDefaultTimeout(15000)
  await host.locator('.hero').waitFor()
  await app.evaluate(({ app, BrowserWindow, dialog }, { files, linked }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setSize(1440, 940)
    win.webContents.setBackgroundThrottling(false)
    app.on('web-contents-created', (_, web) => {
      web.setBackgroundThrottling(false)
      web.setAudioMuted(true)
    })
    dialog.showOpenDialog = async (_, options) => ({
      canceled: false, filePaths: options.properties.includes('openDirectory') ? [linked] : files,
    })
  }, { files, linked })
  const action = (page, name) => page.getByRole('button', { name, exact: true })
  const file = name => host.locator('.entry .open-file').getByText(name, { exact: true })
  await host.locator('.sidebar .nav').getByText('文件中心', { exact: true }).click()
  await action(host, '上传文件').click()
  await file('示例.WebM').waitFor()
  await action(host, '关联文件夹').click()
  await action(host, '打开文件夹 本机录像').waitFor()
  await host.getByTitle('列表视图').click()
  const category = host.locator('.categories').getByText('视频', { exact: true })
  await category.click()
  await host.getByTitle('本机录像/本机样片.webm').waitFor()
  assert.equal(await host.locator('.entry .open-file').count(), 3)
  assert.ok(await host.getByRole('checkbox', { name: '示例.WebM' }).isDisabled())
  const pending = app.context().waitForEvent('page', { timeout: 15000 })
  await file('示例.WebM').click()
  view = await pending
  view.setDefaultTimeout(12000)
  const errors = []
  view.on('pageerror', e => errors.push(e.message))
  const button = name => action(view, name)
  const video = view.locator('video')
  const started = name => view.waitForFunction(name => {
    const v = document.querySelector('video')
    return v?.getAttribute('aria-label') === name && !v.paused && v.videoWidth > 0 && v.currentTime > .05
  }, name, { polling: 80 })
  async function backToLibrary() {
    // A real pointer wakes controls after the idle delay, before a button can be hit.
    await view.mouse.move(135, 80)
    await view.mouse.move(57, 38)
    await button('返回文件中心').click()
  }
  await started('示例.WebM')
  const src = await video.getAttribute('src')
  assert.match(src, /^awh:\/\/app\/playback\/[a-f0-9-]{36}$/)
  await view.keyboard.press('Space')
  await button('播放').waitFor()
  await view.keyboard.press('ArrowRight')
  await view.waitForFunction(() => document.querySelector('video').currentTime >= 5)
  await view.keyboard.press('m')
  assert.equal(await video.evaluate(v => v.muted), true)
  await view.keyboard.press('m')
  await view.getByLabel('播放速度').selectOption('1.5')
  assert.equal(await video.evaluate(v => v.playbackRate), 1.5)
  await view.locator('input[accept=".srt,.vtt"]').setInputFiles(subtitle)
  await view.locator('.caption').getByText('此处显示中文字幕').waitFor()
  await button('隐藏字幕').click()
  await view.locator('.caption').waitFor({ state: 'hidden' })
  await button('显示字幕').click()
  await button('全屏').click()
  await view.locator('.cinema.fullscreen').waitFor()
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
  await view.keyboard.press('Escape')
  await view.locator('.cinema.fullscreen').waitFor({ state: 'detached' })
  await button('播放列表').click()
  await view.locator('.playlist [title="损坏.mp4"]').click()
  await view.getByRole('alert').getByText('无法播放视频').waitFor()
  await button('播放列表').click()
  await view.locator('.playlist [title="本机样片.webm"]').click()
  await started('本机样片.webm')
  assert.notEqual(await video.getAttribute('src'), src)
  console.log('PASS video playback, seek, volume, speed, subtitles, fullscreen layout, invalid file and linked playlist')

  await backToLibrary()
  await video.waitFor({ state: 'detached' })
  await host.getByTitle('本机录像/本机样片.webm').waitFor()
  assert.equal(await category.getAttribute('aria-pressed'), 'true')
  await host.getByTitle('内容块视图').click()
  await file('示例.WebM').click()
  await started('示例.WebM')
  assert.ok(await video.evaluate(v => v.currentTime >= 5))
  await backToLibrary()
  await host.getByTitle('本机录像/本机样片.webm').click()
  await started('本机样片.webm')
  await view.locator('input[type=file][multiple]').setInputFiles([files[0], local])
  await started('示例.WebM')
  assert.match(await video.getAttribute('src'), /^blob:/)
  await button('单个播放').click()
  await button('列表连播').waitFor()
  await video.evaluate(v => { v.currentTime = v.duration - .4 })
  await started('本机样片.webm')
  await button('列表连播').click()
  await button('单个循环').waitFor()
  assert.equal(await video.evaluate(v => v.loop), true)
  await video.evaluate(v => { v.currentTime = v.duration - .4 })
  await view.waitForFunction(() => {
    const v = document.querySelector('video')
    return v?.ariaLabel === '本机样片.webm' && !v.paused && v.currentTime > 0 && v.currentTime < 3
  }, undefined, { polling: 80 })
  await view.mouse.move(82, 38)
  await button('返回播放器首页').click()
  await button('打开视频').waitFor()
  await button('文件中心').click()
  await file('示例.WebM').waitFor()
  assert.deepEqual(readFileSync(local), sample)
  assert.deepEqual(errors, [])
  console.log('PASS grid, return, resume, linked folder, local playlist, autoplay, loop and player home')
} catch (error) {
  if (view && !view.isClosed()) console.error(await view.evaluate(() => {
    const v = document.querySelector('video')
    return { body: document.body.innerText.slice(0, 500), error: v?.error?.message, ready: v?.readyState }
  }).catch(() => '无法读取应用'))
  throw error
} finally {
  await app.close()
}
