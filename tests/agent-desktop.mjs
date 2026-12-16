import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/agent-'))
const device = join(root, 'device')
mkdirSync(device)
const folder = join(root, '工作资料')
mkdirSync(join(folder, '产品组'), { recursive: true })
mkdirSync(join(folder, '运营组'))
writeFileSync(join(folder, '产品组', '会议纪要.md'), '今天评审\n仅选中的片段\n后续安排')
writeFileSync(join(folder, '运营组', '会议纪要.md'), '不得发送')
const requests = []
const auth = []
const server = createServer(async (req, res) => {
  let text = ''
  for await (const part of req) text += part
  const body = JSON.parse(text)
  auth.push(req.headers.authorization)
  requests.push(body)
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '**第一段**' } }] }) + '\n\n')
  if (body.messages.at(-1).content === '慢回复') return
  res.end('data: [DONE]\n\n')
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = 'http://127.0.0.1:' + server.address().port + '/v1'
let app, page
try {
  app = await electron.launch({
    executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
    args: process.env.AWH_EXE ? ['--user-data-dir=' + device] : ['.'],
    env: {
      ...process.env, AWH_TEST_ROOT: device,
      CODEX_HOME: join(root, 'codex-home'), CLAUDE_CONFIG_DIR: join(root, 'claude-home'),
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', OPENAI_BASE_URL: 'http://127.0.0.1:1',
      OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '',
    },
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.log(e))
  const shot = async (name) => {
    await page.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect?.getTiming().iterations !== Infinity)
          .map((a) => a.finished)
      )
    )
    await page.screenshot({ path: 'test-results/agent-' + name + '.png', scale: 'css' })
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const go = (name) => page.locator('.sidebar .nav').getByText(name, { exact: true }).click()
  const ask = page.getByLabel('输入消息', { exact: true })
  await page.locator('.hero').waitFor()
  await go('智能体')
  await shot('new')
  await click('模型连接')
  const prefs = page.locator('.prefs')
  await prefs.getByLabel('连接名称').fill('团队模型')
  await prefs.getByLabel(/服务地址/).fill(url)
  await prefs.getByLabel('模型名称').fill('test')
  await prefs.getByLabel('密钥 API Key').fill('test-secret')
  await click('测试连接')
  await prefs.getByText('连接正常').waitFor()
  await click('保存')
  await prefs.locator('.primary:disabled').waitFor()
  await shot('model')
  await click('新增连接')
  await prefs.getByLabel('连接名称').fill('备用连接')
  await prefs.getByLabel(/服务地址/).fill(url + '/second')
  await prefs.getByLabel('模型名称').fill('second')
  await click('保存')
  await prefs.locator('.primary:disabled').waitFor()
  await click('新增连接')
  await click('本地 CLI')
  const cliModel = prefs.getByLabel('选择模型', { exact: true })
  assert.equal(await cliModel.evaluate((el) => el.tagName), 'SELECT')
  assert.equal(await prefs.getByLabel('CLI 版本', { exact: true }).count(), 0)
  await prefs.getByLabel('程序类型').selectOption('codex')
  assert.equal(await prefs.getByLabel('CLI 版本', { exact: true }).evaluate((el) => el.tagName), 'SELECT')
  assert.equal(await cliModel.evaluate((el) => el.tagName), 'SELECT')
  assert.equal(await cliModel.inputValue(), '')
  assert.equal(await prefs.getByLabel('模型名称').count(), 0)
  await shot('cli')
  await prefs.locator('.savebar').getByText('取消').click()
  assert.ok(!readFileSync(join(device, 'model-connections.json'), 'utf8').includes('test-secret'))
  await page.keyboard.press('Escape')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, folder)
  await go('文件中心')
  await click('绑定文件夹')
  await page.getByTitle('产品组/会议纪要.md').click()
  const preview = page.getByLabel('文件预览')
  await preview.evaluate((el) => el.setSelectionRange(5, 11))
  await click('选择片段')
  await click('添加到智能体')
  await ask.fill('对照内容')
  await click('发送')
  await click('确认发送')
  await page.locator('.answer strong').waitFor()
  assert.equal(auth.at(-1), 'Bearer test-secret')
  const body = requests.at(-1).messages.at(-1).content
  assert.ok(body.includes('仅选中的片段'))
  assert.doesNotMatch(body, /后续安排|今天评审|不得发送|产品组|运营组/)
  const count = requests.length
  await ask.fill('找出所有会议纪要')
  await click('发送')
  assert.equal(await page.getByLabel('搜索文件名或路径').inputValue(), '会议纪要')
  assert.equal(requests.length, count)
  await click('关闭文件选择')
  await ask.fill('慢回复')
  await click('发送')
  await page.locator('.message').last().getByText('**第一段**').waitFor()
  await click('停止生成')
  await page.getByText('已停止', { exact: true }).waitFor()
  assert.ok(!JSON.stringify(requests.at(-1)).includes('仅选中的片段'))
  await ask.fill('草稿@')
  const file = page.getByLabel('产品组/会议纪要.md')
  await file.check()
  await shot('picker')
  await click('添加到对话')
  await go('工作台')
  await go('智能体')
  assert.equal(await ask.inputValue(), '草稿')
  await shot('conversation')
  await page.reload()
  await page.locator('.hero').waitFor()
  await go('智能体')
  await page.locator('.answer strong').waitFor()
  assert.equal(await ask.inputValue(), '')
  assert.equal(await page.locator('.compose .refs').count(), 0)
  page.once('dialog', (dialog) => dialog.accept())
  await page.locator('.choices select').selectOption({ label: '备用连接' })
  await ask.fill('独立评估')
  await click('发送')
  await page.locator('.answer strong').waitFor()
  assert.equal(requests.at(-1).model, 'second')
  assert.equal(auth.at(-1), undefined)
  assert.deepEqual(requests.at(-1).messages.slice(1), [{ role: 'user', content: '独立评估' }])
  await page.getByTitle('对话选项').click()
  await click('重命名')
  await page.getByLabel('对话标题').fill('独立会话')
  await click('保存')
  await page.locator('.topic').getByText('独立会话').waitFor()
  await page.getByTitle('对话选项').click()
  page.once('dialog', (dialog) => dialog.accept())
  await click('删除对话')
  await page.locator('.topic').getByText('独立会话').waitFor({ state: 'detached' })
  await go('工作规划')
  await page.locator('header [aria-controls=right-sidebar]').click()
  await page.getByRole('tab', { name: 'AI 助手' }).click()
  await ask.fill('应用内草稿')
  await page.getByTitle('在智能体中打开').click()
  assert.equal(await ask.inputValue(), '应用内草稿')
  await page.locator('.choices select').selectOption({ label: '本地助手' })
  await ask.fill('明天下午三点开一小时发布评审会')
  await click('发送')
  await page.getByText('确认添加').waitFor()
  await page.getByText('发布评审会', { exact: true }).waitFor()
  await shot('proposal')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(990, 690))
  await page.locator('.agent .history').waitFor({ state: 'hidden' })
  await shot('small')
  await page.getByTitle('切换会话列表').click()
  await page.locator('.agent .history').waitFor()
  await page.getByTitle('切换会话列表').click()
  assert.ok(await page.locator('.agent').evaluate((el) => el.scrollWidth === el.clientWidth))
  await go('工作规划')
  await page.getByText('确认添加').waitFor()
  await click('取消')
  await page.getByText('已取消，工作规划未更改。').waitFor()
  console.log('PASS agent workspace')
} catch (e) {
  if (page && !page.isClosed()) await page.screenshot({ path: 'test-results/agent-error.png' })
  throw e
} finally {
  server.closeAllConnections()
  server.close()
  await app?.close()
}
