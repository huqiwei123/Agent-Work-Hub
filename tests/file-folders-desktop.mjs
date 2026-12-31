import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/file-folders-'))
const device = join(root, 'device')
const local = join(root, '工作资料')
const source = join(root, '会议纪要.md')
mkdirSync(device)
writeFileSync(source, '内部文档')
for (const group of ['产品组', '运营组']) {
  mkdirSync(join(local, group, '归档'), { recursive: true })
  writeFileSync(join(local, group, '计划.md'), group)
}
const app = await electron.launch({
  executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
  args: process.env.AWH_EXE ? ['--user-data-dir=' + device] : ['.'],
  env: { ...process.env, AWH_TEST_ROOT: device, AWH_TEST_VISIBLE: '0' },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await app.evaluate(({ dialog }, { source, local }) => {
    dialog.showOpenDialog = async (_, options) => ({
      canceled: false, filePaths: [options.properties.includes('openDirectory') ? local : source],
    })
  }, { source, local })
  const button = name => page.getByRole('button', { name, exact: true })
  const open = name => button('打开文件夹 ' + name).click()
  const go = name => page.locator('.sidebar .nav').getByText(name, { exact: true }).click()
  const dialog = page.locator('dialog:modal')
  async function create(name) {
    await button('新建文件夹').click()
    await dialog.getByLabel('文件夹名称').fill(name)
    await dialog.getByText('创建', { exact: true }).click()
    await button('打开文件夹 ' + name).waitFor()
  }
  await page.locator('.hero').waitFor()
  await go('文件中心')
  await create('项目')
  await open('项目')
  await create('定稿')
  await button('上传文件').click()
  const file = page.locator('.entry').filter({ hasText: '会议纪要.md' })
  await file.getByTitle('更多操作').click()
  await button('移动到').click()
  await dialog.getByLabel('目标文件夹').selectOption({ label: '项目/定稿' })
  await button('移动').click()
  await file.waitFor({ state: 'detached' })
  await open('定稿')
  await file.waitFor()
  await file.locator('.open-file').dragTo(button('项目'))
  await file.waitFor({ state: 'detached' })
  await button('项目').click()
  await file.locator('.open-file').dragTo(page.locator('.directory').filter({ hasText: '定稿' }))
  await file.waitFor({ state: 'detached' })
  await button('根目录').click()
  assert.equal(await file.count(), 0)
  await button('关联文件夹').click()
  await button('打开文件夹 工作资料').waitFor()
  const search = page.getByLabel('搜索文件名')
  await search.fill('会议纪要')
  await file.getByText('项目/定稿').waitFor()
  await search.clear()
  await open('工作资料')
  await button('列表视图').click()
  assert.equal(await button('上传文件').count(), 0)
  assert.equal(await page.locator('.entry').count(), 0)
  await open('产品组')
  await page.getByTitle('工作资料/产品组/计划.md').waitFor()
  await open('归档')
  await page.getByText('暂无可显示的文件').waitFor()
  await button('返回上一级').click()
  await page.getByTitle('工作资料/产品组/计划.md').waitFor()
  await button('工作资料').click()
  await open('运营组')
  await page.getByTitle('工作资料/运营组/计划.md').waitFor()
  await button('根目录').click()
  await search.fill('计划')
  await page.getByTitle('工作资料/产品组/计划.md').waitFor()
  assert.equal(await page.locator('.entry').count(), 2)
  await go('智能体')
  const ask = page.getByLabel('输入消息', { exact: true })
  await ask.fill('$定稿')
  await page.locator('.suggestions').getByText('文件中心 · 项目/定稿').click()
  await page.locator('.compose .refs').getByTitle('会议纪要.md').waitFor()
  await ask.fill('$计划')
  await page.locator('.suggestions').getByText('本机 · 工作资料/运营组').click()
  await page.locator('.compose .refs').getByTitle('计划.md').waitFor()
  assert.equal(readFileSync(join(local, '运营组', '计划.md'), 'utf8'), '运营组')
  console.log('PASS internal folders, linked hierarchy, navigation, search and chat references')
} finally {
  await app.close()
}
