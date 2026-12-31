import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { _electron as electron } from 'playwright-core'
import { fixture } from './codex-fixture.mjs'

const f = await fixture()
let app, page
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: ['.'],
    env: { ...process.env, AWH_TEST_ROOT: f.root, AWH_TEST_VISIBLE: '0' },
  })
  app.context().setDefaultTimeout(15000)
  const host = await app.firstWindow()
  await host.waitForSelector('.hero')
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ filePaths: [path], canceled: false })
  }, f.cwd)
  ;[page] = await Promise.all([app.context().waitForEvent('page'),
    host.locator('.sidebar').getByTitle('Codex', { exact: true }).click()])
  await page.locator('.empty-list').waitFor()
  await page.locator('.side-head').getByTitle('添加项目').click()
  await page.locator('.project-pick').getByText('Agent Work Hub').waitFor()
  const box = page.locator('textarea')
  const index = async () => (await f.client.call('thread/list', { archived: false, modelProviders: [] })).data
  async function send(text) {
    const n = f.prompts.length + 1
    await box.fill(text)
    await box.press('Enter')
    await page.locator('.prose').getByText('已完成第 ' + n + ' 次检查').waitFor()
    await page.locator('.thinking').waitFor({ state: 'hidden' })
    return f.prompts.at(-1)
  }
  await send('初次检查')
  const [first] = await index()
  await box.fill('未发送的原稿')
  await page.getByRole('button', { name: '临时分支', exact: true }).click()
  assert.equal(await box.inputValue(), '')
  assert.match(await send('临时任务甲'), /初次检查.*临时任务甲/s)
  assert.match(await send('临时任务乙'), /临时任务甲.*临时任务乙/s)
  assert.deepEqual((await index()).map(t => t.id), [first.id])
  await page.getByRole('button', { name: '关闭临时分支' }).click()
  assert.equal(await box.inputValue(), '未发送的原稿')
  assert.doesNotMatch(await send('继续初次检查'), /临时任务/)
  assert.equal((await f.client.call('thread/turns/list', { threadId: first.id })).data.length, 2)
  console.log('PASS Codex 原生临时分支继承、连续追问、关闭与历史隔离')
} catch (error) {
  if (page) console.error(await page.locator('.warning').allTextContents())
  throw error
} finally {
  await app?.close()
  f.close()
}
