import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { _electron as electron } from 'playwright-core'
import { dayKey, offset } from '../packages/shared/model.ts'
import { templates } from '../packages/shared/routine.ts'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/routine-'))
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: ['.'], env: { ...process.env, AWH_TEST_ROOT: root },
})
const errors = []
app.context().on('page', child => {
  child.on('pageerror', e => errors.push(String(e)))
  child.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
})
const page = await app.firstWindow()
const button = (p, name) => p.getByRole('button', { name, exact: true })
const go = name => page.locator('.sidebar').getByTitle(name, { exact: true }).click()
async function open() {
  const [view] = await Promise.all([app.context().waitForEvent('page'), go('习惯打卡')])
  view.setDefaultTimeout(5000)
  await view.locator('.routine').waitFor()
  return view
}
async function shot(view, name) {
  await view.waitForTimeout(350)
  await view.screenshot({ path: 'test-results/routine-' + name + '.png', scale: 'css' })
}
page.setDefaultTimeout(5000)
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await page.waitForSelector('.hero')
  let view = await open()
  await view.locator('.templates').waitFor()
  await shot(view, 'welcome')
  await button(view, '新建习惯').click()
  await view.getByLabel('习惯名称').fill('英语听力')
  await button(view, '计时').click()
  await button(view, '指定日').click()
  await button(view, '选择图标').click()
  await button(view, '图标 7').click()
  await view.getByRole('switch', { name: '应用内提醒' }).click()
  await view.getByLabel('提醒时间').click()
  await view.getByRole('spinbutton', { name: '时' }).press('Escape')
  await shot(view, 'custom')
  await button(view, '创建习惯').click()
  await button(view, '管理').click()
  await button(view, '英语听力更多').click()
  await button(view, '归档').click()
  await button(view, '已归档 1').click()
  await button(view, '英语听力更多').click()
  await button(view, '删除').click()
  await button(view, '确认删除').click()
  await button(view, '已归档 0').waitFor()
  await button(view, '今日').click()
  await view.locator('.templates').getByText('喝水').click()
  await shot(view, 'editor')
  await button(view, '创建习惯').click()
  await view.locator('.quick').click()
  await view.getByText('1 / 8 杯').waitFor()
  await button(view, '管理').click()
  await button(view, '喝水更多').click()
  await button(view, '暂停习惯').click()
  await button(view, '已暂停 1').click()
  await button(view, '喝水更多').click()
  await button(view, '恢复习惯').click()
  await button(view, '进行中 1').waitFor()
  await go('工作台')
  await button(page, '关闭习惯打卡').click()
  view = await open()
  await view.getByText('1 / 8 杯').waitFor()
  const today = dayKey()
  const rows = templates(offset(today, -21))
  for (const [i, h] of rows.entries()) {
    h.id = 'habit-' + i
    h.repeat = '每天'
    for (let n = 1; n <= 21; n++) {
      if ((i + n) % 5) h.logs[offset(today, -n)] = [{ time: '10:00', value: h.goal }]
    }
  }
  const yesterday = offset(today, -1)
  rows[1].logs[yesterday] = [{ time: '15:20', value: 20 }]
  ;[5, 20, 1, 3, 10, 0].forEach((value, i) => {
    if (value) rows[i].logs[today] = [{ time: ['14:20','15:40','07:00','07:45','08:10'][i], value }]
  })
  await page.evaluate(data => window.desktop.call('put', 'routine', data), rows)
  await view.getByText('5 / 8 杯').waitFor()
  await shot(view, 'today')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 660))
  await shot(view, 'narrow')
  assert.ok(await view.locator('.content').evaluate(el => el.scrollWidth <= el.clientWidth))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await view.getByText('20 / 30 分钟').click()
  if (new Date().getDay() === 1) await view.getByTitle('上一周').click()
  await button(view, '阅读 ' + yesterday + ' 未达标').click()
  await shot(view, 'records')
  await button(view, '确认补记').click()
  await button(view, '阅读 ' + yesterday + ' 已完成').waitFor()
  await button(view, '统计').click()
  await shot(view, 'stats')
  await button(view, '全年').click()
  await view.getByText('每月完成项数').waitFor()
  await button(view, '管理').click()
  await button(view, '阅读更多').click()
  await shot(view, 'manage')
  await view.keyboard.press('Escape')
  await button(view, '今日').click()
  await view.locator('.quick').filter({ hasText: '继续' }).click()
  await view.locator('.dial').waitFor()
  await page.evaluate(() => window.desktop.call('theme', 'dark', true))
  await shot(view, 'dark')
  await button(view, '暂停').click()
  await button(view.locator('.timer'), '继续').waitFor()
  await button(view, '结束并记录').click()
  await view.locator('.timer').waitFor({ state: 'hidden' })
  await page.evaluate(() => window.desktop.call('theme', 'light', false))
  await page.evaluate(() => window.desktop.call('widgets', []))
  await page.reload()
  await go('组件台')
  await button(page, '添加组件').click()
  const picker = page.getByRole('dialog')
  await button(picker, '习惯打卡').click()
  for (const name of ['习惯进度', '每周习惯', '今日打卡']) await picker.getByRole('checkbox', { name }).check()
  await button(picker, '添加').click()
  const quick = page.locator('[data-widget="routine:today"]')
  await button(quick, '喝水打卡').click()
  await quick.getByText('6 / 8 杯').waitFor()
  await shot(page, 'widgets')
  const [reopened] = await Promise.all([
    app.context().waitForEvent('page', { timeout: 5000 }),
    page.locator('[data-widget="routine:progress"] button').click(),
  ])
  await page.locator('.tab.live').getByText('习惯打卡').waitFor()
  reopened.setDefaultTimeout(5000)
  await reopened.getByText('6 / 8 杯').waitFor()
  await go('组件台')
  await button(page, '睡前日记打卡').click()
  await quick.getByText('今日 4 / 6').waitFor()
  await button(page, '喝水 ' + today).click()
  await reopened.locator('.detail').getByText('6 / 8 杯').waitFor()
  await go('组件台')
  await button(quick, '阅读打卡').click()
  await reopened.locator('.dial').waitFor()
  assert.deepEqual(errors, [])
  console.log('Habit app, history, timer and widgets passed')
} finally {
  if (errors.length) console.error(errors)
  await app.close()
}
