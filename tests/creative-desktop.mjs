import { _electron as electron } from 'playwright-core'
import { ledgerSample } from '../tests/ledger-sample.mjs'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/suite-'))
writeFileSync(join(root, 'workspace.txt'), root)
const names = { ideas: '灵感收集', reader: '信息订阅', whiteboard: '灵感白板', projects: '项目管理', devtools: '开发工具箱', ledger: '个人记账' }
const errors = []
let app, page, view, current
const button = (name, scope = view) => scope.getByRole('button', { name, exact: true })
const click = (name, scope) => button(name, scope).click()
const title = (name) => view.getByTitle(name, { exact: true })
const label = (name) => view.getByLabel(name, { exact: true })
const el = selector => view.locator(selector)
const resize = (w, h) => app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [w, h])
const theme = dark => page.evaluate(v => window.desktop.call('theme', v ? 'dark' : 'light', v, true), dark)
async function start() {
  app = await electron.launch({
    executablePath: process.env.AWH_EXE || createRequire(import.meta.url)('electron'), args: process.env.AWH_EXE ? [] : ['.'],
    env: { ...process.env, AWH_TEST_ROOT: root }, timeout: 20000,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  await resize(1440, 932)
  await page.waitForSelector('.hero')
  await theme(false)
}
async function open(id) {
  current = id
  const [child] = await Promise.all([
    app.context().waitForEvent('page', { timeout: 6000 }), page.locator('.sidebar').getByTitle(names[id], { exact: true }).click(),
  ])
  view = child
  view.setDefaultTimeout(5000)
  view.on('pageerror', e => errors.push(id + ' ' + String(e)))
  view.on('console', msg => { if (msg.type() === 'error') errors.push(id + ' ' + msg.text()) })
  await el('html[data-desk="' + id + '"] ' + (id === 'whiteboard' ? '.board' : '.desk-wrap')).waitFor()
  assert.equal(await page.locator('header [aria-controls="right-sidebar"]').count(), 0)
}
async function shot(suffix) {
  await el('.desk-toast:popover-open').waitFor({ state: 'hidden', timeout: 6000 })
  await view.waitForTimeout(330)
  await view.screenshot({ path: 'test-results/creative-' + current + '-' + suffix + '.png', scale: 'css' })
  assert.equal(await el('.save-warning').count(), 0)
}
async function layout() {
  await shot('light')
  await theme(true)
  await el('html[data-awh-theme="dark"]').waitFor()
  await shot('dark')
  await resize(976, 680)
  await view.waitForFunction(() => innerWidth < 790)
  await shot('compact')
  assert.ok(await view.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await resize(1440, 932)
  await theme(false)
  await view.waitForFunction(() => innerWidth > 790)
  assert.deepEqual(errors, [])
}
async function choose(control, file) {
  const [dialog] = await Promise.all([view.waitForEvent('filechooser'), control.click()])
  await dialog.setFiles(file)
}
async function saveAs(control, file) {
  const path = join(root, file)
  await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }) }, path)
  await control.click()
  const until = Date.now() + 15000
  while (!existsSync(path) && Date.now() < until) await view.waitForTimeout(45)
  await el('.desk-toast').filter({ hasText: '已导出' }).waitFor()
  assert.ok(existsSync(path), '导出 ' + file)
  return path
}
function date(n = 0) {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(v => String(v).padStart(2, '0')).join('-')
}
async function drag(x, y, x2, y2) {
  await view.mouse.move(x, y)
  await view.mouse.down()
  await view.mouse.move(x2, y2, { steps: 14 })
  await view.mouse.up()
}

