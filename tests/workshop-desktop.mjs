import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/workshop-'))
let builds = 0
const prompts = []
const efforts = []
const server = createServer(async (req, res) => {
  let body = ''
  for await (const bytes of req) body += bytes
  const { messages, reasoning_effort } = JSON.parse(body)
  efforts.push(reasoning_effort)
  prompts.push(messages.at(-1).content)
  const generate = messages[0].content.includes('只返回单个严格 JSON')
  const content = !generate ? '方案 · 计数器，读取并保存一项本地数字' :
    ++builds === 1 ? '不完整' : JSON.stringify({
      manifest: { name: '我的计数器', description: '记录计数', permissions: ['storage.read', 'storage.write'],
        settings: [{ key: 'step', type: 'number', label: '每次增加', default: 1 }] },
      summary: '计数器已就绪', compatible: true, bump: 'minor', symbol: '🔢', color: '#4169af',
      js: `const button = document.createElement('button')
      let count = (await awh.read())?.count ?? 0
      button.textContent = '计数 ' + count
      button.onclick = async () => { count++; await awh.save({count}); button.textContent = '计数 ' + count }
      document.querySelector('#app').append(button); awh.ready()`,
      css: 'button { font-size: ' + (12 + builds) + 'px }',
    })
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ choices: [{ message: { content } }] }))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port + '/v1'
writeFileSync(join(root, 'model-connections.json'), JSON.stringify([{
  id: 'test', name: '本机测试', kind: 'api', url, full: false, key: '', model: 'studio', remember: true, primary: true,
}]))
let app, page
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['.'], env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7000)
  page.on('pageerror', e => console.error(e))
  const btn = name => page.getByRole('button', { name, exact: true })
  const click = name => btn(name).click()
  const send = async text => {
    await page.locator('.composer textarea').fill(text)
    await click('发送需求')
  }
  const shot = async name => page.screenshot({ path: join(root, name + '.png'), scale: 'css' })
  await page.waitForSelector('.hero')
  await page.locator('.sidebar .nav').filter({ hasText: '应用市场' }).click()
  await shot('market')
  await click('修改应用')
  assert.equal(await page.locator('.library .entry').count(), 0)
  await page.getByPlaceholder('搜索本地应用').fill('工作规划')
  await page.getByText(/该应用为 AWH 官方内置应用/).waitFor()
  await page.locator('.top').getByText('应用市场').click()
  await click('创建应用')
  await shot('workshop')
  await send('请修改工作规划的首页')
  await page.getByText(/该应用为 AWH 官方内置应用/).waitFor()
  assert.equal(prompts.length, 0)
  await page.getByLabel('推理强度').selectOption('medium')
  await send('做个计数器')
  await page.getByText('开始创建', { exact: true }).waitFor()
  await page.getByLabel('推理强度').selectOption('high')
  await click('开始创建')
  await page.getByText('隔离预览 · 临时数据').waitFor()
  assert.equal(builds, 2)
  assert.deepEqual(efforts, ['medium', 'high', 'high'])
  const preview = app.context().pages().find(p => p.url().startsWith('awh://preview/'))
  assert.ok(preview)
  assert.equal(await preview.evaluate(() => typeof window.desktop), 'undefined')
  await preview.getByText('计数 0').click()
  await preview.getByText('计数 1').waitFor()
  const apps = join(root, '.awh', 'apps')
  assert.equal(readdirSync(apps).length, 0)
  await click('应用信息')
  await shot('draft')
  await click('导入并安装')
  await click('确认安装')
  const card = page.locator('.product').filter({ hasText: '我的计数器' })
  await card.getByText('打开').waitFor()
  const id = readdirSync(apps)[0]
  const version = () => JSON.parse(readFileSync(join(apps, id, 'manifest.json'), 'utf8')).version
  assert.equal(version(), '1.0.0')
  assert.equal(await page.evaluate(id => window.desktop.call('get', id), id), null)
  await card.getByText('配置').click()
  const options = page.locator('.app-detail')
  await options.getByLabel('每次增加').fill('5')
  await options.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByText('配置已保存', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await card.getByText('配置').click()
  await options.getByLabel('每次增加').waitFor()
  assert.equal(await options.getByLabel('每次增加').inputValue(), '5')
  await page.keyboard.press('Escape')
  await page.evaluate(id => window.desktop.call('put', id, { count: 987654321 }), id)
  await click('修改应用')
  await page.locator('.library .entry').filter({ hasText: '我的计数器' }).click()
  await send('放大字体')
  await page.locator('dialog[open] .primary').click()
  await click('开始修改')
  await page.getByText('隔离预览 · 临时数据').waitFor()
  assert.ok(prompts.at(-1).includes('document.createElement'))
  assert.ok(!prompts.join('').includes('987654321'))
  await click('代码')
  await click('styles.css')
  assert.match(await page.locator('.source pre').innerText(), /15px/)
  await click('确认更新')
  await page.locator('dialog[open] .primary').click()
  await click('确认安装')
  await card.getByText('打开').waitFor()
  assert.equal(version(), '1.1.0')
  assert.deepEqual(await page.evaluate(id => window.desktop.call('get', id), id), { count: 987654321 })
  await click('修改应用')
  await page.locator('.library .entry').filter({ hasText: '我的计数器' }).click()
  await click('恢复 v1.0.0')
  await page.locator('dialog[open] .primary').click()
  await click('确认安装')
  await card.getByText('打开').waitFor()
  assert.equal(version(), '1.0.0')
  console.log('Workshop regression passed', root)
} catch (error) {
  console.error(root, (await page?.locator('body').innerText().catch(() => ''))?.slice(-600))
  await page?.screenshot({ path: join(root, 'error.png') }).catch(() => {})
  throw error
} finally {
  await app?.close()
  server.close()
}
