import { _electron as electron } from 'playwright-core'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { week } from '../packages/shared/model.ts'
const require = createRequire(import.meta.url)
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/work-'))
const exe = process.env.AWH_EXE || require('electron')
writeFileSync(join(root, 'workspace.txt'), root)
let app, page
async function toggleRight() {
  await click('header [aria-controls="right-sidebar"]')
  // Let ResizeObserver measure the newly visible track before checking its slider.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}
const sideTab = (name) => page.locator('#right-sidebar').getByRole('tab', { name })
async function checkNoRightSidebar() {
  assert.equal(await page.locator('header [aria-controls="right-sidebar"], #right-sidebar').count(), 0)
}
async function checkHostPage(name) {
  await page.locator('.sidebar > .nav.active').getByText(name, { exact: true }).waitFor()
  assert.deepEqual(await page.locator('header .tab .cut').allTextContents(), ['工作规划'])
  assert.equal(await page.locator('header .tab.live, header .tab [aria-current]').count(), 0)
  const work = page.locator('.work')
  await checkFlatMain(work)
  const content = page.locator('.work > :first-child')
  assert.deepEqual(await content.boundingBox(), await work.boundingBox())
  assert.equal(await content.evaluate(el => getComputedStyle(el).borderRadius), '0px')
  return checkWallpaper()
}
async function checkClock() {
  const clock = page.locator('time.date')
  const { dateTime, label } = await clock.evaluate((el) => ({ dateTime: el.dateTime, label: el.ariaLabel }))
  const [day, time] = dateTime.split('T')
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/)
  assert.match(time, /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/)
  const [year, month, date] = day.split('-')
  assert.equal(label, `${year}年${month}月${date}日 ${time}`)
  assert.match(await clock.getAttribute('title'), /星期/)
  assert.ok((await clock.boundingBox()).height <= 20)
  const groups = clock.locator('span')
  assert.equal(await groups.first().locator('svg path').count(), 11)
  assert.equal(await groups.last().locator('svg path').count(), 8)
  const last = await clock.locator('svg path').last().getAttribute('d')
  await page.waitForFunction((path) =>
    document.querySelector('time.date span:last-child svg:last-of-type path').getAttribute('d') !== path, last)
}
async function checkFlatMain(target) {
  const shadows = await target.evaluate((el) =>
    [null, '::before', '::after'].map((pseudo) => getComputedStyle(el, pseudo).boxShadow)
  )
  assert.deepEqual(shadows, ['none', 'none', 'none'])
}
async function checkWallpaper() {
  const shell = page.locator('.shell')
  const img = shell.locator('.wallpaper')
  await img.evaluate(el => el.decode())
  assert.deepEqual(await img.boundingBox(), await shell.boundingBox())
  assert.equal(await img.evaluate(el => getComputedStyle(el).objectFit), 'cover')
  assert.equal(await img.evaluate(el => getComputedStyle(el).pointerEvents), 'none')
  const layers = shell.locator(
    '.sidebar, main, header, .work, .work > :first-child, .market .switch, .market .shelf, .agent .history'
  )
  const opaque = await layers.evaluateAll((els) =>
    els.filter(el => !getComputedStyle(el).backgroundColor.startsWith('rgba('))
      .map(el => el.className || el.tagName)
  )
  assert.deepEqual(opaque, [])
  return img.getAttribute('src')
}
async function checkDateTimeWheels(modal, date) {
  const day = modal.getByLabel('日期')
  const start = modal.getByLabel('开始时间')
  const panel = modal.locator('.wheel-panel:popover-open')
  await day.fill('2028-01-31')
  await day.click()
  const month = panel.getByRole('spinbutton', { name: '月' })
  await month.hover()
  const february = await month.locator('span').filter({ hasText: '02月' }).elementHandle()
  await page.mouse.wheel(0, 100)
  await panel.locator('[aria-label="日"][aria-valuemax="29"]').waitFor()
  assert.ok(await february.evaluate(el => el.isConnected), 'The same row must slide into the selection band')
  assert.equal(await day.inputValue(), '2028-02-29')
  await panel.getByRole('spinbutton', { name: '年' }).press('ArrowUp')
  assert.equal(await day.inputValue(), '2029-02-28')
  await page.keyboard.press('Escape')
  assert.equal(await day.inputValue(), '2028-01-31')
  await day.fill(date)
  await start.click()
  const minute = panel.getByRole('spinbutton', { name: '分' })
  await minute.press('End')
  await minute.press('ArrowUp')
  await minute.press('Enter')
  assert.equal(await start.inputValue(), '13:00')
  await start.click()
  await panel.getByText('清空').click()
  assert.equal(await start.inputValue(), '')
  await start.fill('13:30')
}
async function checkTimelineEditing(timeline, date) {
  const modal = page.locator('.modal')
  const row = timeline.locator('.plan-row').filter({ hasText: '时间轴调整验证' })
  await timeline.evaluate(el => { el.scrollTop = 12 * 60 })
  await timeline.locator('.hour').nth(13).dblclick()
  await modal.getByLabel('分类').waitFor()
  assert.equal(await modal.getByLabel('日期').count(), 0)
  const [category, start, end] = await modal.locator('select, input[type="time"]').evaluateAll(
    fields => fields.map(el => el.getBoundingClientRect().toJSON())
  )
  assert.ok(category.bottom < start.top && start.bottom < end.top)
  assert.equal(await modal.getByLabel('开始时间').inputValue(), '13:30')
  assert.equal(await modal.getByLabel('结束时间').inputValue(), '14:00')
  await modal.getByPlaceholder('输入标题').fill('时间轴调整验证')
  await modal.getByRole('button', { name: '保存' }).click()
  await row.waitFor()
  assert.equal(await timeline.evaluate(el => el.scrollTop), 12 * 60)
  async function drag(part, delta, time, cancel = false) {
    const { x, y, width, height } = await row.boundingBox()
    const start = y + (part === 'top' ? 2 : part === 'bottom' ? height - 2 : height / 2)
    await page.mouse.move(x + width / 2, start)
    await page.mouse.down()
    await page.mouse.move(x + width / 2, start + delta, { steps: 4 })
    await timeline.locator('.edge-time', { hasText: time }).waitFor()
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await timeline.locator('.edge-time').waitFor({ state: 'detached' })
    assert.equal(await modal.count(), 0)
    if (!cancel) await row.locator('time', { hasText: time }).waitFor()
  }
  await drag('top', -30, '13:00')
  await drag('bottom', 45, '14:45')
  await drag('top', 15, '13:15', true)
  assert.deepEqual(await row.locator('time').allTextContents(), ['13:00', '14:45'])
  await drag('middle', 30, '13:30')
  await drag('middle', -45, '12:45', true)
  assert.deepEqual(await row.locator('time').allTextContents(), ['13:30', '15:15'])
  await row.locator('.event').click()
  assert.equal(await modal.getByLabel('日期').inputValue(), date)
  assert.equal(await modal.getByLabel('开始时间').inputValue(), '13:30')
  assert.equal(await modal.getByLabel('结束时间').inputValue(), '15:15')
  await checkDateTimeWheels(modal, date)
  await modal.getByText('删除', { exact: true }).click()
  await modal.getByText('确认删除').click()
  await row.waitFor({ state: 'detached' })
}
async function openPlanCategories() {
  await click('.workspace')
  await click('#user-menu button:has-text("设置")')
  const prefs = page.locator('.prefs')
  await prefs.locator('nav').getByText('应用配置').click()
  await prefs.locator('.app-entry').filter({ hasText: '工作规划' }).click()
  await prefs.getByLabel('分类名称').waitFor()
  return prefs
}
async function verifyHomePlan() {
  const plan = page.locator('.home-plan')
  const today = (await page.locator('.hero time').getAttribute('datetime')).slice(0, 10)
  const otherDay = week(today).find((day) => day !== today)
  const agenda = plan.locator('.agenda')
  const strip = agenda.getByRole('group', { name: '选择日期' })
  const chosen = strip.locator('[aria-pressed=true]')
  await agenda.getByRole('heading', { name: '本周日程' }).waitFor()
  assert.equal(await plan.locator('.period, .todos .days').count(), 0)
  assert.equal(await plan.getByRole('button', { name: /^(上周|下周|今天|新建任务)$/ }).count(), 0)
  assert.equal(await plan.getByText('工作规划').count(), 0)
  assert.equal(await plan.locator('.card-icon, img').count(), 0)
  assert.deepEqual(await strip.locator('button').evaluateAll((els) => els.map((el) => el.ariaLabel)), week(today))
  assert.equal(await chosen.getAttribute('aria-label'), today)
  await checkLiquidDates(page, strip)
  await checkTodayFlow(page, strip)
  const timeline = agenda.getByRole('region', { name: '日程时间轴' })
  const now = timeline.locator('.now')
  assert.ok(await now.evaluate((line) => {
    const [h, m] = line.querySelector('time').dateTime.split(':').map(Number)
    const scale = line.closest('.scale')
    const view = scale.parentElement.getBoundingClientRect()
    const y = line.getBoundingClientRect().top + line.offsetHeight / 2
    return y >= view.top && y <= view.bottom &&
      Math.abs(y - scale.getBoundingClientRect().top - (h + m / 60) * scale.querySelector('.hour').offsetHeight) < 1
  }))
  const colors = await timeline.locator('.plan-row:not(.finished)').evaluateAll(rows =>
    rows.map(row => getComputedStyle(row).backgroundColor))
  assert.ok(new Set(colors).size > 1)
  const modal = page.locator('.modal')
  const save = modal.getByRole('button', { name: '保存' })
  await plan.getByText('添加待办').click()
  assert.deepEqual(await modal.locator('select option').allTextContents(), ['未分类'])
  await page.keyboard.press('Escape')
  const prefs = await openPlanCategories()
  await prefs.getByLabel('分类名称').fill('  迭代  ')
  await prefs.getByRole('button', { name: '新增分类' }).click()
  const removeCategory = prefs.getByRole('button', { name: '删除分类“迭代”' })
  await removeCategory.waitFor()
  await page.keyboard.press('Escape')
  const timelineBounds = await timeline.boundingBox()
  await strip.getByLabel(otherDay).click()
  assert.equal(await chosen.getAttribute('aria-label'), otherDay)
  assert.equal(await now.count(), 0)
  assert.equal(await timeline.locator('.plan-row').count(), 0)
  assert.equal(await agenda.getByRole('button', { name: '添加日程' }).count(), 0)
  assert.deepEqual(await timeline.boundingBox(), timelineBounds)
  await checkTimelineEditing(timeline, otherDay)
  const title = '首页待办排程验证'
  const todo = plan.locator('.todos')
  const todoHeader = todo.locator('.heading')
  await todoHeader.getByRole('button', { name: '添加待办' }).click()
  await checkDialogGlass(page.locator('dialog:modal'))
  assert.equal(await modal.locator('input, select').count(), 2)
  await modal.getByLabel('事项名称').fill(title)
  const [categoryId] = await modal.getByLabel('分类').selectOption({ label: '迭代' })
  await save.click()
  const important = todo.getByRole('region', { name: '重要' })
  const urgent = todo.getByRole('region', { name: '紧急' })
  const normal = todo.getByRole('region', { name: '一般' })
  await normal.getByText(title).dragTo(important)
  await important.getByText(title).dragTo(urgent)
  await urgent.getByText(title).dragTo(normal)
  await normal.getByTitle('标为重要').click()
  assert.equal(await chosen.getAttribute('aria-label'), otherDay)
  await todo.getByTitle('取消重要标记').waitFor()
  const event = agenda.locator('.plan-row').filter({ hasText: title })
  await todo.getByText(title).dragTo(agenda.getByRole('heading'))
  assert.equal(await event.count(), 0)
  await timeline.evaluate(el => { el.scrollTop = 14 * 60 })
  await todo.getByText(title).dragTo(timeline.locator('.hour').nth(15))
  await todo.getByText(title).waitFor({ state: 'detached' })
  await event.waitFor()
  assert.deepEqual(await event.locator('.hours time').allTextContents(), ['15:30', '16:00'])
  await event.locator('.event').dragTo(todo.getByRole('heading', { name: '待办清单' }))
  await event.waitFor({ state: 'detached' })
  await important.getByText(title).dragTo(timeline.locator('.hour').nth(15))
  await event.locator('.event').dragTo(urgent)
  await urgent.getByText(title).dragTo(important)
  await important.getByText(title).waitFor()
  assert.equal(await modal.count(), 0)
  await strip.getByLabel(today).click()
  await todo.getByTitle('取消重要标记').waitFor()
  await todo.getByRole('checkbox', { name: title }).click()
  await todo.getByRole('checkbox', { name: title, checked: true }).waitFor()
  assert.equal(await todoHeader.getByText(/已完成/).count(), 0)
  await todo.getByRole('checkbox', { name: title }).click()
  await todo.getByTitle('取消重要标记').waitFor()
  await todo.getByText(title).click()
  assert.equal(await modal.getByLabel('日期').inputValue(), otherDay)
  assert.equal(await modal.getByLabel('分类').inputValue(), categoryId)
  assert.equal(await modal.getByLabel('开始时间').inputValue(), '')
  assert.equal(await modal.getByLabel('结束时间').inputValue(), '')
  await modal.getByLabel('开始时间').fill('15:30')
  await modal.getByLabel('结束时间').fill('16:15')
  await save.click()
  await event.waitFor()
  assert.equal(await chosen.getAttribute('aria-label'), otherDay)
  assert.equal(await event.locator('.countdown').count(), 0)
  const overdue = event.getByText('已逾期')
  assert.equal(await overdue.isVisible(), otherDay < today)
  assert.deepEqual(await event.locator('.hours time').allTextContents(), ['15:30', '16:15'])
  assert.ok(await event.evaluate((el) => {
    const hour = el.parentElement.querySelector('.hour').offsetHeight
    return el.offsetTop === hour * 15.5 && Math.abs(el.offsetHeight - hour * 0.75) <= 3
  }))
  await event.getByRole('checkbox').click()
  await event.getByRole('checkbox', { checked: true }).waitFor()
  assert.equal(await overdue.count(), 0)
  await event.getByRole('checkbox').click()
  await event.getByRole('checkbox', { checked: false }).waitFor()
  assert.equal(await overdue.isVisible(), otherDay < today)
  await strip.getByLabel(otherDay).dragTo(strip.getByLabel(today))
  await event.waitFor({ state: 'detached' })
  assert.equal(await chosen.getAttribute('aria-label'), today)
  await strip.getByLabel(otherDay).press('Enter')
  await event.getByText(title).click()
  await modal.getByLabel('日期').fill(today)
  await save.click()
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await chosen.getAttribute('aria-label'), today)
  await go('组件台')
  await page.locator('.entry').filter({ hasText: title }).getByText('15:30–16:15').waitFor()
  await go('工作台')
  await openPlanCategories()
  await removeCategory.click()
  await prefs.getByRole('dialog', { name: '删除分类' }).getByRole('button', { name: '删除分类' }).click()
  await removeCategory.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await event.getByText(title).click()
  assert.equal(await modal.getByLabel('分类').inputValue(), '')
  await modal.getByText('删除', { exact: true }).click()
  await modal.getByText('确认删除').click()
  await event.waitFor({ state: 'detached' })
}
async function verifyHomeAssistant() {
  await checkNoRightSidebar()
  await page.locator('.hero .ask input').fill('搜索侧栏测试')
  await page.locator('.hero .ask input').press('Enter')
  const dialog = page.locator('.agent')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await checkHostPage('智能体')
  await dialog.getByText('没有找到相关任务。').waitFor()
  await dialog.locator('.compose textarea').fill('今天5点开一个小时的会议')
  await dialog.locator('.compose .send').click()
  const proposal = dialog.getByRole('form', { name: '工作规划草稿' })
  await proposal.getByText('17:00–18:00', { exact: false }).waitFor()
  await proposal.getByText('取消').click()
  await dialog.getByText('已取消，工作规划未更改。').waitFor()
  await checkNoRightSidebar()
  await shot('home-assistant')
  await dialog.getByTitle('新对话').click()
  await dialog.getByText('今天想做点什么？').waitFor()
  await go('工作台')
  await checkNoRightSidebar()
}
async function verifyModelPreferences() {
  const requests = []
  let tool
  const server = createServer(async (req, res) => {
    if (req.url === '/missing') {
      res.writeHead(404).end()
      return
    }
    let text = ''
    for await (const part of req) text += part
    requests.push(JSON.parse(text))
    res.setHeader('Content-Type', 'application/json')
    const message = tool ? {
      content: '已添加，不应展示这条回复',
      tool_calls: [{ id: 'test', type: 'function', function: tool }],
    } : { content: '测试回复' + requests.length }
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const pref = page.locator('.prefs')
    const url = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions'
    async function saveAndExit() {
      await click('.prefs form .primary')
      await pref.locator('fieldset:enabled .primary:disabled').waitFor()
      await page.keyboard.press('Escape')
      await pref.waitFor({ state: 'hidden' })
    }
    async function send(n) {
      await page.locator('.compose textarea').fill('你好')
      await click('.compose .send')
      await page.getByText('测试回复' + n, { exact: true }).waitFor()
      return requests[n - 1].messages
    }
    await click('.tabs .tab:has-text("工作规划") button')
    await toggleRight()
    await sideTab('AI 助手').click()
    await click('[title=模型设置]')
    const address = pref.getByLabel(/服务地址 Base URL|完整请求地址/)
    await address.fill('https://api.deepseek.com')
    await pref.getByLabel('模型名称').fill('deepseek-flash')
    await click('.prefs form .primary')
    await pref.locator('fieldset:enabled .primary:disabled').waitFor()
    await pref.getByText('请求地址　https://api.deepseek.com/chat/completions').waitFor()
    await pref.getByLabel('地址类型').selectOption({ label: '完整地址' })
    await address.fill(new URL('/missing', url).href)
    await pref.getByLabel('模型名称').fill('local-test')
    await pref.getByRole('button', { name: '测试连接' }).click()
    await pref.getByText('未找到模型接口（404），请检查请求地址和模型名称。', { exact: true }).waitFor()
    await address.fill(url)
    await saveAndExit()
    const first = await send(1)
    const context = first[0].content.split('\n').at(-1)
    assert.match(context, /^当前页面为工作规划，本地日期为\d{4}-\d\d-\d\d/)
    assert.deepEqual(first, [
      { role: 'system', content: '回复风格：先给结论\n分步骤说明\n' + context },
      { role: 'user', content: '你好' },
    ])
    await click('.workspace')
    await click('#user-menu button:has-text("个人资料")')
    await pref.locator('nav').getByText('智能体偏好').click()
    await pref.getByRole('switch', { name: /职业/ }).check()
    await saveAndExit()
    const shared = await send(2)
    assert.deepEqual(shared.slice(1), [first[1], { role: 'assistant', content: '测试回复1' }, first[1]])
    assert.equal(shared[0].content, '回复风格：先给结论\n分步骤说明\n职业：产品设计师\n' + context)
    await click('[title=模型设置]')
    await pref.getByLabel(/服务地址 Base URL|完整请求地址/).fill(url + '-changed')
    await saveAndExit()
    assert.deepEqual(await send(3), first)
    const date = context.match(/\d{4}-\d\d-\d\d/)[0]
    let planner
    for (const view of app.context().pages()) {
      if (view.url().startsWith('awh:') && await view.locator('.planner').count()) planner = view
    }
    assert.ok(planner)
    const meeting = planner.locator('.block').filter({ hasText: '工具验证会议' })
    const proposal = page.getByRole('form', { name: '工作规划草稿' })
    async function invoke(name, args, input) {
      tool = { name, arguments: JSON.stringify(args) }
      await page.locator('.compose textarea').fill(input)
      await click('.compose .send')
    }
    await invoke('plan_create_task', { title: '会议', date, time: '17:00', end: '18:00' },
      '今天5点开一个小时的会议')
    await proposal.getByText('17:00–18:00', { exact: false }).waitFor()
    assert.deepEqual(requests.at(-1).tools.map(t => t.function.name).sort(),
      ['plan_create_task', 'plan_find_tasks', 'plan_schedule_today', 'plan_update_task'])
    assert.ok(!JSON.stringify(requests).includes('本地保存验证'))
    assert.equal(await page.getByText('已添加，不应展示这条回复').count(), 0)
    assert.equal(await planner.getByText('会议', { exact: true }).count(), 0)
    await proposal.screenshot({ path: 'test-results/task-proposal.png', scale: 'css' })
    await proposal.getByText('修改', { exact: true }).click()
    await proposal.getByLabel('任务名称').fill('工具验证会议')
    await proposal.getByLabel('结束时间').click()
    await proposal.getByRole('spinbutton', { name: '时' }).press('Escape')
    await proposal.getByLabel('结束时间').fill('16:00')
    assert.ok(await proposal.getByText('确认添加').isDisabled())
    await proposal.getByLabel('结束时间').fill('18:00')
    await proposal.screenshot({ path: 'test-results/task-edit.png', scale: 'css' })
    await proposal.getByText('确认添加').click()
    await page.locator('.answer').filter({ hasText: '已添加到工作规划' }).waitFor()
    await meeting.getByText('17:00–18:00').waitFor()
    await meeting.locator('.event').click()
    await page.locator('.modal').getByLabel('结束时间').waitFor()
    assert.equal(await page.locator('.modal').getByLabel('开始时间').inputValue(), '17:00')
    assert.equal(await page.locator('.modal').getByLabel('结束时间').inputValue(), '18:00')
    await page.keyboard.press('Escape')
    await page.locator('.modal').waitFor({ state: 'hidden' })
    await invoke('plan_update_task', { originalTitle: '工具验证会议', time: '18:30' },
      '把工具验证会议改到下午六点半')
    await proposal.getByText('确认修改').click()
    await meeting.getByText('18:30–19:30').waitFor()
    await invoke('plan_find_tasks', { date, keyword: '工具验证会议' }, '今天的工具验证会议几点？')
    await page.locator('.answer').filter({ hasText: '工作规划 · 1 项' }).filter({ hasText: '18:30–19:30' }).waitFor()
    assert.equal(await meeting.count(), 1)
    await invoke('plan_delete_task', {}, '测试未知工具')
    await page.getByText('助手请求的工具不可用。').waitFor()
    assert.equal(await meeting.count(), 1)
    await invoke('plan_schedule_today', {}, '重新安排剩下的工作')
    const latest = page.locator('.message').last()
    await latest.locator('.answer').filter({ hasText: /避开已有的固定日程|没有需要安排的任务/ }).waitFor()
    assert.equal(await latest.locator('.evt').filter({ hasText: '工具验证会议' }).count(), 0)
    if (await latest.locator('.chatcard').count()) await latest.getByText('取消').click()
    await toggleRight()
  } finally {
    server.close()
  }
}
async function run() {
  app = await electron.launch({
    executablePath: exe,
    args: process.env.AWH_EXE ? ['--user-data-dir=' + root] : ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root },
    timeout: 16000,
  })
  app.context().on('page', (child) => {
    child.on('pageerror', (err) => console.error('app failed:', String(err)))
    child.on('console', (m) => {
      if (m.type() === 'error') console.error('app console:', m.text().slice(0, 250))
    })
  })
  app.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('该应用没有所需的存储权限'))
      console.error('main:', m.text())
  })
  page = await app.firstWindow({ timeout: 6500 })
  page.setDefaultTimeout(4800)
  page.on('pageerror', (e) => console.log('error', String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await page.waitForSelector('.hero')
}
const shot = async (name) => {
  await page.waitForTimeout(240)
  await page.screenshot({ path: 'test-results/' + name + '.png', scale: 'css' })
}
const click = async (selector) => page.locator(selector).first().click()
const go = (name) => click('.sidebar button:has-text("' + name + '")')
async function applyTheme(theme) {
  await click('.workspace')
  await click('#user-menu button:has-text("设置")')
  await page.locator('.prefs nav').getByText('外观').click()
  await page.locator('.prefs').getByText(theme, { exact: true }).click()
  await click('.prefs form .primary')
  await page.getByText('外观已保存').waitFor()
  await page.keyboard.press('Escape')
}
async function checkPlanCalendar(view, theme) {
  const trigger = view.getByRole('button', { name: '选择日期' })
  const panel = view.getByRole('dialog', { name: '选择日期' })
  const selected = panel.locator('[aria-pressed=true]')
  await trigger.click()
  await checkGlass(selected)
  const original = await selected.getAttribute('aria-label')
  const heading = await trigger.innerText()
  assert.equal((await panel.boundingBox()).x, (await trigger.boundingBox()).x)
  assert.equal(await panel.evaluate((el) => getComputedStyle(el).backgroundColor),
    theme === 'dark' ? 'rgb(35, 43, 57)' : 'rgb(255, 255, 255)')
  await view.screenshot({ path: 'test-results/calendar-' + theme + '.png', scale: 'css' })
  const month = panel.getByTitle('选择年月')
  const initialMonth = await month.innerText()
  await panel.getByTitle('下月').click()
  assert.notEqual(await month.innerText(), initialMonth)
  assert.equal(await trigger.innerText(), heading)
  await view.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await trigger.press('Enter')
  assert.equal(await panel.locator('button:focus').getAttribute('aria-label'), original)
  await view.keyboard.press('ArrowRight')
  const next = await panel.locator('button:focus').getAttribute('aria-label')
  assert.notEqual(next, original)
  await view.keyboard.press('Enter')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await view.locator('.week [aria-pressed=true] b').innerText(), String(+next.slice(8)))
  await trigger.click()
  await month.click()
  await panel.getByTitle('下一年').click()
  await panel.getByRole('button', { name: '2 月', exact: true }).click()
  const february = `${+next.slice(0, 4) + 1}-02-01`
  assert.equal(await panel.locator('button:focus').getAttribute('aria-label'), february)
  await panel.getByText('今天').click()
  const errors = (await view.consoleMessages()).filter((m) => m.type() === 'error')
  assert.deepEqual(errors.map((m) => m.text()), [])
}
async function checkPlanScheduling(view) {
  const mode = name => view.getByRole('group', { name: '日程视图' }).getByRole('button', { name, exact: true })
  const columns = view.locator('.column')
  const sidebar = page.locator('#right-sidebar')
  assert.equal(await sidebar.isVisible(), false)
  assert.equal(await view.locator('aside').count(), 0)
  const fullWidth = await view.evaluate(() => innerWidth)
  assert.equal(await columns.count(), 7)
  await mode('日').click()
  assert.equal(await columns.count(), 1)
  await mode('月').click()
  await view.locator('.cell [aria-current=date]').click()
  assert.equal(await columns.count(), 1)
  await mode('周').click()
  await view.getByTitle('下周').click()
  await toggleRight()
  await sideTab('待安排').click()
  await view.waitForFunction(width => innerWidth < width, fullWidth)
  const backlog = sidebar.getByRole('tabpanel', { name: '待安排' })
  assert.equal(await backlog.getByText('已完成', { exact: true }).count(), 0)
  await backlog.getByTitle('添加待办').click()
  const modal = page.locator('.modal')
  const title = '跨天排程验证'
  await modal.getByLabel('事项名称').fill(title)
  await modal.getByRole('button', { name: '保存' }).click()
  const todo = backlog.getByRole('button', { name: title, exact: true })
  await todo.waitFor()
  const first = columns.first()
  const second = columns.nth(1)
  const event = view.locator('.block:not(.preview)', { hasText: title })
  await view.locator('.time-grid').evaluate(el => { el.scrollLeft = 0; el.scrollTop = 540 })
  async function drag(from, to, minute) {
    const a = await from.boundingBox()
    const b = await to.boundingBox()
    await view.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await view.mouse.down()
    await view.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2, { steps: 3 })
    await view.mouse.move(b.x + 28, b.y + minute, { steps: 10 })
    await view.mouse.move(b.x + 28, b.y + minute)
    await view.mouse.up()
  }
  // Playwright's mouse is scoped to one WebContents. Send each end to its own renderer.
  async function transfer(from, to, minute, preview, source) {
    await from.evaluate(el => {
      el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }))
    })
    const box = await to.boundingBox()
    const point = { clientX: box.x + 28, clientY: box.y + minute }
    await to.dispatchEvent('dragover', point)
    await preview.waitFor()
    await to.dispatchEvent('drop', point)
    await source.dispatchEvent('dragend')
  }
  await transfer(todo, first, 600, first.locator('.preview'), backlog.locator('.plan-backlog'))
  await first.getByText(title).waitFor()
  await todo.waitFor({ state: 'detached' })
  assert.equal(await event.locator('.event span').textContent(), '10:00–10:30')
  const edge = await event.locator('.bottom').boundingBox()
  await view.mouse.move(edge.x + 10, edge.y + 2)
  await view.mouse.down()
  await view.mouse.move(edge.x + 10, edge.y + 32, { steps: 3 })
  await view.mouse.up()
  await event.getByText('10:00–11:00').waitFor()
  await drag(event.locator('.event'), second, 690)
  await second.getByText(title).waitFor()
  await event.getByText('11:00–12:00').waitFor()
  const urgent = backlog.locator('[data-priority="urgent"]')
  await transfer(event.locator('.event'), urgent, 10, backlog.locator('.receiving'), view.locator('.schedule'))
  await backlog.locator('[data-priority="urgent"]').getByText(title).waitFor()
  const smart = backlog.getByRole('button', { name: '智能排程' })
  const draft = view.getByRole('dialog', { name: '智能排程' })
  await smart.click()
  await draft.getByText(title).waitFor()
  await draft.getByText('取消').click()
  await todo.waitFor()
  await smart.click()
  await draft.getByText('确认排程').click()
  await event.locator('.event').click()
  const backdrop = page.locator('.app-view > img')
  await backdrop.waitFor()
  await backdrop.evaluate(img => img.decode())
  assert.deepEqual(await backdrop.boundingBox(), await page.locator('.app-view').boundingBox())
  const scrollTop = await view.locator('.time-grid').evaluate(el => el.scrollTop)
  await modal.getByText('删除', { exact: true }).click()
  await modal.getByText('确认删除').click()
  await backdrop.waitFor({ state: 'detached' })
  assert.equal(await view.locator('.time-grid').evaluate(el => el.scrollTop), scrollTop)
  await event.waitFor({ state: 'detached' })
  await view.getByText('今天', { exact: true }).click()
  await toggleRight()
  await view.waitForFunction(width => innerWidth === width, fullWidth)
}
async function checkLiquidDates(view, strip) {
  const selected = strip.locator('button[aria-pressed=true]')
  await view.emulateMedia({ reducedMotion: 'no-preference' })
  try {
    const result = await strip.evaluate(async (track) => {
      const buttons = track.querySelectorAll('button')
      const original = track.querySelector('[aria-pressed=true]')
      const target = original === buttons[0] ? buttons[6] : buttons[0]
      const path = track.querySelector('.water path')
      target.click()
      await Promise.resolve()
      for (const animation of track.getAnimations({ subtree: true })) {
        animation.pause()
        animation.currentTime = animation.effect.getTiming().duration * 0.38
      }
      const width = path.getBBox().width
      original.click()
      await Promise.resolve()
      return { width, cell: target.offsetWidth, reversed: path.getBBox().width }
    })
    assert.ok(result.width > result.cell * 1.4, 'The liquid bridge should stretch beyond one day')
    assert.ok(Math.abs(result.width - result.reversed) < 1, 'Reversing should preserve the outline')
    await checkGlass(selected)
    await view.emulateMedia({ reducedMotion: 'reduce' })
    const count = await strip.evaluate(async (track) => {
      const original = track.querySelector('[aria-pressed=true]')
      track.querySelector('[aria-pressed=false]').click()
      await Promise.resolve()
      const animations = track.querySelector('.water path').getAnimations().length
      original.click()
      return animations
    })
    assert.equal(count, 0)
    await checkGlass(selected)
  } finally {
    await view.emulateMedia({ reducedMotion: null })
  }
}
async function checkTodayFlow(view, strip) {
  await view.emulateMedia({ reducedMotion: 'no-preference' })
  try {
    const today = strip.locator('[aria-current=date]')
    assert.equal(await today.count(), 1)
    assert.equal(await today.getAttribute('aria-pressed'), 'true')
    const neighbor = strip.locator('button:has(+ [aria-current=date]), [aria-current=date] + button').first()
    for (const target of [neighbor, today]) {
      const sample = await target.evaluate(async (button) => {
        const track = button.closest('.glass-track')
        const marker = track.querySelector('[aria-current=date]')
        const opacity = () => Number(getComputedStyle(marker, '::before').opacity)
        const before = opacity()
        button.click()
        await Promise.resolve()
        const animations = track.getAnimations({ subtree: true })
        const seek = (fraction) => {
          for (const a of animations) {
            a.pause()
            a.currentTime = a.effect.getTiming().duration * fraction
          }
          return opacity()
        }
        const start = seek(0)
        const middle = seek(0.38)
        const width = track.querySelector('.water path').getBBox().width
        const end = seek(0.95)
        animations.forEach((a) => a.finish())
        return { before, start, middle, end, width, cell: button.offsetWidth }
      })
      assert.equal(sample.start, sample.before, 'Today should not flash when switching dates')
      assert.ok(sample.middle < 0.01, 'The today marker must not obscure the liquid bridge')
      assert.ok(sample.width > sample.cell * 1.4)
      assert.equal(sample.end, target === today ? 0 : 1)
      await checkGlass(target)
      if (target !== today) await today.hover()
      const marker = await today.evaluate((el) => {
        const style = getComputedStyle(el, '::before')
        return {
          opacity: style.opacity, tint: style.backgroundColor,
          text: getComputedStyle(el).color, number: getComputedStyle(el.querySelector('b')).color,
        }
      })
      assert.equal(marker.opacity, target === today ? '0' : '1')
      assert.equal(marker.tint, 'rgba(255, 155, 64, 0.24)')
      if (target !== today) {
        assert.ok(['rgb(140, 65, 14)', 'rgb(255, 213, 168)'].includes(marker.text))
        assert.equal(marker.number, marker.text)
      }
    }
  } finally {
    await view.emulateMedia({ reducedMotion: null })
  }
}
async function checkWidgetScroll() {
  const grid = page.getByRole('region', { name: '我的组件' })
  const bounds = await grid.boundingBox()
  const positions = () => page.locator('.board .toolbar, .widget-grid .tile:first-child')
    .evaluateAll((items) => items.map((el) => el.getBoundingClientRect().top))
  const [toolbar, card] = await positions()
  await page.mouse.move(bounds.x + 10, bounds.y + bounds.height / 2)
  await page.mouse.wheel(0, 500)
  await page.waitForFunction(() => document.querySelector('.widget-grid').scrollTop > 0)
  const [newToolbar, newCard] = await positions()
  assert.equal(newToolbar, toolbar)
  assert.ok(newCard < card)
  await checkWallpaper()
  await grid.evaluate((el) => el.scrollTo(0, 0))
}
async function verifyWidgets() {
  const board = page.locator('.board')
  const edit = board.getByRole('button', { name:'编辑', exact:true })
  const month = board.locator('.plan-month')
  const agenda = board.locator('.plan-agenda')
  const removeMonth = board.getByRole('button', { name: '移除月历概览' })
  const removeAgenda = board.getByRole('button', { name: '移除每周日程' })
  const monthFirst = async () => (await month.boundingBox()).x < (await agenda.boundingBox()).x
  assert.equal(await monthFirst(), false)
  assert.equal(await board.locator('.widget-photo').count(), 2)
  await checkCardTilt(board.locator('.frost.large'))
  await checkLiquidDates(page, agenda.locator('.strip'))
  await checkTodayFlow(page, agenda.locator('.strip'))
  for (const dates of [agenda.locator('.strip'), month.locator('.dates')]) {
    const today = dates.locator('[aria-current=date]')
    await dates.locator('button:not([aria-current=date])').last().click()
    await checkGlass(dates.locator('[aria-pressed=true]'))
    assert.ok(await today.evaluate((el) => getComputedStyle(el, '::before').backdropFilter.includes('blur')))
    await today.click()
    await checkGlass(today)
    assert.ok(await today.evaluate((el) => {
      const marker = getComputedStyle(el, '::before')
      return marker.content === 'none' || marker.opacity === '0'
    }))
  }
  await month.getByTitle('下月').click()
  await checkGlass(month.locator('[aria-pressed=true]'))
  assert.equal(await month.locator('[aria-pressed=true]').getAttribute('aria-label'),
    await agenda.locator('[aria-pressed=true]').getAttribute('aria-label'))
  await agenda.getByText('今天', {exact:true}).click()
  const checked = agenda.getByRole('checkbox').first()
  const title = await checked.getAttribute('aria-label')
  await checked.click()
  const changed = agenda.getByRole('checkbox',{name:title})
  await board.locator('.finished').getByText(title).waitFor()
  await changed.click()
  await board.locator('.entry:not(.finished)').getByText(title).waitFor()
  assert.equal(await board.getByRole('button', { name: /^移除/ }).count(), 0)
  await edit.click()
  const agendaHandle = board.getByRole('button', {name:'移动每周日程'})
  await agendaHandle.hover()
  assert.equal(await board.locator('.large .card-sheen').evaluate((el) => getComputedStyle(el).opacity), '0')
  await agendaHandle.press('ArrowRight')
  assert.equal(await monthFirst(), true)
  await removeMonth.click()
  assert.equal(await month.count(), 0)
  assert.ok(await agenda.isVisible())
  await board.getByText('取消').click()
  assert.equal(await monthFirst(), false)
  await edit.click()
  await shot('widget-edit')
  await agendaHandle.dragTo(board.getByRole('button',{name:'移动月历概览'}))
  assert.equal(await monthFirst(), true)
  await board.getByRole('button', { name:'保存', exact:true }).click()
  await edit.waitFor()
  await page.reload()
  await go('组件台')
  await edit.waitFor()
  assert.equal(await monthFirst(), true)
  await edit.click()
  await removeAgenda.press('Enter')
  assert.equal(await agenda.count(), 0)
  await page.keyboard.press('Escape')
  assert.ok(await agenda.isVisible())
  await edit.click()
  await removeAgenda.click()
  await removeMonth.click()
  assert.equal(await board.locator('.tile').count(), 0)
  assert.equal(await board.getByText('添加组件').count(), 0)
  await board.getByText('保存').click()
  await board.getByText('添加组件').waitFor()
  await page.reload()
  await go('组件台')
  await board.getByText('添加组件').click()
  const picker = page.getByRole('dialog', { name: '添加组件' })
  const add = picker.getByRole('button', { name: '添加', exact: true })
  const choose = name => picker.getByRole('checkbox', { name, exact: true })
  assert.ok(await add.isDisabled())
  const fullSize = await picker.boundingBox()
  await choose('月历概览').check()
  await choose('每周日程').press('Space')
  await picker.getByText('已选 2 项').waitFor()
  await checkDialogGlass(picker)
  await shot('widget-picker')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 660))
  await page.waitForFunction(() => window.innerWidth <= 980)
  const list = picker.getByRole('group', { name: '可添加的组件' })
  const titlebar = picker.getByRole('heading', { name: '添加组件' })
  const fixedControls = async () => [await titlebar.boundingBox(), await add.boundingBox()]
  const before = await fixedControls()
  assert.ok(await list.evaluate(el => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop > 0 && el.scrollWidth <= el.clientWidth
  }))
  assert.deepEqual(await fixedControls(), before)
  await shot('widgets-small')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await picker.getByRole('button', { name: '取消' }).click()
  assert.equal(await board.locator('.tile').count(), 0)
  await board.getByText('添加组件').click()
  assert.ok(await add.isDisabled())
  await choose('月历概览').check()
  await choose('月历概览').uncheck()
  assert.ok(await add.isDisabled())
  await choose('月历概览').check()
  await choose('每周日程').check()
  await add.click()
  await edit.waitFor()
  await agenda.waitFor()
  await page.reload()
  await go('组件台')
  await agenda.waitFor()
  assert.equal(await monthFirst(), true)
  await board.getByText('添加组件').click()
  assert.equal(await picker.getByRole('checkbox').count(), 1)
  assert.deepEqual(await picker.boundingBox(), fullSize)
  await choose('今日待办').check()
  await page.keyboard.press('Escape')
  assert.equal(await board.locator('.tile').count(), 2)
}
async function verifyFavorites() {
  const favorites = page.getByRole('group', { name: '常用', exact: true })
  const toggle = favorites.getByRole('button', { name: '常用', exact: true })
  const appsToggle = page.getByRole('button', { name: '我的应用', exact: true })
  const addApp = page.getByTitle('添加应用', { exact: true })
  const checkHeader = async () => {
    const arrow = await appsToggle.locator('svg').boundingBox()
    const plus = await addApp.locator('svg').boundingBox()
    assert.ok(plus.x + plus.width <= arrow.x)
    assert.equal(arrow.x, (await toggle.locator('svg').boundingBox()).x)
  }
  await checkHeader()
  const original = page.locator('.appList').getByTitle('工作规划')
  const shortcut = favorites.getByTitle('工作规划')
  assert.ok((await favorites.boundingBox()).y < (await original.boundingBox()).y)
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(await appsToggle.getAttribute('aria-expanded'), 'true')
  await toggle.click()
  assert.ok(await favorites.getByText('拖动应用到这里').isHidden())
  await original.locator('img').dragTo(favorites)
  await shortcut.waitFor()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  assert.ok(await original.isVisible())
  await original.dragTo(shortcut)
  assert.equal(await favorites.locator('.nav').count(), 1)
  await page.locator('.sidebar').getByText('我的应用', { exact: true }).click()
  assert.ok(await original.isHidden())
  assert.ok(await shortcut.isVisible())
  await addApp.click()
  await page.locator('.market').waitFor()
  assert.equal(await appsToggle.getAttribute('aria-expanded'), 'false')
  await go('工作台')
  await appsToggle.press('Enter')
  await original.waitFor()
  const before = await original.boundingBox()
  await toggle.press('Enter')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(await shortcut.isHidden())
  assert.ok((await original.boundingBox()).y < before.y)
  await appsToggle.click()
  assert.ok(await original.isHidden())
  assert.ok(await shortcut.isHidden())
  await page.reload()
  await shortcut.waitFor()
  await original.waitFor()
  await shortcut.dragTo(favorites.locator('.cap'))
  assert.ok(await shortcut.isVisible())
  await shortcut.hover()
  await page.mouse.down()
  await original.hover()
  await favorites.getByText('松开移除').waitFor()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.ok(await shortcut.isVisible())
  await shortcut.dragTo(page.locator('.hero h1'))
  await shortcut.waitFor({ state: 'detached' })
  await page.reload()
  await original.waitFor()
  assert.equal(await shortcut.count(), 0)
  await click('[title=切换侧栏]')
  await checkHeader()
  await checkWallpaper()
  await appsToggle.click()
  assert.ok(await original.isHidden())
  await appsToggle.click()
  await original.dragTo(favorites)
  await shortcut.waitFor()
  await toggle.click()
  assert.ok(await shortcut.isHidden())
  await toggle.click()
  await shortcut.waitFor()
  await shortcut.dragTo(original)
  await shortcut.waitFor({ state: 'detached' })
  await click('[title=切换侧栏]')
  assert.ok(await page.locator('.hero').isVisible())
}
async function checkGlass(target) {
  const aligned = await target.evaluate(async (element) => {
    const track = element.closest('.glass-track')
    const item = element.closest('.glass-track > *')
    // A focus transition can replace an in-flight hover transition.
    await Promise.allSettled(track.getAnimations({ subtree: true }).map((a) => a.finished))
    const style = getComputedStyle(track, '::before')
    const transform = new DOMMatrix(style.transform)
    return (
      style.opacity === '1' &&
      Math.abs(transform.m41 - item.offsetLeft) < 1 &&
      Math.abs(transform.m42 - item.offsetTop) < 1 &&
      Math.abs(parseFloat(style.width) - item.offsetWidth) < 1 &&
      Math.abs(parseFloat(style.height) - item.offsetHeight) < 1
    )
  })
  assert.ok(aligned, 'Glass slider should match ' + target)
}
async function checkDialogGlass(dialog) {
  const surface = () => dialog.evaluate((el) => {
    const style = getComputedStyle(el)
    return {
      background: style.backgroundColor,
      image: style.backgroundImage,
      clip: style.backgroundClip,
      filter: style.backdropFilter,
      shadow: style.boxShadow,
      transform: style.transform,
      bounds: el.getBoundingClientRect().toJSON(),
    }
  })
  await page.mouse.move(0, 0)
  const before = await surface()
  assert.match(before.background, /^rgba\(/)
  assert.match(before.filter, /blur\(/)
  assert.equal(before.clip, 'border-area, padding-box', 'Keep reflections on the rim')
  assert.match(before.shadow, /inset/)
  assert.equal(before.transform, 'none')
  await dialog.hover({ position: { x: 30, y: 30 } })
  await dialog.hover({ position: { x: before.bounds.width - 30, y: before.bounds.height - 30 } })
  assert.deepEqual(await surface(), before)
}
async function checkMarketGlass() {
  const cards = await page.locator('.market .product').evaluateAll((items) =>
    items.map((item) => {
      const glass = getComputedStyle(item, '::before')
      const edge = getComputedStyle(item, '::after')
      const actions = item.querySelector('.product-actions')
      const description = item.querySelector('p')
      const buttons = [...actions.querySelectorAll('button')]
      return actions.offsetLeft === description.offsetLeft &&
        actions.offsetTop >= description.offsetTop + description.offsetHeight &&
        item.lastElementChild === actions && buttons.length > 0 && buttons.every((button) =>
        getComputedStyle(button, '::before').backdropFilter.includes('blur')
      ) && glass.content !== 'none' && glass.backdropFilter.includes('blur') &&
        edge.content !== 'none' && edge.pointerEvents === 'none'
    })
  )
  assert.ok(cards.length && cards.every(Boolean), 'Each glass card should have its actions at bottom left')
}
async function checkCardTilt(card) {
  await card.scrollIntoViewIfNeeded()
  const icon = card.locator('.app-icon')
  const iconGlint = () =>
    icon.evaluate((el) => {
      const style = getComputedStyle(el, '::after')
      return {
        masked: style.maskImage.includes(el.querySelector('img').currentSrc),
        position: style.backgroundPosition,
        content: style.content,
      }
    })
  const { x, y, width, height } = await card.evaluate((el) =>
    el.closest('.card-slot').getBoundingClientRect().toJSON()
  )
  const reflection = () => card.evaluate((el) => getComputedStyle(el, '::before').backgroundPosition)
  const sheenOpacity = () => card.locator('.card-sheen').evaluate((el) => Number(getComputedStyle(el).opacity))
  async function move(u, v) {
    await page.mouse.move(x + width * u, y + height * v)
    return card.evaluate(async (el) => {
      await new Promise(requestAnimationFrame)
      await Promise.allSettled(el.getAnimations({ subtree: true }).map((animation) => animation.finished))
      const transform = getComputedStyle(el).transform
      const matrix = new DOMMatrix(transform === 'none' ? undefined : transform)
      return { horizontal: matrix.m13, vertical: matrix.m23, flat: matrix.isIdentity }
    })
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  try {
    await move(-0.05, 0.5)
    const resting = await reflection()
    const positions = new Set()
    for (const u of [0.1, 0.9]) {
      for (const v of [0.1, 0.9]) {
        const { horizontal, vertical } = await move(u, v)
        assert.ok(horizontal * (u - 0.5) > 0 && vertical * (v - 0.5) > 0)
        positions.add(await reflection())
      }
    }
    assert.equal(positions.size, 4, 'Card reflections should track both tilt axes')
    assert.ok(await sheenOpacity() > 0)
    const center = await move(0.5, 0.5)
    assert.ok(Math.abs(center.horizontal) < 0.005 && Math.abs(center.vertical) < 0.005)
    const glint = await iconGlint()
    assert.ok(glint.masked, 'The highlight mask must resolve to the displayed icon')
    await move(0.9, 0.1)
    assert.notEqual((await iconGlint()).position, glint.position)
    assert.ok((await move(-0.05, 0.5)).flat)
    assert.equal(await reflection(), resting)
    assert.equal(await sheenOpacity(), 0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.ok((await move(0.1, 0.1)).flat)
    assert.equal(await reflection(), resting)
    assert.equal(await sheenOpacity(), 0)
    assert.equal((await iconGlint()).content, 'none')
  } finally {
    await page.emulateMedia({ reducedMotion: null })
  }
}
async function checkAppTheme(view, dark) {
  await view.waitForFunction(
    (expected) => document.documentElement.dataset.awhTheme === expected,
    dark ? 'dark' : 'light',
    { timeout: 2500, polling: 100 }
  )
  await checkFlatMain(view.locator('html'))
  const style = await view.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    return { foreground: root.color, background: root.backgroundColor }
  })
  if (dark) {
    assert.equal(style.background, 'rgb(27, 32, 43)')
    assert.equal(style.foreground, 'rgb(237, 241, 252)')
  } else {
    assert.equal(style.foreground, 'rgb(29, 35, 49)')
  }
}
async function checkDropdown(select, name) {
  await select.click()
  await page.locator('select:open').waitFor()
  const option = select.locator('option').first()
  await option.hover()
  const first = await option.boundingBox()
  const last = await select.locator('option').last().boundingBox()
  const trigger = await select.boundingBox()
  const panel = await select.evaluate((el) => {
    const picker = getComputedStyle(el, '::picker(select)')
    return {
      width: parseFloat(picker.width),
      inset: parseFloat(picker.paddingLeft) + parseFloat(picker.borderLeftWidth),
    }
  })
  assert.ok(Math.abs(panel.width - trigger.width) < 1, name + ' menu width')
  assert.ok(Math.abs(first.x - panel.inset - trigger.x) < 1, name + ' menu alignment')
  const y = Math.min(trigger.y, first.y) - 20
  await page.screenshot({
    path: 'test-results/dropdown-' + name + '.png',
    scale: 'css',
    clip: {
      x: Math.min(first.x, trigger.x) - 26,
      y,
      width: Math.max(first.width, trigger.width) + 52,
      height: Math.max(trigger.y + trigger.height, last.y + last.height) - y + 28,
    },
  })
  assert.equal(await option.evaluate((opt) => getComputedStyle(opt).borderRadius), '8px')
  await page.keyboard.press('Escape')
  await page.locator('select:open').waitFor({ state: 'hidden' })
  assert.ok(await select.isVisible())
}
try {
  await run()
  await shot('home')
  await checkClock()
  await verifyHomePlan()
  const wallpaper = await checkHostPage('工作台')
  assert.equal(await page.locator('.board').count(), 0)
  assert.equal(await page.locator('.sidebar > .nav[title=工作台] + .nav[title=组件台]').count(), 1)
  await go('组件台')
  await page.locator('.board').waitFor()
  assert.equal(await page.locator('.hero, .board h1, .board .ask').count(), 0)
  await checkClock()
  await checkNoRightSidebar()
  await shot('widget-board')
  await click('[title=后退]')
  await page.locator('.hero').waitFor()
  await click('[title=前进]')
  await page.locator('.board').waitFor()
  await go('组件台')
  assert.equal(await checkHostPage('组件台'), wallpaper)
  const weekArrows = page.getByRole('group', { name: '切换周' })
  await weekArrows.getByTitle('上周').hover()
  await checkGlass(weekArrows.getByTitle('上周'))
  await weekArrows.getByTitle('下周').hover()
  await checkGlass(weekArrows.getByTitle('下周'))
  await page.locator('.board .toolbar time').hover()
  await weekArrows.locator('button').first().focus()
  await page.keyboard.press('Tab')
  await checkGlass(weekArrows.getByTitle('下周'))
  await verifyWidgets()
  await go('文件中心')
  await page.locator('.files').waitFor()
  assert.equal(await checkHostPage('文件中心'), wallpaper)
  await go('工作台')
  await verifyFavorites()
  const menu = page.locator('#user-menu')
  const checkUserArea = async (compact = false) => {
    const user = await page.locator('.workspace').boundingBox()
    const avatar = await page.locator('.workspace .avatar').boundingBox()
    const list = await page.locator('.sidebar .appList').boundingBox()
    const rail = await page.locator('.sidebar').boundingBox()
    assert.ok(rail.y + rail.height - (list.y + list.height) <= 46)
    assert.ok(user.height >= 32 && user.height <= 36)
    assert.equal(avatar.width, 22)
    assert.equal(avatar.height, 22)
    assert.equal(user.x, rail.x)
    const border = await page
      .locator('.sidebar')
      .evaluate((el) => parseFloat(getComputedStyle(el).borderRightWidth))
    assert.ok(Math.abs(user.width + border - rail.width) < 0.1)
    if (compact) {
      assert.equal(await page.locator('.workspace > .i').count(), 0)
      assert.ok(Math.abs(avatar.x + avatar.width / 2 - user.x - user.width / 2) < 1)
    } else {
      const arrow = await page.locator('.workspace > .i').boundingBox()
      assert.ok(Math.abs(user.x + user.width - arrow.x - arrow.width - 8) < 0.1)
    }
    for (const x of [user.x + 1, user.x + user.width - 1]) {
      await page.mouse.move(x, user.y + user.height / 2)
      assert.equal(await page.locator('.workspace:hover').count(), 1)
    }
    const highlight = await page.locator('.workspace').evaluate((el) => {
      const css = getComputedStyle(el)
      return [css.backgroundClip, css.borderLeftWidth, css.borderRightWidth, css.borderRadius]
    })
    assert.deepEqual(highlight, ['padding-box', '4px', '4px', '13px / 9px'])
  }
  await checkUserArea()
  assert.equal(await page.locator('.sidebar .nav:has-text("设置")').count(), 0)
  await click('.workspace')
  await menu.waitFor()
  assert.deepEqual(await menu.locator('button').allTextContents(), ['个人资料', '设置', '帮助', '退出登录'])
  const bounds = await menu.boundingBox()
  const opener = await page.locator('.workspace').boundingBox()
  assert.equal(bounds.x - opener.x, 4)
  assert.ok(Math.abs(opener.x + opener.width - bounds.x - bounds.width - 4) < 0.1)
  assert.ok(bounds.y + bounds.height < opener.y)
  const checkMenuHeader = async () => {
    const rows = await page
      .locator('.workspace, #user-menu .user-heading, #user-menu button')
      .evaluateAll((elements) =>
        elements.map((el) => {
          const icon = el.querySelector('.avatar, .i').getBoundingClientRect()
          const label = el.querySelector('.cut') ?? el.lastChild
          const range = document.createRange()
          range.selectNodeContents(label)
          const style = getComputedStyle(label instanceof Element ? label : el)
          return [
            icon.width,
            icon.height,
            Math.round(icon.x),
            Math.round(range.getBoundingClientRect().x),
            style.fontSize,
            style.fontWeight,
          ]
        })
      )
    assert.equal(rows[0][4], '15px')
    for (const row of rows.slice(1)) assert.deepEqual(rows[0], row)
    const divider = await menu.locator('hr').first().boundingBox()
    assert.ok(divider.y - (await menu.boundingBox()).y <= 36)
  }
  await checkMenuHeader()
  await shot('user-menu')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator(':focus').innerText(), '设置')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  const checkUserFocus = async () => {
    const button = page.locator('.workspace:focus-visible')
    await button.waitFor()
    assert.equal(await button.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
    const outline = await button
      .locator('.avatar')
      .evaluate((el) => getComputedStyle(el).outlineWidth)
    assert.equal(outline, '2px')
  }
  await checkUserFocus()
  await click('.workspace')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.locator(':focus').innerText(), '帮助')
  await page.keyboard.press('Enter')
  const help = page.getByRole('dialog', { name: '帮助', exact: true })
  const guideTopic = help.getByRole('button', { name: /上传应用指南/ })
  await guideTopic.waitFor()
  await shot('help')
  await guideTopic.click()
  const guide = page.getByRole('dialog', { name: '上传应用指南', exact: true })
  const chapters = guide.getByRole('group', { name: '指南章节' })
  await guide.getByRole('heading', { name: '从一份脚本开始' }).waitFor()
  await shot('upload-guide')
  await guide.getByRole('button', { name: '下一节，编写脚本' }).click()
  // Do not replace the user's clipboard while exercising both copy buttons.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text) => { window.copiedText = text } },
  }))
  await guide.getByRole('button', { name: '复制示例脚本' }).click()
  await guide.getByRole('status').getByText('已复制').waitFor()
  const guideScript = await page.evaluate(() => window.copiedText)
  assert.equal(guideScript, readFileSync('docs/examples/我的便签.js', 'utf8'))
  await chapters.getByText('应用包结构').click()
  await guide.getByRole('button', { name: '复制清单' }).click()
  const guideManifest = await page.evaluate(() => window.copiedText)
  assert.equal(JSON.parse(guideManifest).entry, 'main.js')
  await page.evaluate(() => { delete navigator.clipboard; delete window.copiedText })
  await chapters.getByText('权限与数据').click()
  await guide.getByText(/local-my-notes/).waitFor()
  await chapters.getByText('更新与排错').click()
  await guide.getByRole('button', { name: '返回帮助' }).click()
  assert.ok(await guideTopic.evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Escape')
  await checkUserFocus()
  await click('.workspace')
  await menu.getByText('个人资料').click()
  const pref = page.locator('.prefs')
  await checkFlatMain(pref.locator('.prefcontent'))
  const category = (name) => pref.locator('nav').getByText(name, { exact: true }).click()
  const editProfile = () => page.getByRole('button', { name: '编辑', exact: true })
  const saveProfile = () => page.getByRole('button', { name: '保存', exact: true })
  const profileLayout = () =>
    page.locator('.prefs .person .avatar, .formgrid :is(dd, input, textarea), .usage').evaluateAll(
      (elements) => elements.map((el) => {
        const style = getComputedStyle(el)
        return {
          bounds: el.getBoundingClientRect().toJSON(),
          textLeft: parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
          textRight: parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight),
        }
      })
    )
  const checkReadOnlyProfile = async () => {
    await editProfile().waitFor()
    assert.equal(await page.locator('.formgrid dd').count(), 3)
    assert.equal(await page.locator('.formgrid input, .formgrid textarea').count(), 0)
    assert.equal(await page.locator('.person button, .person input, .gallery, .crop').count(), 0)
    assert.equal(await saveProfile().count(), 0)
  }
  const checkProfileHeader = async () => {
    const centered = await page.locator('.person').evaluate((header) => {
      const bounds = header.getBoundingClientRect()
      const center = bounds.x + bounds.width / 2
      const avatar = header.querySelector('.avatar').getBoundingClientRect()
      const range = document.createRange()
      const text = (selector) => {
        range.selectNodeContents(header.querySelector(selector))
        return range.getBoundingClientRect()
      }
      const name = text('strong')
      const job = text('p')
      return (
        [avatar, name, job].every((rect) => Math.abs(rect.x + rect.width / 2 - center) < 1) &&
        avatar.bottom < name.top && name.bottom < job.top
      )
    })
    assert.ok(centered, 'Avatar, name and occupation should be stacked and centered')
  }
  await checkReadOnlyProfile()
  const initialLayout = await profileLayout()
  for (const field of await pref.locator('.formgrid dd').all()) {
    await field.click()
    assert.deepEqual(
      await field.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.outlineStyle, style.borderColor]
      }),
      ['none', 'rgba(0, 0, 0, 0)']
    )
  }
  await editProfile().click()
  assert.equal(await pref.locator('.formgrid dd').count(), 0)
  assert.deepEqual(
    await pref.locator('.formgrid input, .formgrid textarea').evaluateAll((fields) =>
      fields.map((field) => field.spellcheck)
    ),
    [false, false, false]
  )
  assert.notEqual(await pref.getByLabel('称呼').evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  assert.deepEqual(await profileLayout(), initialLayout)
  await saveProfile().click()
  await editProfile().click()
  assert.equal(await editProfile().count(), 0)
  await pref.getByLabel('称呼').fill('胡琪炜')
  assert.equal(await pref.locator('.portrait .avatar').innerText(), 'H')
  await pref.getByRole('button', { name: '更换头像' }).click()
  const gallery = pref.locator('#avatars')
  assert.equal(await gallery.locator('.choices button').count(), 16)
  await gallery.getByRole('button', { name: '青绿微风' }).click()
  await pref.locator('.portrait [data-preset="preset:oil-1"]').waitFor()
  await gallery
    .locator('.preset img')
    .first()
    .evaluate((img) => img.decode())
  await shot('avatar-library')
  await gallery.getByRole('button', { name: '默认首字母' }).click()
  await pref.getByLabel('称呼').fill('小胡')
  assert.equal(await pref.locator('.portrait .avatar').innerText(), 'X')
  await pref.getByLabel('职业').fill('产品设计师')
  await pref.getByLabel('个人简介').fill('喜欢设计桌面工作台')
  await pref.locator('input[type=file]').setInputFiles('frontend/public/icon.png')
  await pref.locator('.crop img').waitFor()
  await category('使用活动')
  await checkDialogGlass(pref.getByRole('dialog', { name: '尚未保存' }))
  await pref.getByText('继续编辑').click()
  await saveProfile().click()
  await page.getByText('基本资料已保存').waitFor()
  await checkReadOnlyProfile()
  assert.deepEqual(await pref.locator('.formgrid dd').allTextContents(), [
    '小胡',
    '产品设计师',
    '喜欢设计桌面工作台',
  ])
  await checkProfileHeader()
  assert.deepEqual(await profileLayout(), initialLayout)
  await shot('profile')
  await category('使用活动')
  await pref.getByText('暂无使用记录。', { exact: false }).waitFor()
  await category('智能体偏好')
  assert.equal(await pref.locator('[role=switch]:disabled').count(), 3)
  await pref.getByLabel('回复风格').selectOption({ label: '先给结论' })
  await pref.getByLabel('自定义指令').fill('分步骤说明')
  await click('.prefs form .primary')
  await page.getByText('智能体偏好已保存').waitFor()
  await shot('agent')
  await page.keyboard.press('Escape')
  await page.locator('.workspace img.avatar').waitFor()
  await page.locator('.workspace .cut', { hasText: '小胡' }).waitFor()
  await click('.workspace')
  await menu.getByText('设置').click()
  await pref.getByText('启动与窗口').waitFor()
  const startup = pref.getByRole('combobox', { name: /启动时打开/ })
  await checkDropdown(startup, 'light')
  await startup.press('Space')
  await page.locator('select:open').waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  assert.equal(await startup.inputValue(), '上次打开的标签页')
  await checkDropdown(startup, 'long')
  await pref.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await startup.inputValue(), '工作台首页')
  await category('外观')
  const backgrounds = pref.getByRole('group', { name: '窗口背景' })
  const background = (name) => backgrounds.getByRole('button', { name })
  assert.equal(await background('云山日出').getAttribute('aria-pressed'), 'true')
  assert.equal(await backgrounds.locator('img').count(), 7)
  await backgrounds
    .locator('img')
    .evaluateAll((images) => Promise.all(images.map((im) => im.decode())))
  assert.ok(await backgrounds.locator('img').evaluateAll(images => images.every(img =>
    Math.abs(img.offsetWidth / img.offsetHeight - 1.5) < 0.03 &&
    Math.abs(img.naturalWidth / img.naturalHeight - 1.5) < 0.03
  )))
  await background('无背景').click()
  await pref.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await background('云山日出').getAttribute('aria-pressed'), 'true')
  await background('无背景').click()
  await click('.prefs form .primary')
  await page.locator('.shell .wallpaper').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.sidebar').evaluate(el => getComputedStyle(el).backdropFilter), 'none')
  await background('动漫列车').click()
  await backgrounds.screenshot({ path: 'test-results/backgrounds.png', scale: 'css' })
  await pref.getByText('深色', { exact: true }).click()
  await page.locator('html.night').waitFor()
  assert.equal(
    await pref.locator('h1').evaluate((el) => getComputedStyle(el).color),
    'rgb(237, 241, 252)'
  )
  await shot('appearance')
  await click('.prefs form .primary')
  await page.getByText('外观已保存').waitFor()
  await page.keyboard.press('Escape')
  assert.match(await checkWallpaper(), /train\.webp$/)
  await shot('dark-home')
  await checkFlatMain(page.locator('.work'))
  await page.locator('.work').screenshot({ path: 'test-results/train-wallpaper.png', scale: 'css' })
  await go('应用市场')
  assert.match(await checkHostPage('应用市场'), /train\.webp$/)
  await go('工作台')
  await click('.workspace')
  await menu.getByText('个人资料').click()
  await editProfile().click()
  await pref.getByRole('button', { name: '更换头像' }).click()
  await pref.getByRole('button', { name: '蓝调耳机' }).click()
  await shot('avatar-library-dark')
  await pref.getByRole('button', { name: '取消', exact: true }).click()
  await pref.locator('.person img.avatar').waitFor()
  await checkReadOnlyProfile()
  await page.keyboard.press('Escape')
  const userButton = page.locator('.workspace')
  await userButton.hover()
  const userRect = await userButton.boundingBox()
  const clip = { ...userRect, y: userRect.y - 16, height: userRect.height + 20 }
  await page.screenshot({ path: 'test-results/user-hover.png', clip, animations: 'disabled' })
  await userButton.click()
  await menu.waitFor()
  await checkMenuHeader()
  const menuTop = (await menu.boundingBox()).y - 8
  await page.screenshot({
    path: 'test-results/user-menu-dark.png',
    clip: {
      x: userRect.x,
      y: menuTop,
      width: userRect.width,
      height: userRect.y + userRect.height + 4 - menuTop,
    },
    animations: 'disabled',
  })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await checkUserFocus()
  await page.screenshot({ path: 'test-results/user-focus.png', clip, animations: 'disabled' })
  await click('.workspace')
  await menu.getByText('设置').click()
  await checkDropdown(startup, 'dark')
  await category('外观')
  assert.equal(await background('动漫列车').getAttribute('aria-pressed'), 'true')
  await background('卡通双猫').click()
  await pref.getByText('浅色', { exact: true }).click()
  await click('.prefs form .primary')
  await page.locator('html:not(.night)').waitFor()
  await category('工作空间')
  await pref.getByText('当前位置').waitFor()
  await page.keyboard.press('Escape')
  assert.match(await checkWallpaper(), /cats\.webp$/)
  await page.locator('.work').screenshot({ path: 'test-results/cats-wallpaper.png', scale: 'css' })
  await go('组件台')
  await click('[title=新建待办]')
  await checkDropdown(page.locator('.modal select'), 'task')
  await page.fill('input[placeholder=输入标题]', '本地保存验证')
  await click('.modal .primary')
  await page.getByText('本地保存验证').first().waitFor()
  await go('工作台')
  await verifyHomeAssistant()
  await go('应用市场')
  await checkNoRightSidebar()
  await page.locator('.product').first().waitFor()
  assert.deepEqual(await page.locator('.product h3').allTextContents(), ['工作规划'])
  assert.deepEqual(await page.locator('.appList .cut').allTextContents(), ['工作规划'])
  await click('[title=刷新]')
  await page.getByText('应用目录已刷新').waitFor()
  assert.deepEqual(await page.locator('.product h3').allTextContents(), ['工作规划'])
  await shot('market')
  await checkMarketGlass()
  await checkCardTilt(page.locator('.market .product').first())
  await checkHostPage('应用市场')
  const filters = page.getByRole('group', { name: '应用筛选' })
  assert.deepEqual(await filters.getByRole('button').allInnerTexts(), ['全部应用', '官方应用', '本地应用', '已安装'])
  const official = filters.getByText('官方应用')
  await official.click()
  await checkGlass(official)
  await filters.screenshot({ path: 'test-results/glass-tabs.png', scale: 'css' })
  assert.deepEqual(await page.locator('.product h3').allTextContents(), ['工作规划'])
  await filters.getByText('本地应用').click()
  assert.equal(await page.locator('.product').count(), 0)
  await filters.getByText('已安装').click()
  await checkGlass(filters.getByText('已安装'))
  await filters.getByText('全部应用').click()
  const marketCard = (name) => page.locator('.product').filter({ has: page.getByText(name, { exact: true }) })
  const cardAction = (name, action) => marketCard(name).getByRole('button', { name: action, exact: true })
  const actionLabels = (name) => marketCard(name).getByRole('button').allInnerTexts()
  assert.deepEqual(await actionLabels('工作规划'), ['配置'])
  assert.equal(await marketCard('工作规划').locator('.sm').innerText(), '官方应用')
  const cover = (name) => marketCard(name).locator('.card-photo').evaluate((el) => getComputedStyle(el).backgroundImage)
  const planCover = await cover('工作规划')
  assert.match(planCover, /^url\("data:image\/webp;base64,/)
  await cardAction('工作规划', '配置').click()
  await pref.getByRole('heading', { name: '工作规划', exact: true }).waitFor()
  assert.ok(await pref.getByRole('switch', { name: '月历概览' }).isChecked())
  assert.ok(await pref.getByRole('switch', { name: '每周日程' }).isChecked())
  assert.equal(await pref.getByRole('switch', { name: '今日待办' }).isChecked(), false)
  await shot('app-config')
  // Change both switches before the first workspace write resolves.
  await pref.locator('.widget-setting input:checked').evaluateAll((inputs) => {
    for (const input of inputs) input.click()
  })
  assert.equal(await pref.locator('.widget-setting input:checked').count(), 0)
  await pref.getByRole('switch', { name: '月历概览' }).check()
  await pref.getByRole('switch', { name: '每周日程' }).check()
  await pref.getByRole('switch', { name: '今日待办' }).check()
  await pref.getByLabel('小号卡片背景图').setInputFiles('frontend/public/plan.png')
  await pref.getByRole('button', { name: '恢复小号默认背景' }).waitFor()
  assert.equal(await pref.locator('.savebar').count(), 0)
  await page.keyboard.press('Escape')
  await go('组件台')
  const customCover = page.locator('.board .small .widget-photo')
  assert.notEqual('url("' + await customCover.getAttribute('src') + '")', planCover)
  await go('应用市场')
  await cardAction('工作规划', '配置').click()
  await pref.getByRole('switch', { name: '今日待办' }).uncheck()
  await pref.getByRole('button', { name: '恢复小号默认背景' }).click()
  await pref.getByText('全部应用', { exact: true }).click()
  await pref.locator('.app-entry').filter({ hasText: '工作规划' }).click()
  await pref.getByText('返回应用市场').click()
  await click('.meet .primary')
  await page.fill('input[placeholder*=清单名称]', '草稿验证')
  await click('.modal button:has-text("配置模型")')
  await pref.getByLabel(/服务地址 Base URL|完整请求地址/).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open] input[placeholder*=清单名称]').waitFor()
  assert.equal(await page.locator('input[placeholder*=清单名称]').inputValue(), '草稿验证')
  await page.fill('input[placeholder*=清单名称]', '出差准备')
  await page.fill('textarea[placeholder*=初始事项]', '整理文件')
  await click('.modal .primary')
  assert.notEqual(await cover('出差准备'), planCover)
  assert.deepEqual(await actionLabels('出差准备'), ['安装', '移除'])
  await checkMarketGlass()
  await shot('market-with-covers')
  await cardAction('工作规划', '配置').click()
  await pref.getByText('全部应用', { exact: true }).click()
  await pref.locator('.app-entry').filter({ hasText: '工作规划' }).waitFor()
  assert.equal(await pref.locator('.app-entry').filter({ hasText: '出差准备' }).count(), 0)
  await page.keyboard.press('Escape')
  await cardAction('出差准备', '安装').click()
  await click('.modal .primary')
  await cardAction('出差准备', '配置').waitFor()
  assert.deepEqual(await actionLabels('出差准备'), ['配置', '卸载', '移除'])
  await cardAction('出差准备', '配置').click()
  await pref.getByRole('switch', { name: '快捷入口' }).check()
  await page.keyboard.press('Escape')
  await cardAction('出差准备', '配置').click()
  assert.ok(await pref.getByRole('switch', { name: '快捷入口' }).isChecked())
  await pref.getByRole('switch', { name: '快捷入口' }).uncheck()
  await page.keyboard.press('Escape')
  await go('出差准备')
  await checkGlass(page.locator('header .tab.live'))
  await page.waitForTimeout(500)
  const custom = app
    .context()
    .pages()
    .find((w) => w.url().startsWith('awh:'))
  await custom.getByText('整理文件').first().waitFor({ timeout: 3000 })
  await toggleRight()
  assert.equal(await sideTab('待安排').count(), 0)
  await checkGlass(sideTab('应用信息'))
  await page.locator('#right-sidebar').getByRole('heading', { name: '出差准备' }).waitFor()
  await toggleRight()
  await checkAppTheme(custom, false)
  await applyTheme('深色')
  await checkAppTheme(custom, true)
  await click('.workspace')
  await menu.getByText('设置').click()
  await category('外观')
  await pref.getByText('浅色', { exact: true }).click()
  await checkAppTheme(custom, false)
  await pref.getByRole('switch', { name: '减少动态效果' }).check()
  await custom.locator('html[data-awh-reduce]').waitFor({ state: 'attached' })
  assert.equal(
    await page.locator('.tabs').evaluate((el) => getComputedStyle(el, '::before').transitionDuration),
    '0s'
  )
  await pref.getByText('取消', { exact: true }).click()
  await custom.locator('html[data-awh-reduce]').waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await checkAppTheme(custom, true)
  await custom.screenshot({ path: 'test-results/dark-checklist.png', scale: 'css' })
  await custom.getByRole('button', { name: '新建' }).click()
  await custom.getByLabel('日期').click()
  await custom.getByRole('spinbutton', { name: '日' }).press('Escape')
  await custom.getByRole('button', { name: '取消' }).click()
  await custom.locator('.box').first().click()
  await custom.getByText('累计 1 天').first().waitFor({ timeout: 3000 })
  await click('[aria-label=关闭出差准备]')
  await go('应用市场')
  await cardAction('出差准备', '卸载').waitFor()
  await checkMarketGlass()
  await shot('dark-market')
  await click('.workspace')
  await menu.getByText('帮助').click()
  await guideTopic.click()
  await chapters.getByText('应用包结构').click()
  await page.waitForTimeout(350)
  await shot('upload-guide-dark')
  await guide.getByRole('button', { name: '关闭帮助' }).click()
  await cardAction('出差准备', '卸载').click()
  const retention = page.locator('.modal .retention')
  assert.ok(await retention.getByLabel('保留应用文件').isChecked())
  assert.ok(await retention.getByLabel('保留应用数据').isChecked())
  await retention.getByLabel('保留应用数据').uncheck()
  await retention.getByRole('alert').waitFor()
  await checkDialogGlass(page.locator('dialog:modal'))
  await shot('uninstall-local')
  await page.keyboard.press('Escape')
  const favorites = page.getByRole('group', { name: '常用', exact: true })
  const originalPlan = page.locator('.appList').getByTitle('工作规划')
  const favoritePlan = favorites.getByTitle('工作规划')
  await originalPlan.dragTo(favorites)
  await favoritePlan.waitFor()
  for (const entry of [originalPlan, favoritePlan]) {
    await entry.click({ button: 'right' })
    assert.equal(await page.locator('dialog[open]').count(), 0)
  }
  await favoritePlan.click()
  await page.locator('.tab.live').getByText('工作规划').waitFor()
  const activeEntries = page.locator('.sidebar .nav.active')
  const checkSelected = async (entry) => {
    assert.equal(await activeEntries.count(), 1)
    assert.ok(await entry.evaluate((button) => button.classList.contains('active')))
  }
  await checkSelected(favoritePlan)
  await favorites.getByTitle('收起常用').click()
  await checkSelected(originalPlan)
  await favorites.getByTitle('展开常用').click()
  await checkSelected(favoritePlan)
  await originalPlan.hover()
  assert.equal(await originalPlan.evaluate((button) => getComputedStyle(button).backgroundColor), 'rgba(0, 0, 0, 0)')
  await originalPlan.click()
  await checkSelected(originalPlan)
  await page.getByTitle('收起我的应用').click()
  await checkSelected(favoritePlan)
  await page.getByTitle('展开我的应用').click()
  await checkSelected(originalPlan)
  await favoritePlan.click()
  await checkSelected(favoritePlan)
  await favoritePlan.dragTo(originalPlan)
  await favoritePlan.waitFor({ state: 'detached' })
  await checkSelected(originalPlan)
  assert.equal(await page.locator('.tab').getByText('工作规划').count(), 1)
  const toggle = page.locator('header [aria-controls="right-sidebar"]')
  assert.equal(await toggle.innerText(), '')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await toggleRight()
  await checkGlass(sideTab('待安排'))
  assert.equal(await sideTab('今日待办').count(), 0)
  await sideTab('应用信息').click()
  await page.locator('#right-sidebar').getByText('应用配置').waitFor()
  await sideTab('应用信息').press('ArrowRight')
  await checkGlass(sideTab('AI 助手'))
  const draftInput = page.locator('#right-sidebar textarea')
  await draftInput.fill('未发送的草稿')
  await go('工作台')
  await checkNoRightSidebar()
  await go('组件台')
  await checkNoRightSidebar()
  await go('应用市场')
  await checkNoRightSidebar()
  await go('工作规划')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
  await sideTab('AI 助手').click()
  assert.equal(await draftInput.inputValue(), '未发送的草稿')
  await draftInput.fill('')
  await sideTab('待安排').click()
  await toggleRight()
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  await page.waitForTimeout(550)
  await go('工作规划')
  await click('.workspace')
  await menu.getByText('个人资料').click()
  await pref.getByText('查看详情').click()
  await pref.locator('tbody tr').first().waitFor()
  assert.equal(await pref.locator('tbody tr').count(), 2)
  await shot('activity')
  const topCell = pref.locator('.heat b:nth-child(7n + 1):not(.v-1)').first()
  await topCell.hover()
  const outlineVisible = await topCell.evaluate((cell) => {
    const style = getComputedStyle(cell)
    const extent = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
    const top = cell.getBoundingClientRect().top
    return extent > 0 && top - extent >= cell.closest('.diagram').getBoundingClientRect().top
  })
  assert.ok(outlineVisible, 'The first heatmap row must have room for its hover outline')
  await pref.locator('.diagram').screenshot({ path: 'test-results/heat-hover.png', scale: 'css' })
  await pref.getByText('每周', { exact: true }).click()
  await checkGlass(pref.locator('.modes button[aria-pressed=true]'))
  await pref.locator('.bars').waitFor()
  await pref.getByLabel('应用范围').selectOption('plan')
  assert.equal(await pref.locator('tbody tr td').nth(2).innerText(), '2 次')
  await page.keyboard.press('Escape')
  await toggleRight()
  await checkGlass(sideTab('待安排'))
  assert.ok(await page.locator('#right-sidebar [role=tablist]').evaluate((list) => {
    const drawer = list.closest('aside').getBoundingClientRect()
    const tabs = [...list.children].map((tab) => tab.getBoundingClientRect())
    return tabs[0].left - drawer.left < 25 && tabs.every((tab) => tab.width < 120) &&
      tabs.at(-1).right < drawer.right && list.scrollWidth === list.clientWidth
  }))
  await shot('right-sidebar')
  await sideTab('AI 助手').click()
  await click('button:has-text("帮我安排今天")')
  await shot('planner')
  if (await page.locator('.chatcard .primary').count()) {
    await click('.chatcard .primary')
    await page.locator('.answer').filter({ hasText: '已在工作规划中更新' }).waitFor()
  }
  const planner = app
    .context()
    .pages()
    .find((p) => p.url().startsWith('awh:'))

  await checkAppTheme(planner, true)
  await planner.getByText('全部任务', { exact: true }).click()
  await planner.getByTitle('分栏').click()
  await checkGlass(planner.getByTitle('分栏'))
  await planner.getByText('项目', { exact: true }).click()
  await checkGlass(planner.getByText('项目', { exact: true }))
  await planner.locator('.titlebar').screenshot({ path: 'test-results/glass-plan.png', scale: 'css' })
  await planner.getByTitle('列表').click()
  await planner.getByText('日程', { exact: true }).click()
  await checkPlanCalendar(planner, 'dark')
  await checkLiquidDates(planner, planner.locator('.week'))
  await checkTodayFlow(planner, planner.locator('.week'))
  await planner.getByTitle('下周').click()
  assert.equal(await planner.locator('.week [aria-current=date], .week .glass-marker').count(), 0)
  await planner.getByText('今天', { exact: true }).click()
  await checkGlass(planner.getByRole('button', { name: '周', exact: true }))
  await planner.screenshot({ path: 'test-results/dark-plan.png', scale: 'css' })
  await applyTheme('跟随系统')
  assert.equal(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource), 'system')
  await checkAppTheme(
    planner,
    await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)
  )
  await applyTheme('浅色')
  await checkAppTheme(planner, false)
  await checkPlanCalendar(planner, 'light')
  await checkTodayFlow(planner, planner.locator('.week'))
  await planner.screenshot({ path: 'test-results/inside.png', scale: 'css' })
  assert.ok(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children.some(
        (v) => v.getVisible() && v.getBounds().width > 350
      )
    )
  )
  await planner.getByText('本地保存验证').first().waitFor({ timeout: 3500 })
  await planner.getByText('新建任务').first().click({ timeout: 3000 })
  await page.locator('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await toggleRight()
  await checkPlanScheduling(planner)
  await go('组件台')
  await click('.entry .cut:has-text("本地保存验证")')
  assert.equal(await page.locator('input[placeholder=输入标题]').inputValue(), '本地保存验证')
  await page.keyboard.press('Escape')
  const findApp = async () =>
    app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .filter((w) => w.getURL().startsWith('awh://'))
        .map((w) => w.getURL())
    )

  await app.close()
  await run()
  await go('组件台')
  await page.getByText('本地保存验证').first().waitFor()
  assert.equal(await page.locator('.entry:has-text("本地保存验证")').count(), 1)
  assert.ok((await page.locator('.plan-month').boundingBox()).x < (await page.locator('.plan-agenda').boundingBox()).x)
  await go('应用市场')
  await click('.switch button:has-text("官方应用")')
  assert.deepEqual(await page.locator('.product h3').allTextContents(), ['工作规划'])
  await click('.switch button:has-text("本地应用")')
  assert.deepEqual(await page.locator('.product h3').allTextContents(), ['出差准备'])
  const upload = async (file) => {
    await app.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog
      dialog.showOpenDialog = async () => {
        dialog.showOpenDialog = original
        return { canceled: !file, filePaths: file ? [file] : [] }
      }
    }, file)
    const button = page.getByRole('button', { name: '上传应用' })
    await button.click()
    await page.locator('.market .titlebar button:enabled:has-text("上传应用")').waitFor()
  }
  await upload(resolve('build/local-apps/x-feed/manifest.json'))
  assert.deepEqual(await actionLabels('X'), ['安装', '移除'])
  assert.equal(await marketCard('X').locator('.sm').innerText(), '本地应用')
  await click('.switch button:has-text("全部应用")')
  const dir = join(root, '.awh', 'apps', 'first-local')
  mkdirSync(dir)
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({
      id: 'first-local',
      version: '1.0.0',
      name: '本地测试',
      apiVersion: 1,
      entry: 'main.js',
      permissions: [],
    })
  )
  writeFileSync(join(dir, 'main.js'), 'document.body.textContent="ready"')
  await cardAction('本地测试', '安装').waitFor({ timeout: 7000 })
  assert.equal(await marketCard('本地测试').locator('.card-photo').count(), 0)
  const firstRowCount = () => page.locator('.shelf .product-slot').evaluateAll((cards) =>
    cards.filter((card) => card.offsetTop === cards[0].offsetTop).length
  )
  assert.equal(await firstRowCount(), 3)
  await click('[title=切换侧栏]')
  assert.equal(await firstRowCount(), 4)
  await click('[title=切换侧栏]')
  assert.equal((await findApp()).length, 0)
  await cardAction('本地测试', '安装').click()
  await shot('permission')
  await click('.modal .primary')
  await go('本地测试')
  await page.waitForTimeout(650)
  assert.equal((await findApp()).length, 1)
  const local = app
    .context()
    .pages()
    .find((p) => p.url().startsWith('awh:'))
  assert.equal(await local.locator('body').innerText(), 'ready')
  assert.equal(await local.evaluate(() => typeof window.require), 'undefined')
  assert.equal(
    await local.evaluate(() =>
      window.awh.read().then(
        () => false,
        () => true
      )
    ),
    true
  )
  writeFileSync(join(dir, 'main.js'), 'document.body.textContent="replacement"')
  await page.locator('.appList').getByText('本地测试').waitFor({ state: 'detached', timeout: 6000 })
  assert.equal((await findApp()).length, 0)
  await go('应用市场')
  await cardAction('本地测试', '安装').click()
  await click('.modal .primary')
  const dataDir = join(root, '.awh', 'data', 'local-first-local')
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(join(dataDir, 'test.txt'), 'test')
  await cardAction('本地测试', '卸载').click()
  await page.getByLabel('保留应用文件').uncheck()
  await page.getByLabel('保留应用数据').uncheck()
  await page.getByRole('button', { name: '确认卸载并删除' }).click()
  await marketCard('本地测试').waitFor({ state: 'detached' })
  assert.ok(!existsSync(dir) && !existsSync(dataDir))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 730))
  await page.waitForFunction(() => window.innerWidth <= 1100)
  assert.equal(await firstRowCount(), 2)
  await go('组件台')
  const addWidgets = page.locator('.board').getByText('添加组件')
  await addWidgets.click()
  const widgetPicker = page.getByRole('dialog', { name: '添加组件' })
  const filtersByApp = widgetPicker.getByRole('group', { name: '按应用筛选组件' })
  const categoryButton = (name) => filtersByApp.getByRole('button', { name, exact: true })
  const widgetTitles = () =>
    widgetPicker.getByRole('checkbox').evaluateAll((controls) =>
      controls.map((control) => control.getAttribute('aria-label'))
    )
  assert.equal(await categoryButton('全部组件').getAttribute('aria-pressed'), 'true')
  const pickerBounds = await widgetPicker.boundingBox()
  assert.deepEqual(await widgetTitles(), ['今日待办', '出差准备'])
  await categoryButton('出差准备').click()
  assert.deepEqual(await widgetTitles(), ['出差准备'])
  await widgetPicker.getByRole('checkbox', { name: '出差准备' }).check()
  await categoryButton('工作规划').press('Enter')
  await checkGlass(categoryButton('工作规划'))
  assert.deepEqual(await widgetTitles(), ['今日待办'])
  assert.deepEqual(await widgetPicker.boundingBox(), pickerBounds)
  await widgetPicker.getByRole('checkbox', { name: '今日待办' }).check()
  await shot('widgets-plan')
  await categoryButton('全部组件').click()
  assert.equal(await widgetPicker.getByRole('checkbox', { checked: true }).count(), 2)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 932))
  await shot('widgets-all')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 730))
  await categoryButton('出差准备').click()
  await widgetPicker.getByRole('button', { name: '添加', exact: true }).click()
  await page.locator('.board .shortcut').waitFor()
  await page.locator('.board .plan-today').waitFor()
  await addWidgets.click()
  await widgetPicker.getByText('暂无可添加的组件').waitFor()
  assert.deepEqual(await widgetPicker.boundingBox(), pickerBounds)
  await page.keyboard.press('Escape')
  await checkWidgetScroll()
  await page.locator('.board').getByText('编辑', { exact:true }).click()
  await page.getByRole('button',{name:'移动出差准备'}).dragTo(page.getByRole('button',{name:'移动月历概览'}))
  await page.locator('.board').getByRole('button', { name:'保存', exact:true }).click()
  await addWidgets.waitFor()
  assert.ok((await page.locator('.shortcut').boundingBox()).y < (await page.locator('.plan-month').boundingBox()).y)
  await shot('compact')
  await go('应用市场')
  await page.fill('[placeholder=搜索应用]', '并不存在的应用')
  await page.getByText('未找到匹配的应用', { exact: false }).waitFor()
  await shot('empty')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('输入关键词').waitFor()
  assert.ok(
    await page.getByPlaceholder('输入关键词').evaluate((el) => document.activeElement === el)
  )
  await page.keyboard.press('Escape')
  await go('工作规划')
  await click('[title=切换侧栏]')
  await checkUserArea(true)
  await click('.workspace')
  assert.ok((await page.locator('#user-menu').boundingBox()).width >= 192)
  await click('#user-menu button:has-text("退出登录")')
  await click('.modal button:has-text("取消")')
  await click('.workspace')
  await click('#user-menu button:has-text("退出登录")')
  await click('.modal .primary')
  await page.getByText('使用本机账号登录').waitFor()
  await checkFlatMain(page.locator('main.welcome'))
  assert.equal((await findApp()).length, 0)
  await page.reload()
  await page.getByText('使用本机账号登录').click()
  await page.locator('.hero').waitFor()
  assert.match(await checkWallpaper(), /cats\.webp$/)
  assert.equal(await page.locator('.workspace .cut').innerText(), '小胡')
  await go('组件台')
  await page.getByText('本地保存验证').first().waitFor()
  await page.locator('.workspace img.avatar').waitFor()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(980, 660))
  await click('.workspace')
  await click('#user-menu button:has-text("个人资料")')
  await shot('profile-small')
  const small = page.locator('.prefs')
  const smallLayout = await profileLayout()
  await editProfile().click()
  await checkProfileHeader()
  await shot('profile-edit-small')
  assert.deepEqual(await profileLayout(), smallLayout)
  await small.getByLabel('称呼').fill('   ')
  await saveProfile().click()
  assert.equal(await small.getByLabel('称呼').evaluate((el) => el.validity.valid), false)
  assert.ok(await saveProfile().isVisible())
  await page.keyboard.press('Escape')
  await small.getByText('放弃更改').click()
  await click('.workspace')
  await click('#user-menu button:has-text("个人资料")')
  await checkReadOnlyProfile()
  assert.equal(await small.locator('.formgrid dd').first().innerText(), '小胡')
  assert.equal(await small.locator('nav').getByText('工作台', { exact: true }).count(), 0)
  for (const name of [
    '使用活动',
    '智能体偏好',
    '通用',
    '外观',
    '工作习惯',
    '通知',
    '模型连接',
    '工作空间',
    '应用配置',
    '应用权限',
    '数据管理',
  ]) {
    await small.locator('nav').getByText(name, { exact: true }).click()
    await small.getByRole('heading', { level: 1, name, exact: true }).waitFor()
    if (name === '外观') await shot('backgrounds-small')
    if (name === '工作习惯') {
      await small.getByLabel('开始时间').click()
      const hour = small.getByRole('spinbutton', { name: '时' })
      await hour.press('ArrowUp')
      await hour.press('Escape')
      await small.getByRole('heading', { name: '本地排程' }).waitFor()
    }
    if (name === '应用权限') {
      const revoke = small.getByRole('button', { name: '撤销授权' })
      assert.equal(await revoke.count(), 1)
      assert.match(await revoke.locator('..').innerText(), /出差准备/)
    }
    assert.ok(
      await small.locator('.prefcontent > .scroll').evaluate((el) => el.scrollWidth <= el.clientWidth),
      name
    )
  }
  await small.getByRole('switch', { name: '记录应用使用次数' }).uncheck()
  await small.getByText('清空记录', { exact: true }).click()
  await small.getByText('确认清空记录', { exact: true }).click()
  await small.locator('nav').getByText('使用活动').click()
  await small.getByText('已暂停统计', { exact: true }).waitFor()
  await small.getByText('暂无使用记录。', { exact: false }).waitFor()
  await page.keyboard.press('Escape')
  await verifyModelPreferences()
  await click('.workspace')
  await click('#user-menu button:has-text("个人资料")')
  await editProfile().click()
  await small.getByRole('button', { name: '选择头像' }).click()
  await small.getByRole('button', { name: '眼镜橘猫' }).click()
  await shot('avatar-library-small')
  await saveProfile().click()
  await page.getByText('基本资料已保存').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.workspace [data-preset="preset:cute-1"]').waitFor()
  await page.reload()
  await page.locator('.workspace [data-preset="preset:cute-1"]').waitFor()
  await go('组件台')
  await page.locator('.entry').filter({ hasText: '工具验证会议' }).getByText('18:30–19:30').waitFor()
  await click('.workspace')
  await page.locator('.user-heading [data-preset="preset:cute-1"]').waitFor()
  await click('#user-menu button:has-text("个人资料")')
  await small.locator('.person [data-preset="preset:cute-1"]').waitFor()
  await editProfile().click()
  await small.getByRole('button', { name: '更换头像' }).click()
  await small.getByRole('button', { name: '默认首字母' }).click()
  assert.equal(await small.locator('.portrait .avatar').innerText(), 'X')
  await small.getByLabel('称呼').fill('这是一个用于验证侧栏布局的长称呼')
  await saveProfile().click()
  await page.getByText('基本资料已保存').waitFor()
  await page.keyboard.press('Escape')
  await checkUserArea()
  assert.equal(await page.locator('.workspace .avatar').innerText(), 'Z')
  assert.ok(await page.locator('.workspace .cut').evaluate((el) => el.scrollWidth > el.clientWidth))
  await go('应用市场')
  // Set up an empty planner in this test workspace without uninstalling it.
  await click('[aria-label=关闭工作规划]')
  await page.locator('.market').waitFor()
  assert.equal(await page.locator('header .tab').count(), 0)
  await page.evaluate(() => window.desktop.call('put', 'plan', []))
  const currentFavorites = page.getByRole('group', { name: '常用', exact: true })
  const favoriteList = currentFavorites.getByTitle('出差准备')
  await page.locator('.appList').getByTitle('出差准备').dragTo(currentFavorites)
  await favoriteList.waitFor()
  await cardAction('出差准备', '卸载').click()
  await page.getByLabel('保留应用数据').uncheck()
  await page.getByRole('button', { name: '确认卸载并删除' }).click()
  await cardAction('出差准备', '安装').click()
  await click('.modal .primary')
  await cardAction('出差准备', '配置').waitFor()
  assert.equal(await favoriteList.count(), 0)
  await go('组件台')
  await page.locator('.plan-agenda .entries .new').waitFor()
  assert.equal(await page.locator('.plan-agenda .entry').count(), 0)
  async function openAppView(name) {
    const [view] = await Promise.all([
      app.context().waitForEvent('page', { timeout: 5000 }),
      go(name),
    ])
    view.setDefaultTimeout(5000)
    return view
  }
  const cleanPlan = await openAppView('工作规划')
  await cleanPlan.getByText('全部任务', { exact: true }).click()
  await cleanPlan.getByText('暂无任务', { exact: true }).first().waitFor()
  assert.deepEqual(await cleanPlan.locator('.section .count').allTextContents(), ['0', '0'])
  const pending = cleanPlan.locator('.section').first()
  await pending.locator('.count + .add').waitFor()
  assert.deepEqual(await cleanPlan.locator('.empty').evaluateAll((items) =>
    items.map((el) => getComputedStyle(el).textAlign)), ['center', 'center'])
  await cleanPlan.screenshot({ path: 'test-results/plan-empty.png', scale: 'css' })
  await click('[aria-label=关闭工作规划]')
  await page.locator('.hero').waitFor()
  assert.equal(await page.locator('header .tab').count(), 0)
  const cleanList = await openAppView('出差准备')
  await cleanList.getByText('还没有记录', { exact: false }).waitFor()
  await click('[aria-label=关闭出差准备]')
  await click('.workspace')
  await click('#user-menu button:has-text("帮助")')
  await page.getByRole('button', { name: /上传应用指南/ }).click()
  await page.getByRole('group', { name: '指南章节' }).getByText('编写脚本').click()
  assert.ok(await page.locator('.upload-guide article').evaluate((el) =>
    el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight))
  await shot('upload-guide-small')
  await page.getByRole('button', { name: '前往应用市场' }).click()
  const sample = join(root, '我的便签.js')
  writeFileSync(sample, guideScript)
  const search = page.getByPlaceholder('搜索应用', { exact: true })
  await click('.switch button:has-text("已安装")')
  await search.fill('不存在的应用')
  await upload(null)
  assert.equal(await search.inputValue(), '不存在的应用')
  await upload(sample)
  await cardAction('我的便签', '安装').waitFor()
  assert.equal(await search.inputValue(), '')
  assert.equal(await page.locator('.market .switch [aria-pressed=true]').innerText(), '本地应用')
  assert.deepEqual(await actionLabels('我的便签'), ['安装', '移除'])
  assert.equal(await page.locator('.appList').getByText('我的便签').count(), 0)
  await shot('market-upload')
  await upload(sample)
  await page.getByText('该应用已在应用目录中，未覆盖已有文件').waitFor()
  await cardAction('我的便签', '安装').click()
  await page.locator('.modal').getByText(/读取本应用数据、写入本应用数据/).waitFor()
  await click('.modal .primary')
  const note = await openAppView('我的便签')
  await note.getByLabel('便签内容').fill('本地上传测试')
  await note.getByRole('button', { name: '保存' }).click()
  await note.getByText('已保存').waitFor()
  await click('[aria-label=关闭我的便签]')
  const reopened = await openAppView('我的便签')
  await reopened.locator('textarea:enabled').waitFor()
  assert.equal(await reopened.getByLabel('便签内容').inputValue(), '本地上传测试')
  await go('应用市场')
  await cardAction('我的便签', '移除').click()
  const removeDialog = page.locator('dialog[open]')
  await removeDialog.getByRole('heading', { name: '从应用市场移除' }).waitFor()
  assert.ok(await removeDialog.getByLabel('保留应用数据').isChecked())
  assert.equal(await removeDialog.getByLabel('保留应用文件').count(), 0)
  await removeDialog.getByText(/将同时卸载/).waitFor()
  await shot('market-remove')
  await removeDialog.getByRole('button', { name: '取消' }).click()
  assert.ok(!reopened.isClosed())
  await cardAction('我的便签', '移除').click()
  await removeDialog.getByRole('button', { name: '确认移除' }).click()
  await marketCard('我的便签').waitFor({ state: 'detached' })
  await page.locator('[aria-label=关闭我的便签]').waitFor({ state: 'detached' })
  await page.locator('.appList').getByText('我的便签').waitFor({ state: 'detached' })
  assert.ok(reopened.isClosed())
  await upload(sample)
  await cardAction('我的便签', '安装').click()
  await click('.modal .primary')
  const restored = await openAppView('我的便签')
  await restored.locator('textarea:enabled').waitFor()
  assert.equal(await restored.getByLabel('便签内容').inputValue(), '本地上传测试')
  await click('[aria-label=关闭我的便签]')
  await go('应用市场')
  await cardAction('我的便签', '卸载').click()
  await removeDialog.getByRole('button', { name: '确认卸载', exact: true }).click()
  await cardAction('我的便签', '安装').waitFor()
  const scriptId = await marketCard('我的便签').evaluate((el) => el.closest('[data-app]').dataset.app)
  await cardAction('我的便签', '移除').click()
  await removeDialog.getByLabel('保留应用数据').uncheck()
  await removeDialog.getByRole('button', { name: '确认移除并删除数据' }).click()
  await marketCard('我的便签').waitFor({ state: 'detached' })
  assert.ok(!existsSync(join(root, '.awh', 'data', 'local-' + scriptId)))
  assert.ok(existsSync(sample))
  const packageDir = join(root, 'my-notes')
  mkdirSync(packageDir)
  writeFileSync(join(packageDir, 'manifest.json'), guideManifest)
  writeFileSync(join(packageDir, 'main.js'), guideScript)
  await upload(join(packageDir, 'manifest.json'))
  await cardAction('我的便签', '安装').waitFor()
  assert.ok(existsSync(join(root, '.awh', 'apps', 'my-notes', 'main.js')))
  const timerDir = join(root, 'test-clock')
  mkdirSync(timerDir)
  writeFileSync(join(timerDir, 'manifest.json'), JSON.stringify({
    id: 'test-clock', name: '组件时钟', version: '1.0.0', apiVersion: 1, entry: 'main.js',
    permissions: [], widget: { type: 'countdown', size: 'medium', previewSeconds: 120 },
  }))
  writeFileSync(join(timerDir, 'main.js'), `
    const state = { label: '测试', detail: '同步', remaining: 90000, end: 0, status: 'idle' }
    window.awh.listen(({ type, payload }) => {
      if (type !== 'countdown') return
      if (payload === 'start') Object.assign(state, { status: 'running', end: Date.now() + state.remaining })
      if (payload === 'pause') Object.assign(state, { status: 'paused', end: 0, remaining: 60000 })
      if (payload === 'reset') Object.assign(state, { status: 'idle', end: 0, remaining: 90000 })
      window.awh.request('countdown', state)
    })
    window.awh.ready()
  `)
  await upload(join(timerDir, 'manifest.json'))
  await cardAction('组件时钟', '安装').click()
  await click('.modal .primary')
  await page.locator('.appList').getByText('组件时钟').waitFor()
  await go('组件台')
  await addWidgets.click()
  const timerOption = widgetPicker.locator('.option').filter({ hasText: '组件时钟' })
  await timerOption.getByText('02:00').waitFor()
  await timerOption.getByRole('checkbox').check()
  await widgetPicker.getByRole('button', { name: '添加', exact: true }).click()
  const timer = page.locator('[data-widget="app:test-clock"]')
  const control = name => timer.getByRole('button', { name, exact: true }).press('Enter')
  await timer.getByText('01:30').waitFor()
  await control('开始')
  await control('暂停')
  await timer.getByText('01:00').waitFor()
  await control('继续')
  await timer.getByRole('button', { name: '暂停' }).waitFor()
  await control('重置')
  await control('确认重置')
  await timer.getByText('01:30').waitFor()
  assert.equal(await page.getByLabel('关闭组件时钟').count(), 0)
  console.log('PASS workspace lifecycle')
} catch (e) {
  console.log(e)
  if (page && !page.isClosed()) {
    await shot('error')
    console.log((await page.locator('body').innerText()).slice(-280))
  }
  process.exitCode = 1
} finally {
  await app?.close()
}
