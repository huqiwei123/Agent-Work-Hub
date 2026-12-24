import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createRequire } from 'node:module'
import { _electron as electron } from 'playwright-core'
import { detach, dock } from './detach.mjs'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/fitness-'))
writeFileSync(join(root, 'workspace.txt'), root)
const errors = []
const button = (p, name) => p.getByRole('button', { name, exact: true })
let app, page, view
async function choose(file) {
  await app.evaluate(({ dialog }, file) => {
    const original = dialog.showOpenDialog
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [file] }
    }
  }, file)
}
async function start() {
  app = await electron.launch({
    executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
    args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  app.context().on('page', p => {
    p.on('pageerror', e => errors.push(String(e)))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 280)) })
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  await size(1440, 900)
  await page.locator('.hero').waitFor()
}
async function size(w, h) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [w, h])
}
async function open() {
  const [child] = await Promise.all([app.context().waitForEvent('page'), page.locator('.sidebar').getByTitle('健身计划', { exact: true }).click()])
  view = child
  view.setDefaultTimeout(6000)
  await view.locator('.fitness').waitFor()
}
const tab = name => view.getByRole('tab', { name, exact: true }).click()
const click = name => button(view, name).click()
const shot = async name => {
  await view.waitForTimeout(350)
  await view.screenshot({ path: 'test-results/fitness-' + name + '.png', scale: 'css' })
}
try {
  await start()
  await page.locator('.sidebar button:has-text("应用市场")').first().click()
  await choose(resolve('build/local-apps/fitness/manifest.json'))
  await button(page, '上传应用').click()
  await button(page.locator('.product').filter({ hasText: '健身计划' }), '安装').click()
  await page.locator('.modal').getByText(/导入和播放所选本地视频/).waitFor()
  await page.locator('.modal .primary').click()
  await open()
  assert.equal(await view.locator('.day').count(), 7)
  await shot('first')
  await view.locator('.day .add').first().click()
  await view.getByText('杠铃深蹲', { exact: true }).click()
  await view.getByText('引体向上', { exact: true }).click()
  await tab('拉伸')
  await view.getByText('横臂拉伸', { exact: true }).click()
  await click('添加到当天（3）')
  await view.getByLabel('第 1 组重量').fill('22.5')
  const windowId = await detach(app, page, '健身计划')
  await click('添加一组')
  await dock(app, page, windowId, '健身计划')
  assert.equal(await view.locator('.set input').count(), 8)
  const cards = view.locator('.workout')
  await cards.nth(2).dragTo(cards.nth(1))
  assert.deepEqual(await cards.locator('strong').allTextContents(), ['杠铃深蹲', '横臂拉伸', '引体向上'])
  await click('下一周')
  await click('复制上周')
  assert.equal(await view.locator('.workout').count(), 3)
  await view.locator('.workout').first().click()
  assert.equal(await view.getByLabel('第 1 组重量').inputValue(), '22.5')
  await click('复制上周')
  await click('取消')
  await click('今天')
  await view.locator('.workout').first().click()
  await view.locator('.desk-toast').waitFor({ state: 'hidden' })
  await shot('week')
  await tab('身体部位拆解')
  await shot('body')
  await view.getByRole('button', { name: /^正面 · 胸肌/ }).press('Enter')
  await page.evaluate(() => window.desktop.call('navigate', 'fitness', -1))
  await view.getByRole('tab', { name: '身体部位拆解', selected: true }).waitFor()
  await page.evaluate(() => window.desktop.call('navigate', 'fitness', 1))
  await view.getByRole('tab', { name: '动作库', selected: true }).waitFor()
  assert.deepEqual(await view.locator('.entry strong').allTextContents(), ['杠铃卧推'])
  await click('全部标签')
  await shot('actions')
  await click('管理标签')
  await view.getByPlaceholder('新标签名称').fill('力量')
  await click('新增')
  await click('完成')
  await click('新建动作')
  await view.getByLabel('动作名称').fill('哑铃划船')
  const [file] = await Promise.all([view.waitForEvent('filechooser'), click('选择训练部位图片')])
  await file.setFiles(resolve('apps/reader/cover.webp'))
  await view.getByText('cover.webp').waitFor()
  await view.mouse.click(6, 6)
  assert.equal(await view.getByLabel('动作名称').inputValue(), '哑铃划船')
  await view.getByRole('dialog').getByText('力量').click()
  await click('添加到动作库')
  await click('力量')
  assert.deepEqual(await view.locator('.entry strong').allTextContents(), ['哑铃划船'])
  await click('放大训练部位图片')
  const photo = view.locator('dialog img')
  await photo.evaluate(img => img.decode())
  const initial = await photo.boundingBox()
  await photo.dblclick()
  assert.ok((await photo.boundingBox()).width > initial.width)
  await view.mouse.click(6, 6)
  await photo.waitFor({ state: 'hidden' })
  await view.evaluate(() => document.documentElement.dataset.awhTheme = 'dark')
  await tab('本周计划')
  await size(980, 660)
  await shot('compact')
  await size(1440, 900)
  await tab('拉伸库')
  await shot('stretch')
  await tab('健身视频')
  await click('管理标签')
  await view.getByPlaceholder('新标签名称').fill('教程')
  await click('新增')
  await click('完成')
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(20)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const recorded = new Promise(resolve => recorder.ondataavailable = e => resolve(e.data))
    recorder.start()
    for (let i = 0; i < 25; i++) {
      ctx.fillStyle = 'rgb(' + i * 10 + ', 120, 210)'
      ctx.fillRect(0, 0, 300, 150)
      await new Promise(done => setTimeout(done, 55))
    }
    recorder.stop()
    return [...new Uint8Array(await (await recorded).arrayBuffer())]
  })
  const path = join(root, '训练课.webm')
  writeFileSync(path, Buffer.from(bytes))
  await choose(path)
  await button(view, '上传视频').first().click()
  await click('选择健身视频')
  await view.getByRole('dialog').getByText('教程').click()
  await button(view, '添加视频').click()
  await click('教程')
  await click('编辑视频')
  await view.getByLabel('视频标题').fill('训练动作演示')
  await click('保存修改')
  await view.getByText('训练动作演示').waitFor()
  await view.locator('.videos .entry').click()
  await view.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0.1, null, { timeout: 5000 })
  await shot('video')
  const player = view.locator('dialog video')
  await player.evaluate(v => v.pause())
  await player.press('ArrowLeft')
  await view.waitForFunction(() => document.querySelector('dialog video')?.currentTime === 0, null, { timeout: 2500 })
  await view.keyboard.press('Escape')
  await view.locator('dialog').waitFor({ state: 'hidden' })
  // Reuse the imported sample to fill several screens without bundling any media.
  await view.evaluate(async () => {
    const data = await window.awh.read()
    for (const kind of ['action', 'stretch']) {
      data.entries[kind].unshift(...Array.from({ length: 24 }, (_, i) => ({
        id: kind + i, name: '演示 ' + i, video: data.entries.video[0].video, labels: ['肩部'], notes: '动作讲解',
      })))
    }
    await window.awh.save(data)
  })
  await app.close()
  await start()
  await open()
  assert.equal(await view.locator('.workout').count(), 3)
  for (const name of ['动作库', '拉伸库']) {
    await tab(name)
    const grid = view.locator('.exercises')
    await view.waitForFunction(() => {
      const previews = [...document.querySelectorAll('.exercises .motion')]
      const { top, bottom } = document.querySelector('.exercises').getBoundingClientRect()
      return previews.length === 24 && previews.every(card => {
        const rect = card.getBoundingClientRect()
        const video = card.querySelector('video')
        return rect.bottom > top && rect.top < bottom
          ? video?.muted && video.loop && !video.paused && video.currentTime > 0
          : !video
      })
    })
    assert.ok(await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length > 1))
    await grid.locator('.motion').last().evaluate(el => el.scrollIntoView({ block: 'center' }))
    await view.waitForFunction(() => {
      const cards = document.querySelectorAll('.exercises .motion')
      return !cards[0].querySelector('video') && cards[23].querySelector('video')?.currentTime > 0
    })
  }
  await page.locator('.sidebar').getByTitle('工作规划', { exact: true }).first().click()
  await view.waitForFunction(() => !document.querySelector('.motion video'))
  await page.locator('.sidebar').getByTitle('健身计划', { exact: true }).click()
  await view.waitForFunction(() => document.querySelector('.exercises video')?.currentTime > 0)
  await tab('健身视频')
  await view.locator('.videos .entry').click()
  await view.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0.1, null, { timeout: 5000 })
  await view.mouse.click(6, 6)
  await view.locator('dialog video').waitFor({ state: 'hidden' })
  await click('删除视频')
  await click('删除')
  await view.getByText('还没有健身视频').waitFor()
  assert.deepEqual(readFileSync(path), Buffer.from(bytes))
  assert.deepEqual(errors, [])
  console.log('健身计划安装、周计划、肌群、标签、视频导入、播放及重启检查通过')
} catch (error) {
  console.error(root, errors)
  console.error((await (view?.isClosed() === false ? view : page).locator('body').innerText({ timeout: 1500 }).catch(() => '')).slice(-800))
  throw error
} finally {
  await app?.close()
}
