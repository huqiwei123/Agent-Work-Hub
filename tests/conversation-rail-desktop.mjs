import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'

// Render the current workspace's UI in a separate profile without the development watcher.
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/rail-test-'))
console.log('Test directory:', root)
writeFileSync(join(root, 'workspace.txt'), root)
const server = await createServer({
  configFile: false, root: resolve('frontend'), plugins: [vue()], cacheDir: join(root, 'vite'), logLevel: 'error',
  server: { port: 5300, host: '127.0.0.1', watch: null, hmr: false, fs: { allow: [process.cwd()] } },
})
let app
try {
  await server.listen()
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: ['.'],
    env: { ...process.env, ELECTRON_RENDERER_URL: server.resolvedUrls.local[0], AWH_TEST_ROOT: root, AWH_TEST_VISIBLE: '0' },
  })
  app.context().setDefaultTimeout(15000)
  const host = await app.firstWindow()
  const errors = []
  host.on('pageerror', e => errors.push(e.message))
  await host.waitForSelector('.hero')
  await host.evaluate(async () => {
    const { useHub } = await import('/src/store.ts')
    const { useAgent } = await import('/src/agent.ts')
    window.hub = useHub()
    window.agent = useAgent()
    window.hub.active = 'bot'
  })
  for (const [id, name] of [['bot', '智能体'], ['plan', '工作规划'], ['browser', '浏览器'], ['x-feed', 'X 订阅']]) {
    if (id !== 'bot') {
      await host.locator('.sidebar').getByTitle(name, { exact: true }).click()
      await host.evaluate(id => {
        window.hub.sidebarTabs[id] = 'assistant'
        window.hub.rightOpen = true
      }, id)
    }
    await host.waitForSelector(id === 'x-feed' ? '.feedchat' : id === 'bot' ? '.agent' : '.agent.small')
    await host.evaluate(id => {
      const questions = Array.from({ length: 18 }, (_, i) => ({
        ask: '第 ' + (i + 1) + ' 轮 · 核对项目列表和聊天历史',
        answer: '通过定位条可以跳回之前的问题，查看回答和之前的上下文。'.repeat(5),
        files: [], status: 'chat', time: Date.now() + i,
      }))
      if (id === 'x-feed') {
        window.hub.feed.conversation = questions.map(q => ({ question: q.ask, reply: q.answer, posts: [] }))
      } else window.agent.selected.messages = questions
    }, id)
    const area = host.locator('.thread.scroll,.feedchat [role=log]')
    const ticks = host.locator('.conversation-rail .rail-tick')
    const card = host.locator('.rail-card')
    await ticks.nth(17).waitFor()
    for (const size of id === 'bot' ? [820, 520] : [440, 320, 268]) {
      await area.evaluate((el, width) => {
        Object.assign(el.parentElement.style, {
          width: width + 'px', maxWidth: width + 'px', alignSelf: 'start', marginLeft: '0',
        })
      }, size)
      await ticks.nth(2).hover()
      await card.waitFor()
      assert.match(await card.innerText(), /第 3 轮/)
      await host.waitForFunction(() => {
        const a = document.querySelector('.thread.scroll,.feedchat [role=log]')
        const r = document.querySelector('.conversation-rail').getBoundingClientRect()
        const c = document.querySelector('.rail-card')?.getBoundingClientRect()
        const box = a.getBoundingClientRect()
        return c && r.left >= 0 && r.right + 4 <= box.left && c.right <= Math.min(box.right, innerWidth)
          && a.scrollWidth <= a.clientWidth + 1
      }, null, { polling: 100 })
    }
    await card.getByTitle('添加书签').click()
    await card.getByTitle('移除书签').waitFor()
    const clip = await host.locator('.conversation-rail').evaluate(el => {
      const r = el.getBoundingClientRect()
      return { x: Math.floor(r.left) - 2, y: Math.round(r.y + r.height / 2) - 145, width: 390, height: 290 }
    })
    const screenshot = async suffix => {
      const image = await app.evaluate(async ({ BrowserWindow }, clip) =>
        (await BrowserWindow.getAllWindows()[0].webContents.capturePage(clip)).toPNG().toString('base64'), clip)
      writeFileSync(join(root, id + suffix + '.png'), Buffer.from(image, 'base64'))
    }
    await screenshot('-preview')
    await ticks.nth(2).click()
    await card.waitFor({ state: 'hidden' })
    const offset = await area.evaluate(el =>
      el.querySelectorAll('[data-rail-row]')[2].getBoundingClientRect().top - el.getBoundingClientRect().top)
    assert.ok(Math.abs(offset - 8) < 3)
    await screenshot('-jump')
    console.log(id, 'passed')
  }
  assert.deepEqual(errors, [])
} finally {
  await app?.close()
  await server.close()
}
