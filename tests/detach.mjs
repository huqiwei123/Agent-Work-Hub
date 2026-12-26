import assert from 'node:assert/strict'

export async function detach(app, host, name) {
  const tab = host.locator('header .tab-member').filter({ hasText: name })
  const box = await tab.locator('.app-icon').boundingBox()
  const x = box.x + box.width / 2
  await host.mouse.move(x, box.y + box.height / 2)
  await host.mouse.down()
  const area = await host.locator('.app-view').boundingBox()
  await host.mouse.move(area.x + area.width / 2, area.y + area.height / 2, { steps: 8 })
  await host.mouse.up()
  await tab.waitFor({ state: 'detached' })
  const id = await app.evaluate(({ BaseWindow }, name) =>
    BaseWindow.getAllWindows().find(win => win.getTitle() === name)?.id, name)
  assert.ok(id, '没有创建独立窗口')
  return id
}

export async function dock(app, host, id, name) {
  await app.evaluate(({ BaseWindow }, id) => BaseWindow.fromId(id).close(), id)
  await host.locator('header .tab.live').filter({ hasText: name }).waitFor()
}
