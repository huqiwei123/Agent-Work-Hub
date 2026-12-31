import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { PDFDocument } from 'pdf-lib'
import { _electron as electron } from 'playwright-core'
import { restoreLayout } from '../frontend/src/sessionLayout.ts'

const parse = raw => restoreLayout(raw, id => ['plan', 'notebook', 'pdf'].includes(id),
  () => true, ['home'], ['plan'])
assert.equal(parse('{'), undefined)
assert.deepEqual(parse('{"tabs":[]}').tabs, ['plan'])
const partial = parse(JSON.stringify({ tabs: ['missing', 'pdf', 'pdf'], active: 'missing',
  split: { ids: ['missing', 'pdf'], axis: 'x', ratio: 0.42 } }))
assert.deepEqual(partial.tabs, ['pdf', 'plan'])
assert.equal(partial.active, 'pdf')
assert.equal(partial.split, undefined)
assert.equal(parse(JSON.stringify({ tabs: ['pdf', 'notebook'], active: 'plan',
  split: { ids: ['pdf', 'notebook'], axis: 'y', ratio: 0.4 } })).split.axis, 'y')

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/session-layout-'))
const file = resolve(root, 'sample.pdf')
const doc = await PDFDocument.create()
for (let i = 1; i <= 4; i++) doc.addPage([600, 800]).drawText('Page ' + i)
writeFileSync(file, await doc.save())
let app, host
async function launch() {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['.', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
    env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  host = await app.firstWindow()
  host.setDefaultTimeout(12000)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await host.locator('header .tab').first().waitFor()
}
async function open(name) {
  const [view] = await Promise.all([
    app.context().waitForEvent('page', { timeout: 12000 }),
    host.locator('.sidebar').getByTitle(name, { exact: true }).click(),
  ])
  view.setDefaultTimeout(12000)
  return view
}
const tabs = () => host.locator('header .tab-member .cut').allTextContents()
const tab = name => host.locator('header .tab-member').filter({ hasText: name })
const divider = () => host.getByLabel('调整分屏比例')
const pin = () => host.getByRole('button', { name: '固定当前助手' })
try {
  await launch()
  await host.locator('.hero').waitFor()
  const notebook = await open('笔记本')
  await notebook.getByLabel('笔记正文').waitFor()
  const pdf = await open('PDF')
  await pdf.locator('input[type=file]').setInputFiles(file)
  await pdf.locator('.doc-title').waitFor()
  await pdf.getByTitle('PDF 阅读助手', { exact: true }).click()
  await host.locator('#right-panel-assistant').waitFor()
  const area = await host.locator('.app-view').boundingBox()
  await tab('笔记本').locator('.app-icon').hover()
  await host.mouse.down()
  await host.mouse.move(area.x + area.width * 0.95, area.y + area.height / 2, { steps: 8 })
  await host.mouse.up()
  await divider().waitFor()
  await tab('PDF').click()
  await pin().click()
  await tab('笔记本').click()
  await divider().press('ArrowRight')
  const ratio = await divider().getAttribute('aria-valuenow')
  assert.notEqual(ratio, '50')
  assert.deepEqual(await tabs(), ['工作规划', 'PDF', '笔记本'])
  await host.waitForFunction(root => JSON.parse(localStorage.getItem('awh:layout:' + root))?.pdf?.startsWith('local-pdf:'), root)
  await pdf.getByTitle('放大', { exact: true }).click()
  await pdf.getByLabel('页码').fill('2')
  await pdf.getByLabel('页码').press('Enter')
  await pdf.locator('.textLayer span').filter({ hasText: 'Page 2' }).waitFor()
  await delay(400)
  assert.equal(await pdf.getByLabel('页码').inputValue(), '2')
  await tab('笔记本').click()
  await tab('笔记本').locator('[aria-current]').waitFor()
  console.log('PASS 退出前定位到 PDF 第 2 页，笔记本获得焦点')
  await app.close()
  await launch()
  assert.deepEqual(await tabs(), ['工作规划', 'PDF', '笔记本'])
  await tab('笔记本').locator('[aria-current]').waitFor()
  assert.equal(await divider().getAttribute('aria-valuenow'), ratio)
  assert.equal(await pin().getAttribute('aria-pressed'), 'true')
  assert.equal(await host.locator('.split-agents [aria-pressed=true]').innerText(), 'PDF 阅读助手')
  for (let i = 0; i < 120 && app.context().pages().length < 3; i++) await delay(100)
  const views = app.context().pages().filter(p => p !== host)
  assert.equal(views.length, 2)
  const reader = await Promise.any(views.map(async p => {
    await p.locator('.doc-title').waitFor({ timeout: 12000 })
    return p
  }))
  assert.equal(await reader.locator('.doc-title').innerText(), 'sample.pdf')
  await reader.locator('.textLayer span').filter({ hasText: 'Page 2' }).waitFor()
  assert.equal(await reader.getByLabel('页码').inputValue(), '2')
  assert.equal(await reader.locator('.percent').innerText(), '120%')
  console.log('PASS 重启后恢复标签顺序、分屏比例、焦点、固定助手和 PDF 文件、页码与缩放')
  await tab('工作规划').click()
  await host.locator('[data-split]').waitFor({ state: 'detached' })
  await app.close()
  doc.addPage()
  writeFileSync(file, await doc.save())
  await launch()
  await tab('工作规划').locator('[aria-current]').waitFor()
  assert.equal(await divider().count(), 0)
  await tab('笔记本').click()
  await divider().waitFor()
  assert.equal(await pin().getAttribute('aria-pressed'), 'true')
  await host.waitForFunction(root => JSON.parse(localStorage.getItem('awh:layout:' + root))?.pdf === '', root)
  console.log('PASS 后台分屏保持分组，文件内容变化时清除失效的 PDF 引用')
} finally {
  await app?.close()
}
