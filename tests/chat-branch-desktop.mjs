import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/chat-branch-'))
const calls = []
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { messages, stream } = JSON.parse(raw)
  calls.push(messages)
  const content = '模拟答复第' + calls.length + '轮'
  if (!stream) return res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
  if (!JSON.stringify(messages.at(-1)).includes('保持生成')) res.end('data: [DONE]\n\n')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let app
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await page.waitForSelector('.hero')
  await page.evaluate(url => window.desktop.call('saveConnection', {
    kind: 'api', id: '', name: '本机模拟', url, model: 'mock', key: '', primary: true, remember: true,
  }), 'http://127.0.0.1:' + server.address().port)
  await page.reload()
  await page.waitForSelector('.hero')
  const history = () => page.evaluate(() => window.desktop.call('history'))
  const branch = page.getByRole('button', { name: '临时分支', exact: true })
  const close = page.getByRole('button', { name: '关闭临时分支', exact: true })
  const ask = page.getByLabel('输入消息', { exact: true })
  async function send(text) {
    const n = calls.length + 1
    await ask.fill(text)
    await ask.press('Enter')
    await page.getByText('模拟答复第' + n + '轮', { exact: true }).last().waitFor()
    return calls.at(-1)
  }
  await page.locator('.sidebar').getByText('智能体', { exact: true }).click()
  await send('原始问题')
  await ask.fill('尚未发送的草稿')
  await branch.click()
  const saved = await history()
  assert.equal(saved.length, 1)
  assert.equal(await ask.inputValue(), '')
  const first = await send('分支追问')
  assert.match(JSON.stringify(first), /原始问题.*模拟答复第1轮.*分支追问/s)
  assert.doesNotMatch(JSON.stringify(first), /尚未发送的草稿/)
  const second = await send('临时补充')
  assert.match(JSON.stringify(second), /分支追问.*模拟答复第2轮.*临时补充/s)
  assert.deepEqual(await history(), saved)
  await close.click()
  assert.equal(await ask.inputValue(), '尚未发送的草稿')
  const normal = await send('回到主线')
  assert.match(JSON.stringify(normal), /原始问题.*模拟答复第1轮.*回到主线/s)
  assert.doesNotMatch(JSON.stringify(normal), /分支追问|临时补充|模拟答复第2轮/)
  await branch.click()
  await send('保持生成')
  await close.click()
  await branch.waitFor()
  assert.equal((await history()).length, 1)
  assert.doesNotMatch(JSON.stringify(await history()), /保持生成|分支追问|临时补充/)
  console.log('PASS 主对话继承上下文、多轮分支、保留草稿、生成中关闭、历史隔离')
  await page.locator('.sidebar').getByTitle('笔记本', { exact: true }).click()
  const drawer = page.locator('#right-sidebar')
  await drawer.getByRole('tab', { name: '笔记助手' }).click()
  await send('笔记原始问题')
  await branch.click()
  const notes = await history()
  assert.match(JSON.stringify(await send('笔记分支')), /笔记原始问题.*笔记分支/s)
  await close.click()
  assert.deepEqual(await history(), notes)
  await page.reload()
  await drawer.getByRole('tab', { name: '笔记助手' }).waitFor()
  assert.equal(await close.count(), 0)
  assert.doesNotMatch(JSON.stringify(await history()), /笔记分支/)
  console.log('PASS 笔记助手会话分支和重载后历史隔离')
  await page.locator('.sidebar .nav').filter({ hasText: '应用市场' }).click()
  await page.getByRole('button', { name: '创建应用', exact: true }).click()
  const studio = page.locator('.studio')
  const field = studio.locator('textarea')
  async function propose(text) {
    const n = calls.length + 1
    await field.fill(text)
    await field.press('Enter')
    await studio.getByText('模拟答复第' + n + '轮', { exact: true }).waitFor()
    return calls.at(-1)
  }
  await propose('做一款日历应用')
  await field.fill('待修改方案')
  await branch.click()
  const historyBefore = await page.evaluate(() => window.desktop.call('workshopHistory'))
  assert.match(JSON.stringify(await propose('分支专用配色方案')), /日历应用.*分支专用配色方案/s)
  await close.click()
  assert.deepEqual(await page.evaluate(() => window.desktop.call('workshopHistory')), historyBefore)
  assert.equal(await field.inputValue(), '待修改方案')
  assert.equal(await studio.getByText('分支专用配色方案').count(), 0)
  console.log('PASS 应用工坊临时分支上下文、草稿、历史隔离')
} finally {
  await app?.close()
  server.closeAllConnections()
  server.close()
}
