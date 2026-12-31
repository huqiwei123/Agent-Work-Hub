import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { legacyDoc } from './legacy-word.mjs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import assert from 'node:assert/strict'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/file-open-'))
const device = join(root, 'device')
mkdirSync(device)
const files = []
function sample(name, data) {
  const path = join(root, name)
  writeFileSync(path, data)
  files.push(path)
}
const legacy = process.env.AWH_LEGACY_FIXTURE ? readFileSync(process.env.AWH_LEGACY_FIXTURE) : legacyDoc()
sample('旧文件.doc', legacy)
sample('文本.TXT', '在 Word 打开纯文本')
sample('笔记.md', '# 阅读文档')
sample('资料.json', '{"item":42}')
sample('示例.png', readFileSync('apps/word/icon.png'))
sample('导图.xmind', zipSync({ 'content.json': strToU8(JSON.stringify([
  { title: '导入的工作表', rootTopic: { id: 'root', title: '导入的主题' } },
])) }))
sample('示意图.excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }))
sample('存档.bin', 'unsupported')

const app = await electron.launch({
  executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
  args: process.env.AWH_EXE ? ['--user-data-dir=' + device] : ['.'],
  env: { ...process.env, AWH_TEST_ROOT: device, AWH_TEST_VISIBLE: '0' },
})
let view
try {
  const host = await app.firstWindow()
  host.setDefaultTimeout(12000)
  await host.locator('.hero').waitFor()
  const exported = join(root, '另存.docx')
  await app.evaluate(({ dialog, BrowserWindow, app }, {files, exported}) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setSize(1440, 940)
    win.webContents.setBackgroundThrottling(false)
    app.on('web-contents-created', (_, web) => web.setBackgroundThrottling(false))
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported })
  }, {files, exported})
  const library = () => host.locator('.sidebar .nav').getByText('文件中心', { exact: true }).click()
  const file = name => host.locator('.entry').getByTitle(name, { exact: true })
  async function open(name) {
    const pending = app.context().waitForEvent('page', { timeout: 15000 })
    await file(name).click()
    view = await pending
    view.setDefaultTimeout(15000)
    view.on('pageerror', e => console.error(e.message))
  }
  await library()
  await host.getByRole('button', { name: '上传文件', exact: true }).click()
  await host.locator('.entry').filter({ has: host.getByTitle('示例.png') }).getByTitle('预览图片').click()
  const gallery = host.locator('dialog.photo-preview')
  await gallery.locator('.stage img').waitFor()
  assert.equal(await gallery.locator('.picture-actions button').count(), 11)
  await host.keyboard.press('Escape')
  await gallery.waitFor({ state: 'detached' })
  await file('存档.bin').click()
  await host.getByTitle('关闭文件详情').click()
  await host.locator('.entry').filter({ has: host.getByTitle('文本.TXT') }).getByTitle('更多操作').click()
  await host.getByRole('button', { name: '选择引用片段', exact: true }).click()
  assert.equal(await host.getByLabel('引用正文').inputValue(), '在 Word 打开纯文本')
  await host.getByTitle('返回文件中心').click()
  await open('旧文件.doc')
  const body = view.getByLabel('文档正文')
  await body.getByText('旧版文档中文测试').waitFor()
  assert.match(await body.innerText(), /AWH Legacy 97-2003/)
  await body.click()
  await view.keyboard.press('Control+End')
  await view.keyboard.insertText('已编辑')
  await view.getByRole('button', { name:'另存为' }).click()
  await view.getByRole('button', { name:'Word 文档 (.docx)' }).click()
  await view.getByText('已导出 DOCX', { exact:true }).waitFor()
  assert.match(strFromU8(unzipSync(readFileSync(exported))['word/document.xml']), /已编辑/)
  assert.deepEqual(readFileSync(join(root,'旧文件.doc')), legacy)
  await library()
  await file('旧文件.doc').click()
  await body.getByText('已编辑', { exact:false }).waitFor()
  console.log('DOC routing, editing and DOCX export passed')
  await library()
  await file('文本.TXT').click()
  await view.getByLabel('文档正文').getByText('在 Word 打开纯文本').waitFor()
  console.log('TXT routing, reference and fallback passed')
  await library()
  await host.getByRole('button', { name: '内容块视图', exact: true }).click()
  await open('笔记.md')
  await view.locator('.md h1').getByText('阅读文档').waitFor()
  await library()
  await file('资料.json').click()
  assert.equal(await view.getByLabel('输入', { exact: true }).inputValue(), '{"item":42}')
  await library()
  await open('示例.png')
  await view.getByAltText('示例.png').waitFor()
  await view.getByText('查看模式', { exact: true }).waitFor()
  assert.equal(await view.getByRole('toolbar').count(), 0)
  await view.getByRole('button', { name: '编辑', exact: true }).click()
  await view.getByTitle('旋转', { exact: true }).click()
  await view.getByRole('button', { name: '向右旋转 90°' }).click()
  await view.getByRole('button', { name: '完成', exact: true }).click()
  await view.getByText('查看草稿', { exact: true }).waitFor()
  await view.getByTitle('返回文件中心').click()
  await file('示例.png').click()
  await view.getByText('查看模式', { exact: true }).waitFor()
  await view.getByAltText('示例.png').waitFor()
  assert.equal(await view.getByRole('toolbar').count(), 0)
  console.log('Markdown, JSON and image routing passed')
  await library()
  await open('导图.xmind')
  const tab = view.locator('.sheets').getByTitle('导入的工作表')
  await tab.waitFor()
  await view.locator('.sheets button').first().click()
  await library()
  await file('导图.xmind').click()
  await view.locator('.sheets [aria-pressed=true][title="导入的工作表"]').waitFor()
  assert.equal(await tab.count(), 1)
  console.log('XMind routing and reopening passed')
  await library()
  await open('示意图.excalidraw')
  await view.getByTitle('管理白板').getByText('示意图', { exact: true }).waitFor()
  console.log('Excalidraw routing passed')
} catch (error) {
  if (view && !view.isClosed()) {
    console.error(await view.locator('body').innerText({ timeout: 2000 }).then(s => s.slice(-300)).catch(() => '无法读取应用视图'))
  }
  throw error
} finally {
  await app.close()
}