async function ideas() {
  await open('ideas')
  await title('新建收藏夹').click()
  await view.getByPlaceholder('收藏夹名称').fill('产品研究')
  await click('保存')
  for (const [kind, name, text, tags] of [
    ['文字', '把常用操作变成快捷入口', '一键记录，之后再整理。支持从侧栏直接拖入首页。', '体验 交互'],
    ['代码', '让时间与系统语言一致', "new Intl.DateTimeFormat('zh-CN', {\n  dateStyle: 'long'\n}).format(Date.now())", '开发'],
    ['链接', 'Vue 组件设计手册', '先明确组件的输入和事件，再开始写视图。', '开发 设计'],
    ['图片', '首页主视觉', '用纸飞机和山脉表现探索感。', '设计 视觉'],
  ]) {
    await click('收集灵感', el('.desk-bar'))
    const modal = el('dialog')
    await click(kind, modal)
    if (kind === '图片') {
      await choose(modal.locator('.choose'), resolve('apps/reader/cover.webp'))
      await modal.locator('img').evaluate(img => img.decode())
    }
    if (kind === '链接') await label('网页链接').fill('https://cn.vuejs.org/guide/')
    await label('标题').fill(name)
    await label('内容').fill(text)
    await label('标签').fill(tags)
    if (kind === '文字') await modal.getByTitle('收藏').click()
    if (kind === '代码') await click('卡片颜色 3')
    await click('收集')
    await modal.waitFor({ state: 'hidden' })
  }
  assert.equal(await el('.idea').count(), 4)
  const search = el('input[type=search]')
  await search.fill('设计')
  assert.equal(await el('.idea').count(), 2)
  await search.clear()
  await el('.idea').filter({ hasText: '让时间' }).click()
  await title('移至最近删除').click()
  await el('.rail-link').filter({ hasText: '最近删除' }).click()
  await title('恢复').click()
  await el('.rail-link').filter({ hasText: '全部灵感' }).click()
  assert.equal(await el('.idea').count(), 4)
  await layout()
  await el('.rail-link').filter({ hasText: '视觉' }).click()
  await title('编辑标签').click()
  await label('标签名称').fill('设计')
  await click('合并标签')
  assert.equal(await el('.idea').count(), 2)
  assert.equal(await el('.rail-link').filter({hasText:'视觉'}).count(), 0)
  await el('.rail-link').filter({hasText:'全部灵感'}).click()
  await el('.thumbnail img').first().click()
  await title('查看大图').click()
  await title('放大').click()
  const image = await saveAs(title('保存图片'), 'image.webp')
  assert.equal(readFileSync(image).subarray(8, 12).toString(), 'WEBP')
  await view.keyboard.press('Escape')
  await click('取消')
  const file = await saveAs(button('备份灵感'), 'ideas.json')
  const library = JSON.parse(readFileSync(file, 'utf8'))
  assert.match(library.items.find(i => i.kind === '图片').image, /^data:image\/webp;base64,/)
  await choose(button('导入书签或备份'), file)
  await el('.desk-toast').filter({ hasText: '已跳过重复项' }).waitFor()
  assert.equal(await el('.idea').count(), 4)
}

async function readFirstStory() {
  const image = 'data:image/webp;base64,' + readFileSync('apps/reader/cover.webp').toString('base64')
  await app.evaluate(({ BrowserWindow }, image) => {
    const reader = BrowserWindow.getAllWindows()[0].contentView.children.find(v => v.getVisible())
    reader.webContents.ipc.handleOnce('builtin', (_, action, url) => {
      if (action !== 'picture' || url !== 'https://example.org/cover.png') throw Error('配图请求不匹配')
      return image
    })
  }, image)
  await el('.story').first().click()
  await el('.article-text .photo img').evaluate(img => img.decode())
  assert.equal(await el('dialog[open]').count(), 0)
}

async function waitForReadingMode(fullscreen) {
  const until = Date.now() + 5000
  while (Date.now() < until) {
    if (await app.evaluate(({ BrowserWindow }, expected) => {
      const win = BrowserWindow.getAllWindows()[0]
      const rect = win.contentView.children.find(v => v.getVisible()).getBounds()
      const [width, height] = win.getContentSize()
      const fillsWindow = !rect.x && !rect.y && rect.width === width && rect.height === height
      const isFullscreen = win.isFullScreen() || (process.platform === 'darwin' && win.isSimpleFullScreen())
      return isFullscreen === expected && fillsWindow === expected
    }, fullscreen)) return
    await view.waitForTimeout(50)
  }
  assert.fail(fullscreen ? '未进入全屏阅读' : '未恢复工作台布局')
}

