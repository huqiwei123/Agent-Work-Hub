import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { _electron as electron } from 'playwright-core'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/assistant-split-'))
const calls = []
const picture = 'data:image/webp;base64,' + readFileSync('apps/notebook/cover-samples/sampleblueprint.webp').toString('base64')
let stage = 'summary'
let page
const split = async primary => page.evaluate(primary => {
  const notebook = { id: 'notebook', rect: { x: 0, y: 60, width: 490, height: 800 } }
  const pdf = { id: 'pdf', rect: { x: 500, y: 60, width: 460, height: 800 } }
  const [active, other] = primary === 'pdf' ? [pdf, notebook] : [notebook, pdf]
  return window.desktop.call('place', active.id, active.rect, other)
}, primary)
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  calls.push(body)
  const tool = body.tools?.[0]?.function.name
  // Transfer focus after the PDF question was accepted and before the draft reaches the sidebar.
  if (tool) await split('notebook')
  const content = (stage === 'named' || stage === 'missing') && tool
    ? JSON.stringify({ [tool]: { title: stage === 'named' ? '立库项目' : '新建目标', operation: 'append', body: '附加摘要' } })
    : stage === 'draw' ? '仓库俯视图' : stage === 'picture' && tool
    ? JSON.stringify({ [tool]: { title: '立库项目', operation: 'append', body: '![](image:1)' } })
    : tool ? JSON.stringify({ [tool]: {
    title: '立库项目', operation: 'insertAfter', original: '1. 支持智能库', body: '支持 **多仓库** 管理。',
  } }) : '支持多仓库管理。'
  const message = stage === 'draw' ? { content, images: [picture] } : { content: stage === 'pin' ? '固定助手收到 PDF。' : content }
  if (!body.stream) return res.end(JSON.stringify({ choices: [{ message }] }))
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.end('data: ' + JSON.stringify({ choices: [{ delta: message }] }) + '\n\ndata: [DONE]\n\n')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let app
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['.', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
    env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await page.waitForSelector('.hero')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await page.evaluate(url => window.desktop.call('saveConnection', {
    kind: 'api', id: '', name: '本地模拟', url, model: 'mock', key: '', primary: true, remember: true,
  }), 'http://127.0.0.1:' + server.address().port)
  await page.reload()
  await page.waitForSelector('.hero')
  async function open(title) {
    const [view] = await Promise.all([
      app.context().waitForEvent('page', { timeout: 12000 }),
      page.locator('.sidebar').getByTitle(title, { exact: true }).click(),
    ])
    view.setDefaultTimeout(12000)
    return view
  }
  const notebook = await open('笔记本')
  const body = notebook.getByLabel('笔记正文')
  await body.waitFor()
  await notebook.getByRole('button', { name: '新建文档', exact: true }).click()
  const title = notebook.getByLabel('文档标题')
  await title.fill('立库项目')
  await title.press('Enter')
  await notebook.keyboard.insertText('WMS功能')
  await notebook.keyboard.press('Enter')
  await notebook.keyboard.type('1. ')
  await notebook.keyboard.insertText('支持智能库')
  await notebook.keyboard.press('Enter')
  await notebook.keyboard.insertText('第二项')
  const items = body.locator('ol li')
  await items.nth(1).waitFor()
  const pdf = await open('PDF')
  const doc = await PDFDocument.create()
  doc.addPage([600, 780]).drawText('WMS Report', { x: 50, y: 674, size: 30 })
  await pdf.locator('input[type=file]').setInputFiles({
    name: 'WMS.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()),
  })
  await pdf.locator('.textLayer span').filter({ hasText: 'WMS Report' }).waitFor()
  await pdf.getByTitle('PDF 阅读助手', { exact: true }).click()
  const panel = page.locator('#right-panel-assistant')
  const ask = panel.getByLabel('输入消息', { exact: true })
  const card = panel.locator('.collaboration').last()
  const confirm = card.getByRole('button', { name: '确认写入' })
  const awaiting = panel.locator('.tool-call[data-state=waiting]')
  async function propose() {
    await ask.fill('总结精简，@笔记助手 写入到 1.支持智能库 后')
    await split('pdf')
    await ask.press('Enter')
    await confirm.waitFor()
    assert.equal(await awaiting.count(), 1)
    assert.match(await card.innerText(), /立库项目.*在「1. 支持智能库」后插入/s)
    assert.deepEqual(calls.at(-1).tools.map(t => t.function.name), ['notebook_edit'])
    assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /立库项目.*1\. 支持智能库/)
    assert.match(JSON.stringify(calls.at(-2).messages.at(-1)), /第 1 \/ 1 页/)
  }
  await propose()
  await card.getByRole('button', { name: '取消' }).click()
  await awaiting.waitFor({ state: 'hidden' })
  assert.doesNotMatch(await body.innerText(), /多仓库/)
  await propose()
  await confirm.click()
  await card.getByText('已更新笔记「立库项目」').waitFor()
  assert.equal(await title.inputValue(), '立库项目')
  assert.equal(await items.count(), 2)
  assert.equal(await items.first().locator('strong').innerText(), '多仓库')
  assert.equal(await items.last().innerText(), '第二项')
  await propose()
  await body.focus()
  await notebook.keyboard.insertText('手动改动')
  await confirm.click()
  await card.getByText(/变化|失效/).waitFor()
  assert.equal(await awaiting.count(), 0)
  assert.equal(await body.locator('strong').count(), 1)
  console.log('PASS 分屏中途切换焦点、取消、确认写入、笔记变化拒绝写入')

  stage = 'draw'
  await ask.fill('根据总体布局绘制平面俯视图')
  await split('pdf')
  await ask.press('Enter')
  await panel.locator('img[src^="data:image/webp"]').last().waitFor()
  stage = 'picture'
  await ask.fill('@笔记助手 将这幅图插入到笔记最后的位置')
  await split('pdf')
  await ask.press('Enter')
  await confirm.waitFor()
  assert.match(await card.innerText(), /立库项目.*追加到笔记末尾/s)
  assert.match(JSON.stringify(calls.at(-1).messages), /!\[\]\(image:1\)/)
  assert.ok(!JSON.stringify(calls).includes(picture))
  assert.equal(await card.locator('.body img').getAttribute('src'), picture)
  assert.equal(await body.locator('img').count(), 0)
  await confirm.click()
  await card.getByText('已更新笔记「立库项目」').waitFor()
  await body.locator('img').waitFor()
  assert.equal(await body.locator('img').count(), 1)
  assert.equal(await items.count(), 2)
  assert.match(await body.innerText(), /第二项/)
  console.log('PASS 使用上轮原图，预览和确认后追加到当前笔记，不再上传图片')

  async function appendTo(name) {
    await ask.fill('精简议标函，@笔记助手 写入到《' + name + '》中')
    await split('pdf')
    await ask.press('Enter')
    await confirm.waitFor()
    assert.match(await card.innerText(), /追加到笔记末尾，找不到同名笔记时新建/)
  }
  stage = 'named'
  await appendTo('立库项目')
  await body.focus()
  await notebook.keyboard.press('Control+Home')
  await notebook.keyboard.insertText('等待期间编辑')
  await notebook.getByRole('button', { name: '新建文档', exact: true }).click()
  await title.fill('其他笔记')
  await confirm.click()
  await card.getByText('已更新笔记「立库项目」').waitFor()
  assert.equal(await title.inputValue(), '其他笔记')
  assert.doesNotMatch(await body.innerText(), /附加摘要/)
  if (!await notebook.locator('.library').isVisible())
    await notebook.getByTitle('展开侧栏', { exact: true }).click()
  await notebook.locator('.recent button').filter({ hasText: '立库项目' }).first().click()
  await body.getByText('附加摘要', { exact: true }).waitFor()
  assert.match(await body.innerText(), /等待期间编辑.*附加摘要/s)
  assert.equal(await body.locator('img').count(), 1)
  stage = 'missing'
  await appendTo('新建目标')
  await confirm.click()
  await card.getByText('已新建笔记「新建目标」').waitFor()
  assert.equal(await title.inputValue(), '立库项目')
  await appendTo('新建目标')
  await confirm.click()
  await card.getByText('已更新笔记「新建目标」').waitFor()
  assert.equal(await body.getByText('附加摘要', { exact: true }).count(), 1)
  console.log('PASS 指定标题追加保留等待期间编辑、切换不改目标、缺失新建后继续追加')

  // Use the real split tabs here so that a native pane click also changes host focus.
  const tab = name => page.locator('header .tab-member').filter({ hasText: name })
  const pin = page.getByRole('button', { name: '固定当前助手' })
  assert.equal(await pin.count(), 0)
  await tab('笔记本').click()
  const area = await page.locator('.app-view').boundingBox()
  await tab('PDF').locator('.app-icon').hover()
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.95, area.y + area.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.locator('[data-split=x]').waitFor()
  await pin.click()
  await ask.fill('根据当前 PDF 回答')
  await app.evaluate(({ BrowserWindow }) => {
    const left = BrowserWindow.getAllWindows()[0].contentView.children
      .filter(view => view.getVisible() && view.webContents?.getURL() === 'awh://app/')
      .sort((a, b) => a.getBounds().x - b.getBounds().x)[0]
    for (const type of ['mouseDown', 'mouseUp'])
      left.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x: 4, y: 4 })
  })
  await tab('笔记本').locator('[aria-current]').waitFor()
  const agents = page.getByRole('group', { name: '选择分屏智能体' })
  const selected = agents.locator('[aria-pressed=true]')
  assert.equal(await selected.innerText(), 'PDF 阅读助手')
  assert.equal(await ask.inputValue(), '根据当前 PDF 回答')
  stage = 'pin'
  const before = calls.length
  await ask.press('Enter')
  await panel.getByText('固定助手收到 PDF。', { exact: true }).waitFor()
  assert.equal(calls.length, before + 1)
  assert.match(JSON.stringify(calls.at(-1).messages.at(-1)), /第 1 \/ 1 页/)
  await agents.getByText('笔记助手').click()
  await ask.fill('笔记草稿')
  await tab('PDF').click()
  await tab('PDF').locator('[aria-current]').waitFor()
  assert.equal(await selected.innerText(), '笔记助手')
  assert.equal(await ask.inputValue(), '笔记草稿')
  await pin.click()
  assert.equal(await pin.getAttribute('aria-pressed'), 'false')
  assert.equal(await selected.innerText(), 'PDF 阅读助手')
  await tab('笔记本').click()
  assert.equal(await ask.inputValue(), '笔记草稿')
  await pin.click()
  await page.getByTitle('退出分屏').click()
  assert.equal(await pin.count(), 0)
  console.log('PASS 分屏固定助手、焦点切换、PDF 上下文、手动换助手、取消固定与退出分屏')
} finally {
  await app?.close()
  server.close()
}
