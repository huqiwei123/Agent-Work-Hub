import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function verifySplit(app, host, third) {
  const tabs = host.locator('header .tab')
  const tab = name => host.locator('header .tab-member').filter({ hasText: name })
  const count = await tabs.count()
  async function checkGroup(first, second) {
    assert.equal(await tabs.count(), count - 1)
    const group = tabs.filter({ hasText: first })
    assert.deepEqual(await group.locator('.cut').allTextContents(), [first, second])
    assert.equal(await group.getByLabel('关闭分屏标签页').count(), 1)
    assert.equal(await group.locator('.tab-member').last().evaluate(el => getComputedStyle(el, '::before').width), '1px')
  }
  const area = host.locator('.app-view')
  const handle = host.getByRole('separator', { name: '调整分屏比例' })
  async function visible(count) {
    for (let i = 0; i < 100; i++) {
      const panes = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children
        .filter(v => v.getVisible() && v.webContents?.getURL() === 'awh://app/')
        .map(v => ({ id: v.webContents.id, ...v.getBounds() })))
      assert.ok(panes.length <= 2)
      if (panes.length === count) return panes
      await delay(25)
    }
    throw Error('可见应用数不符 ' + count)
  }
  async function drop(name, u, v, cancel = false, native = false) {
    const box = await area.boundingBox()
    const point = { x: box.x + box.width * u, y: box.y + box.height * v }
    // Playwright's host.mouse normally bypasses the app and preview WebContentsViews.
    const send = type => app.evaluate(({ BrowserWindow }, { type, point }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const zoom = win.webContents.getZoomFactor()
      const x = Math.round(point.x * zoom), y = Math.round(point.y * zoom)
      const view = win.contentView.children.findLast(v => {
        const r = v.getBounds()
        return v.getVisible() && x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
      })
      const rect = view.getBounds()
      view.webContents.sendInputEvent({ type, button: 'left', x: x - rect.x, y: y - rect.y,
        modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] })
    }, { type, point })
    await tab(name).locator(native ? '.cut' : '.app-icon').hover()
    await host.mouse.down()
    if (native) await send('mouseMove')
    else await host.mouse.move(point.x, point.y, { steps: 8 })
    await host.locator('header .pulling').waitFor()
    assert.equal(await tab(name).evaluate(el => getComputedStyle(el.closest('.tab'), '::after').content), 'none')
    const preview = () => app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const frame = win.contentView.children.at(-1)
      if (!frame?.getVisible() || !frame.webContents.getURL().startsWith('data:text/html,')) return
      const { x, y, width, height } = frame.getBounds()
      const zoom = win.webContents.getZoomFactor()
      return { x: x / zoom, y: y / zoom, width: width / zoom, height: height / zoom }
    })
    let frame
    for (let i = 0; i < 80 && !(frame = await preview()); i++) await delay(25)
    assert.ok(frame)
    const cx = (frame.x + frame.width / 2 - box.x) / box.width
    const cy = (frame.y + frame.height / 2 - box.y) / box.height
    assert.ok(u === 0.5 ? Math.abs(cx - 0.5) < 0.01 : (u - 0.5) * (cx - 0.5) > 0)
    assert.ok(v === 0.5 ? Math.abs(cy - 0.5) < 0.01 : (v - 0.5) * (cy - 0.5) > 0)
    if (cancel) {
      await host.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      assert.ok(!await preview())
      await host.mouse.move(box.x + box.width * u, box.y + box.height * v)
      assert.ok(await preview())
      await host.keyboard.press('Escape')
    }
    if (native) {
      await send('mouseUp')
      await handle.waitFor()
    }
    await host.mouse.up()
    assert.ok(!await preview())
  }
  async function resize(dx, dy) {
    const box = await handle.boundingBox()
    await handle.hover()
    await host.mouse.down()
    await host.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 })
    await host.mouse.up()
    await host.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
  }
  // Dragging the active tab to an edge must neither preview another tab nor detach.
  await tab('工作规划').locator('[aria-current]').waitFor()
  const [plan] = await visible(1)
  const box = await area.boundingBox()
  const viewCount = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length)
  const before = await viewCount()
  await tab('工作规划').locator('.cut').hover()
  await host.mouse.down()
  await host.mouse.move(box.x + box.width * 0.95, box.y + box.height / 2, { steps: 8 })
  assert.equal(await viewCount(), before)
  await host.mouse.up()
  await host.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
  assert.equal(await handle.count(), 0)
  assert.equal(await tabs.count(), count)
  assert.equal((await visible(1))[0].id, plan.id)
  await drop('习惯打卡', 0.95, 0.5, true)
  assert.equal(await handle.count(), 0)
  await drop('习惯打卡', 0.95, 0.5, false, true)
  await handle.waitFor()
  await checkGroup('工作规划', '习惯打卡')
  await tab(third).click()
  await checkGroup('工作规划', '习惯打卡')
  await tab('习惯打卡').click()
  await handle.waitFor()
  const [left, right] = (await visible(2)).sort((a, b) => a.x - b.x)
  assert.equal(left.id, plan.id)
  assert.ok(left.x + left.width < right.x && left.y === right.y)
  await resize(75, 0)
  const wider = (await visible(2)).find(p => p.id === plan.id)
  assert.ok(wider.width > left.width + 40)
  await handle.dblclick()
  assert.equal(await handle.getAttribute('aria-valuenow'), '50')
  await app.evaluate(({ webContents }, id) => {
    for (const type of ['mouseDown', 'mouseUp'])
      webContents.fromId(id).sendInputEvent({ type, button: 'left', clickCount: 1, x: 4, y: 4 })
  }, plan.id)
  await tab('工作规划').locator('[aria-current]').waitFor()
  const drawer = host.locator('#right-sidebar')
  if (!await drawer.isVisible()) await host.getByTitle('展开右侧栏').click()
  await drawer.getByRole('tab', { name: '日程管家' }).click()
  const agents = drawer.getByRole('group', { name: '选择分屏智能体' })
  const input = drawer.getByLabel('输入消息', { exact: true })
  assert.deepEqual(await agents.getByRole('button').allTextContents(), ['日程管家', '习惯教练'])
  const icons = await agents.locator('.assistant-badge svg').evaluateAll(items => items.map(el => el.innerHTML))
  assert.equal(new Set(icons).size, 2)
  await input.fill('安排日程草稿')
  const sidebarHandle = drawer.getByRole('separator', { name: '调整右侧栏宽度' })
  await sidebarHandle.press('End')
  const sidebarWidth = (await drawer.boundingBox()).width
  const workWidth = await host.locator('.work').evaluate(el => el.clientWidth)
  assert.equal(await sidebarHandle.getAttribute('aria-valuemin'), '480')
  assert.equal(sidebarWidth, Math.max(480, Math.min(640, Math.floor(workWidth / 2))))
  await agents.getByRole('button', { name: '习惯教练' }).click()
  await tab('习惯打卡').locator('[aria-current]').waitFor()
  assert.equal((await drawer.boundingBox()).width, sidebarWidth)
  await sidebarHandle.dblclick()
  assert.equal(await drawer.getByRole('tab', { name: '习惯教练' }).locator('svg').innerHTML(), icons[1])
  assert.notEqual(await input.inputValue(), '安排日程草稿')
  await input.fill('/新建习惯')
  await drawer.getByRole('option').filter({ hasText: '/新建习惯' }).waitFor()
  await input.press('Escape')
  await input.fill('习惯草稿')
  await agents.getByRole('button', { name: '日程管家' }).click()
  assert.equal(await input.inputValue(), '安排日程草稿')
  await agents.getByRole('button', { name: '习惯教练' }).click()
  assert.equal(await input.inputValue(), '习惯草稿')
  await agents.getByRole('button', { name: '日程管家' }).click()
  assert.equal((await visible(2)).find(p => p.id === plan.id).x, left.x)
  await tab('习惯打卡').click()
  await drop('工作规划', 0.5, 0.05)
  await host.locator('[data-split="y"]').waitFor()
  await checkGroup('工作规划', '习惯打卡')
  const [top, bottom] = (await visible(2)).sort((a, b) => a.y - b.y)
  assert.equal(top.id, plan.id)
  assert.equal(bottom.id, right.id)
  assert.ok(top.y + top.height < bottom.y && top.x === bottom.x)
  await resize(0, -60)
  assert.ok((await visible(2)).find(p => p.id === plan.id).height < top.height - 30)
  await drop(third, 0.5, 0.05)
  await tab(third).locator('[aria-current]').waitFor()
  await checkGroup(third, '工作规划')
  const replaced = await visible(2)
  assert.ok(replaced.some(p => p.id === plan.id) && !replaced.some(p => p.id === right.id))
  await tab('工作规划').click()
  assert.equal(await agents.count(), 0)
  await host.getByTitle('退出分屏', { exact: true }).click()
  assert.equal(await tabs.count(), count)
  assert.equal((await visible(1))[0].id, plan.id)
  await drop('习惯打卡', 0.05, 0.5)
  await checkGroup('习惯打卡', '工作规划')
  assert.equal((await visible(2)).sort((a, b) => a.x - b.x)[0].id, right.id)
}