async function reader() {
  await open('reader')
  await click('添加订阅', el('.desk-nav'))
  await label('订阅地址').fill('https://127.0.0.1/feed')
  await click('订阅')
  await el('dialog').getByText(/HTTPS|地址|公网/).last().waitFor()
  await click('本地内容')
  const stories = ['如何给自己的工作台做减法', '写给未来自己的开发笔记', '一个人的产品发布清单', '从模糊想法到第一张草图']
  const xml = '<rss version="2.0"><channel><title>独立开发周刊</title>' + stories.map((name, n) =>
    '<item><title>' + name + '</title><guid>' + n + '</guid><link>https://example.org/' + n + '</link>' +
    '<pubDate>' + new Date(Date.now() - n * 86400000).toUTCString() + '</pubDate>' +
    '<description><![CDATA[<p>从一张白纸开始，记下最近一周你重复做过三次以上的事。</p><h2>先观察，再重排</h2>' +
    '<p>把相同场景用到的东西放在一起。写作时只打开素材和文档，整理时再分配标签。</p>' +
    '<p>参照<a href="/more">下一篇</a>，再看<a href="javascript:void(0)">提示</a>。</p>' +
    '<img src="https://example.org/cover.png" alt="示例"><script>window.forbidden = true</script><blockquote>每次只做一个改变，给自己几天时间去判断。</blockquote>]]></description></item>'
  ).join('') + '</channel></rss>'
  await el('dialog textarea').fill(xml)
  await el('dialog input[list]').fill('技术与产品')
  await click('订阅')
  await readFirstStory()
  assert.equal(await el('.story').count(), 4)
  await el('article').getByText('先观察，再重排').waitFor()
  assert.equal(await view.evaluate(() => window.forbidden), undefined)
  assert.equal(await el('.article-text a').count(), 1)
  assert.equal(await el('.article-text a').getAttribute('href'), 'https://example.org/more')
  await title('全屏阅读').click()
  await waitForReadingMode(true)
  await title('退出全屏').waitFor()
  assert.equal(await el('.desk-nav:visible, .desk-bar:visible, .feed-list:visible').count(), 0)
  assert.ok(await el('.reading').evaluate(el => el.clientWidth === innerWidth && el.clientHeight === innerHeight))
  await el('.article-text .photo img').click()
  await el('dialog .viewport img').evaluate(img => img.decode())
  await view.keyboard.press('Escape')
  await title('退出全屏').click()
  await waitForReadingMode(false)
  await el('.feed-list').waitFor()
  await title('全屏阅读').click()
  await waitForReadingMode(true)
  await view.keyboard.press('Escape')
  await waitForReadingMode(false)
  await title('全屏阅读').waitFor()
  assert.equal(await el('article h1').innerText(), stories[0])
  await el('.article-text .photo img').evaluate(img => img.decode())
  await el('.article-text p').first().evaluate(p => {
    const range = document.createRange()
    range.selectNodeContents(p)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
  })
  await click('划线摘录')
  await el('.article-text .marked').waitFor()
  await title('收藏 (S)').click()
  await title('稍后阅读 (L)').click()
  await title('批注').click()
  await el('dialog textarea').fill('周五复盘时试试，先整理快捷入口。')
  await click('保存')
  await el('.annotation').waitFor()
  await layout()
  const file = await saveAs(title('导出 Markdown'), 'story.md')
  const markdown = readFileSync(file, 'utf8')
  assert.match(markdown, /如何给自己的工作台做减法/)
  assert.doesNotMatch(markdown, /forbidden/)
  assert.match(markdown, /## 划线摘录/)
  await el('.rail-label button').filter({hasText:'技术与产品'}).click()
  assert.equal(await el('.story').count(), 4)
  await title('阅读设置').click()
  const notes = await saveAs(button('导出批注与摘录'), 'notes.md')
  assert.match(readFileSync(notes, 'utf8'), /独立开发周刊[\s\S]*从一张白纸[\s\S]*周五复盘/)
  await view.keyboard.press('Escape')
  const opml = join(root, 'import.opml')
  writeFileSync(opml, '<opml><body><outline text="设计"><outline xmlUrl="https://example.org/rss" text="周刊"/><outline xmlUrl="https://example.org/rss"/><outline xmlUrl="http://localhost/rss"/></outline></body></opml>')
  await click('添加订阅', el('.desk-nav'))
  await choose(button('导入文件'), opml)
  await click('导入 1 个源')
  await title('阅读设置').click()
  const file2 = await saveAs(button('导出 OPML'), 'export.opml')
  assert.match(readFileSync(file2, 'utf8'), /设计.*example.org\/rss/)
  await view.keyboard.press('Escape')
}

async function whiteboard() {
  await open('whiteboard')
  const tools = el('.toolbelt')
  const nodes = el('[data-node]')
  await title('重命名').click()
  await label('白板名称').fill('产品创意地图')
  await click('保存')
  for (const [x, name] of [[240, '收集\n灵感与素材'], [530, '归类\n形成方案'], [820, '验证\n用户反馈']]) {
    await click('便签', tools)
    await view.mouse.click(x, 210)
    await label('白板文字').fill(name)
    await label('白板文字').press('Control+Enter')
  }
  for (const x of [240, 530]) {
    await click('箭头', tools)
    await drag(x, 210, x + 290, 210)
  }
  assert.equal(await nodes.count(), 5)
  await drag(240, 210, 262, 246)
  await title('撤销').click()
  await title('重做').click()
  await choose(title('插入图片'), resolve('apps/ideas/cover.webp'))
  await el('.canvas image').waitFor()
  await drag(605, 436, 537, 528)
  await view.mouse.click(140, 625)
  await title('适合窗口 (0)').click()
  await layout()
  for (const format of ['JSON', 'SVG', 'PNG']) {
    await title('导出白板').click()
    const path = await saveAs(el('dialog .rail-link').filter({ hasText: format }), 'drawing.' + format.toLowerCase())
    await el('dialog').waitFor({ state: 'hidden' })
    const raw = readFileSync(path)
    if (format === 'JSON') {
      const elements = JSON.parse(raw).board.elements
      assert.equal(elements.filter(i => i.from && i.to).length, 2)
      assert.ok(elements.find(i => i.text.includes('素材')))
    }
    if (format === 'SVG') {
      assert.match(raw.toString(), /data:image\/webp;base64,/)
      assert.doesNotMatch(raw.toString(), /awh:\/\//)
    }
    if (format === 'PNG') assert.equal(raw.subarray(1,4).toString(), 'PNG')
  }
  await title('管理白板').click()
  await choose(button('导入白板'), join(root, 'drawing.json'))
  await el('dialog').waitFor({ state: 'hidden' })
  assert.equal(await nodes.count(), 6)
  await title('白板模板').click()
  await click('思维导图')
  await click('创建')
  assert.ok((await nodes.count()) > 6)
  await view.mouse.move(100, 115)
  await view.mouse.down()
  await view.mouse.move(860, 625, { steps: 10 })
  assert.ok(await el('.canvas rect[fill="var(--tint)"]').evaluate(n => n.getBoundingClientRect().width > 100))
  await view.mouse.up()
  await view.keyboard.press('Control+a')
  await title('手绘描边').click()
  await view.keyboard.press('Escape')
  assert.ok(await el('[data-node] path:not([data-hit])').count() > 5)
  await title('小地图').click()
  assert.ok(await el('.minimap rect').last().evaluate(n => n.getBoundingClientRect().width > 0))
  await title('智能对齐与网格吸附').click()
  await shot('mindmap')
  await title('管理白板').click()
  await el('.board-row .grow').filter({ hasText: '产品创意地图' }).first().click()
}

async function projects() {
  await open('projects')
  for (const [name, stage, priority, owner, tags, offset] of [
    ['梳理信息架构', '已完成', '高', '小林', '产品', -4],
    ['白板快捷键和吸附', '进行中', '高', '阿青', '交互 开发', 0],
    ['整理读者反馈', '待处理', '中', '小林', '产品 用户调研', 5],
    ['首次体验引导', '待处理', '低', '阿青', '设计', 2],
    ['完善导入样例', '待确认', '中', '小余', '文档', -1],
  ]) {
    await click('新建任务')
    await label('任务标题').fill(name)
    const selects = el('dialog select')
    await selects.nth(0).selectOption({ label: stage })
    await selects.nth(1).selectOption({ label: priority })
    await label('开始日期').fill(date(offset))
    await label('截止日期').fill(date(offset + 3))
    await view.getByPlaceholder('未分配').fill(owner)
    await label('标签').fill(tags)
    if (offset === 0) {
      await el('dialog .panels button').filter({ hasText: '检查清单' }).click()
      for (const item of ['绘制光标', '边界对齐']) {
        await view.getByPlaceholder('添加检查项').fill(item)
        await click('添加')
      }
      await label('完成 绘制光标').check()
      await el('dialog .panels button').filter({ hasText: '前置任务' }).click()
      await el('dialog select[aria-label="前置任务"]').selectOption({ index: 1 })
      await click('添加')
      await el('dialog .panels button').filter({ hasText: '讨论' }).click()
      await view.getByPlaceholder('记录讨论与决定…').fill('对齐参考线只在拖动时显示')
    }
    await click('创建任务')
    await el('dialog').waitFor({ state: 'hidden' })
  }
  assert.equal(await el('.task-card').count(), 5)
  const card = el('.task-card').filter({ hasText: '首次体验' })
  const target = el('[data-column="进行中"]')
  await card.dragTo(target.locator('.lane-add'))
  await target.locator('.task-card').filter({ hasText: '首次体验' }).waitFor()
  await layout()
  await click('列表')
  assert.equal(await el('.table-line').count(), 5)
  await click('时间线')
  assert.equal(await el('.dependencies path').count(), 1)
  const bar = label('调整 白板快捷键和吸附')
  const b = await bar.boundingBox()
  const old = await bar.getAttribute('title')
  await drag(b.x + b.width / 2, b.y + 14, b.x + b.width / 2 + 74, b.y + 14)
  assert.notEqual(await bar.getAttribute('title'), old)
  await shot('timeline')
  await click('概览')
  await el('.statistics').waitFor()
  await shot('overview')
  await click('看板')
  assert.match(readFileSync(await saveAs(title('导出筛选结果 CSV'), 'projects.csv'), 'utf8'), /白板快捷键和吸附/)
  await click('备份与导入')
  const backup = await saveAs(el('dialog .rail-link').first(), 'projects.json')
  await choose(el('dialog .rail-link').last(), backup)
  await click('导入为新项目')
  await el('.desk-stage h1').filter({hasText:'我的项目 副本'}).waitFor()
  assert.equal(await el('.task-card').count(), 5)
  await el('.project-link').first().click()
}

async function devtools() {
  await open('devtools')
  const pick = async name => {
    if (await title('返回工具列表').isVisible()) await title('返回工具列表').click()
    await el('.tool-pick').getByText(name, { exact: true }).click()
  }
  const data = '{"title":"本地草稿","items":[{"name":"可选项","done":false}],"order":2}'
  assert.ok((await el('.tool-card').count()) >= 30)
  await el('.sensing textarea').fill(data)
  await click('JSON 格式化', el('.sensing'))
  assert.deepEqual(JSON.parse(await label('输出').inputValue()), JSON.parse(data))
  await title('固定到常用').click()
  await click('树形视图')
  await el('.tree').getByText(/本地草稿/).waitFor()
  await shot('json')
  await label('输入').fill('{"id": 91000000000000000001}')
  await el('.tree').getByText('91000000000000000001').waitFor()
  await click('压缩')
  assert.equal(await label('输出').inputValue(), '{"id":91000000000000000001}')
  await pick('XML 格式化')
  await click('示例')
  assert.match(await label('输出').inputValue(), /<name>信息订阅/)
  await pick('SQL 格式化')
  await click('示例')
  assert.match(await label('输出').inputValue(), /WHERE/)
  await pick('Cron 表达式')
  await click('示例')
  assert.match(await label('输出').inputValue(), /09:00/)
  await pick('正则表达式')
  await click('示例')
  await el('.preview-text mark').last().waitFor()
  assert.equal(await el('.preview-text mark').count(), 3)
  await shot('regex')
  await click('捕获组')
  assert.equal(await el('.groups section').count(), 3)
  await click('替换')
  assert.match(await label('替换预览').inputValue(), /#42/)
  await label('正则表达式').fill('(')
  await el('.tool-error').waitFor()
  await pick('Base64')
  await label('输入').fill('中文 🌿')
  assert.equal(await label('输出').inputValue(), Buffer.from('中文 🌿').toString('base64'))
  await title('交换输入和输出').click()
  assert.equal(await label('输出').inputValue(), '中文 🌿')
  await pick('文本对比')
  await click('示例')
  assert.ok(await el('.comparison pre .added').count())
  await shot('diff')
  await pick('Markdown 预览')
  await label('原文').fill('# 用例\n\n<img src=x onerror=alert(1)>')
  assert.equal(await el('.md h1').textContent(), '用例')
  assert.equal(await el('.md img').count(), 0)
  await pick('文件与文本校验')
  await el('.tool-work textarea').fill('abc')
  await el('code').filter({ hasText: 'ba7816bf8f01cfea414140de5dae2223' }).waitFor()
  await pick('二维码生成')
  await label('二维码内容').fill('https://example.org/whiteboard/')
  await el('.preview img').evaluate(img => img.decode())
  const png = await saveAs(button('保存 PNG'), 'code.png')
  assert.equal(readFileSync(png).subarray(1,4).toString(), 'PNG')
  await pick('图片压缩与转换')
  await choose(button('打开图片'), resolve('apps/ideas/cover.webp'))
  await el('.preview img').evaluate(img => img.decode())
  await shot('image')
  await title('返回工具列表').click()
  await el('.sensing textarea').clear()
  await el('.tool-home').evaluate(node => node.scrollTo(0,0))
  await layout()
  assert.ok(!JSON.stringify(await view.evaluate(() => window.awh.read())).includes('本地草稿'))
  assert.match(await view.evaluate(() => window.awh.builtin('source', 'https://example.org/').catch(e => e.message)), /无权/)
}

async function ledger() {
  await open('ledger')
  await title('新建账户').click()
  await label('账户名称').fill('储蓄卡')
  await label('初始余额').fill('6000')
  await click('保存')
  await click('收支流水')
  for (const [kind, amount, tag, shop] of [
    ['收入','3200.00','兼职','设计稿费'], ['支出','56.24','餐饮','晨光咖啡'],
    ['支出','43.76','交通','地铁出行'], ['转账','800','',''], ['支出','120.00','购物','便利店'],
  ]) {
    await click('记一笔', el('.desk-bar'))
    const modal = el('dialog')
    await click(kind, modal)
    await label('金额').fill(amount)
    if (tag) {
      await click(tag, modal)
      await modal.getByPlaceholder('名称', { exact: true }).fill(shop)
    }
    if (shop === '晨光咖啡') await modal.locator('select').last().selectOption({ label: '每月' })
    if (shop === '便利店') {
      await click('分摊到多个分类')
      const parts = label('分摊金额')
      await parts.first().fill('100')
      await parts.last().fill('19.99')
      await click('保存')
      await modal.getByText(/分摊金额合计/).waitFor()
      await parts.last().fill('20')
    }
    await click('保存')
    await modal.waitFor({ state: 'hidden' })
  }
  assert.equal(await el('.entry-row').count(), 5)
  assert.match(await el('.totals').innerText(), /2,980\.00/)
  assert.match(await el('.net').innerText(), /8,980\.00/)
  await title('标记已核对').first().click()
  await layout()
  const wallet = name => el('.account-row .rail-link').filter({ hasText: name }).click()
  await wallet('现金')
  await title('账户对账').click()
  await label('全选未核对流水').check()
  await label('账单期末余额').fill('2180.01')
  assert.equal(await button('确认对账').isDisabled(), true)
  await label('账单期末余额').fill('2180.00')
  await shot('reconcile')
  await click('确认对账')
  assert.equal(await title('取消核对').count(), 5)
  await wallet('储蓄卡')
  assert.equal(await title('标记已核对').count(), 1)
  await title('账户对账').click()
  await label('全选未核对流水').check()
  await label('账单期末余额').fill('6800')
  await click('确认对账')
  await click('收支流水')
  assert.equal(await title('取消核对').count(), 5)
  const path = await saveAs(title('导出当前流水 CSV'), 'records.csv')
  await click('导入与导出')
  await choose(button('导入 CSV、XLSX 或恢复 JSON 备份'), path)
  await el('dialog').getByText(/5 笔疑似重复/).waitFor()
  assert.equal(await button('导入 0 笔').isDisabled(), true)
  await click('取消')
  await click('月度预算')
  await title('设置餐饮预算').click()
  await label('预算金额').fill('800.00')
  await click('保存')
  await el('.budget-line').filter({ hasText: '餐饮' }).getByText(/800\.00/).waitFor()
  await shot('budget')
  await click('统计报表')
  await el('.donut').getByText(/220\.00/).waitFor()
  await shot('reports')
  await click('导入与导出')
  const backup = await saveAs(button('备份整个账本 JSON'), 'book.json')
  const { book } = JSON.parse(readFileSync(backup, 'utf8'))
  assert.equal(book.schedules.length, 1)
  assert.equal(book.entries.length, 5)
  const workbook = join(root, '交易明细.xlsx')
  writeFileSync(workbook, ledgerSample(date()))
  await choose(button('导入 CSV、XLSX 或恢复 JSON 备份'), workbook)
  await el('dialog').getByText(/交易关闭/).waitFor()
  assert.equal(await label('工作表').inputValue(), '1')
  assert.equal(await button('导入 2 笔').isEnabled(), true)
  await label('导入第 3 笔').uncheck()
  await shot('import')
  await click('导入 1 笔')
  await el('.entry-row').filter({hasText:'文具店'}).waitFor()
  assert.equal(await el('.entry-row').count(), 6)
  assert.match(await el('.net').innerText(), /8,970\.02/)
  await click('导入与导出')
  await choose(button('导入 CSV、XLSX 或恢复 JSON 备份'), backup)
  await click('恢复备份')
  await el('dialog').waitFor({ state: 'hidden' })
  assert.equal(await el('.entry-row').count(), 5)
}

async function widgetFlow() {
  const ids = [...Object.keys(names), 'notebook']
  await page.evaluate(ids => window.desktop.call('widgets', ids.map((k, slot) => ({ id: 'app:' + k, slot }))), ids)
  await app.close()
  await start()
  const board = page.locator('.widget-grid')
  const tile = id => board.locator('[data-widget="app:' + id + '"]')
  async function showBoard() {
    await page.locator('.sidebar button').filter({ hasText: '组件台' }).first().click()
    await page.waitForFunction(n => document.querySelectorAll('.widget-grid .summary > :nth-child(2)').length === n, ids.length)
    assert.doesNotMatch(await board.innerText(), /近 7 天打开|无法读取组件/)
  }
  async function launch(id, control) {
    current = id
    const [child] = await Promise.all([app.context().waitForEvent('page', { timeout: 7000 }), control.click()])
    view = child
    view.setDefaultTimeout(6000)
  }
  await showBoard()
  await tile('whiteboard').locator('.canvas g').first().waitFor()
  await tile('ledger').getByText(/220\.00/).waitFor()
  await tile('projects').getByText(/已完成/).waitFor()
  const article = tile('reader').locator('.rows button').first()
  const headline = await article.locator('span').innerText()
  const task = tile('projects').locator('.rows button').first()
  const taskName = await task.locator('span').innerText()
  await page.mouse.move(30, 110)
  await page.waitForTimeout(350)
  await board.screenshot({ path: 'test-results/widgets-creative.png', scale: 'css' })
  await launch('reader', article)
  await el('article h1').filter({ hasText: headline }).waitFor()
  await showBoard()
  await launch('ideas', button('链接',tile('ideas')))
  await el('dialog[open] button[aria-pressed=true]').filter({ hasText: '链接' }).waitFor()
  await showBoard()
  await launch('projects', task)
  await label('任务标题').waitFor()
  assert.equal(await label('任务标题').inputValue(), taskName)
  await showBoard()
  await launch('whiteboard', button('新白板',tile('whiteboard')))
  await view.getByRole('dialog', { name: '新建白板' }).waitFor()
  await showBoard()
  await launch('devtools', tile('devtools').locator('.tool-grid button').first())
  await el('.desk-bar h1').waitFor()
  await showBoard()
  await launch('ledger', button('记收入',tile('ledger')))
  await label('金额').waitFor()
  assert.equal(await button('收入',el('dialog[open]')).getAttribute('aria-pressed'), 'true')
  await showBoard()
  await launch('notebook', button('每日笔记',tile('notebook')))
  await label('文档标题').waitFor()
  await el('.journal').waitFor()
  await showBoard()
  await tile('notebook').locator('.rows button').first().waitFor()
  await resize(980, 680)
  await page.waitForFunction(() => window.innerWidth <= 980)
  assert.deepEqual(await board.locator('.summary').evaluateAll(cards =>
    cards.filter(c => c.scrollHeight > c.clientHeight + 2 || c.scrollWidth > c.clientWidth + 2).map(c => c.ariaLabel)
  ), [])
}

try {
  await start()
  await ideas()
  await reader()
  await whiteboard()
  await projects()
  await devtools()
  await ledger()
  await app.close()
  await start()
  await open('ideas')
  await el('.thumbnail img').evaluate(img => img.decode())
  assert.equal(await el('.idea').count(), 4)
  await open('reader')
  await el('.rail-link').filter({ hasText: '有批注' }).click()
  assert.equal(await el('.story').count(), 1)
  await readFirstStory()
  assert.equal(await el('.article-text .marked').count(), 1)
  assert.match(await el('.annotation').innerText(), /周五复盘/)
  await open('whiteboard')
  assert.equal(await el('[data-node]').count(), 6)
  await el('.canvas image').waitFor()
  await open('projects')
  assert.equal(await el('[data-column="进行中"] .task-card').count(), 2)
  await open('devtools')
  await el('.desk-nav .rail-link').filter({ hasText: 'JSON 格式化' }).click()
  assert.equal(await label('输入').inputValue(), '')
  await open('ledger')
  assert.equal(await el('.entry-row').count(), 5)
  assert.equal(await title('取消核对').count(), 5)
  assert.match(await el('.net').innerText(), /8,980\.00/)
  await widgetFlow()
  assert.deepEqual(errors, [])
  console.log("六款内置应用桌面回归通过")
} catch (error) {
  console.log('失败', current, errors, root)
  if (view && !view.isClosed()) {
    console.log((await view.locator('body').innerText()).slice(-650))
    await view.screenshot({ path: 'test-results/creative-error.png', scale: 'css' }).catch(() => {})
  }
  if (page && !page.isClosed()) await page.screenshot({ path: 'test-results/creative-host-error.png', scale: 'css' }).catch(() => {})
  throw error
} finally {
  await app?.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 })
}
