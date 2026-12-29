import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import { newConnection } from '../packages/shared/agent.ts'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/tokens-'))
const server = createServer(async (req, res) => {
  let body = ''
  for await (const part of req) body += part
  const { model, stream, stream_options } = JSON.parse(body)
  const usage = model === 'missing' ? undefined : {
    prompt_tokens: model === 'fast' ? 2300 : 1200, completion_tokens: 400,
  }
  if (stream) {
    assert.ok(stream_options.include_usage)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n')
    res.end('data: ' + JSON.stringify({ choices: [], usage }) + '\n\ndata: [DONE]\n\n')
  } else res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage }))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port
writeFileSync(join(root, 'model-connections.json'), JSON.stringify(['团队模型', '备用连接', '本地模型'].map((name, i) => ({
  ...newConnection(), name, id: 'test-' + i, primary: !i, url, model: 'basic', additionalModels: 'fast, missing',
}))))
let app
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.locator('.hero').waitFor()
  await page.evaluate(async () => {
    const call = window.desktop.call
    for (const [id, model] of [['test-0', 'basic'], ['test-0', 'fast'], ['test-1', 'missing']]) {
      await call('assistant', id, {
        active: 'bot', thread: crypto.randomUUID(), id: crypto.randomUUID(), input: 'hello',
        model, history: [], files: [],
      })
    }
    await call('model', 'test-0', 'hello')
  })
  await page.locator('.workspace').first().click()
  await page.locator('#user-menu button:has-text("设置")').click()
  await page.locator('.prefs nav').getByText('Token 用量').click()
  const panel = page.locator('.token-usage')
  const rows = panel.locator('tbody tr')
  await rows.first().waitFor()
  assert.equal(await rows.count(), 3)
  assert.deepEqual(await rows.first().locator('td').allTextContents().then(r => r.map(v => v.trim())), Array(3).fill('5,900'))
  assert.equal(await panel.locator('.summary b').innerText(), '5,900')
  await panel.locator('.segments button').last().focus()
  await page.keyboard.press('Tab')
  await panel.locator('.tooltip').first().waitFor()
  await panel.locator('.segments button').nth(1).focus()
  async function capture(name) {
    await page.mouse.move(1, 1)
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter(a =>
      a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.invalidate())
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return (await win.webContents.capturePage(undefined, { stayHidden: true })).resize({ width: win.getSize()[0] }).toPNG().toString('base64')
    })
    writeFileSync('test-results/tokens-' + name + '.png', Buffer.from(png, 'base64'))
  }
  assert.equal(await panel.locator('.breakdown i').first().evaluate(el => el.offsetWidth), 10)
  await capture('week')
  await rows.nth(1).locator('td button').first().click()
  assert.equal(await panel.locator('.empty').innerText(), '提供商未返回用量')
  await rows.nth(2).locator('td button').first().click()
  assert.equal(await panel.locator('.empty').innerText(), '该时段暂无调用')
  await rows.first().locator('td button').first().click()
  assert.equal(await panel.locator('.column').count(), 24)
  await panel.locator('.segments button').last().click()
  assert.ok(await panel.locator('.column').count() >= 28)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(990, 690))
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForFunction(() => document.documentElement.classList.contains('night'))
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth))
  assert.equal(await panel.locator('.summary b').evaluate(el => getComputedStyle(el).color), 'rgb(237, 241, 252)')
  await capture('month')
  assert.deepEqual(errors, [])
  console.log('Token usage desktop checks passed')
} finally {
  await app?.close()
  server.close()
}
