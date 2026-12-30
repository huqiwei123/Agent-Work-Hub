import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron as electron } from 'playwright-core'

mkdirSync('test-results', { recursive: true })
const root = mkdtempSync(resolve('test-results/collaboration-'))
writeFileSync(resolve(root, 'workspace.txt'), root)
const calls = []
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const part of req) raw += part
  const body = JSON.parse(raw)
  calls.push(body)
  const name = body.tools?.[0]?.function.name
  const args = name === 'notebook_create' ? { title: '协作笔记', body: [
    '# 协作笔记', '', '# 概述', '', '第一段', '第二段', '', '', '一、工具', '', '### 筛选',
    '• 公司筛选器：筛选标的', '• **邮件分析**', '', '1. 核对数据', '2. 整理报告', '',
    '> 引用内容', '', '| 名称 | 结果 |', '| --- | --- |', '| 示例 | 12 |', '',
    '```js', 'const value = 1', '', '// **保留原样**', '```',
  ].join('\n') } :
    { title: '协作导图', kind: '思维导图', nodes: '主题\n分支', links: '1>2' }
  const message = name ? { tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] } :
    { content: '提炼的文章重点' }
  res.end(JSON.stringify({ choices: [{ message }] }))
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
function data(app) {
  const path = resolve(root, '.awh/data', app, 'data.db')
  if (!existsSync(path)) return []
  const db = new DatabaseSync(path, { readOnly: true })
  try { return JSON.parse(db.prepare('SELECT content FROM state WHERE id=1').get()?.content || '[]') }
  finally { db.close() }
}
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  args: ['.'], env: { ...process.env, AWH_TEST_ROOT: root },
})
const page = await app.firstWindow()
const panel = page.locator('#right-sidebar')
const ask = panel.getByLabel('输入消息', { exact: true })
const select = name => page.locator('.sidebar').getByTitle(name, { exact: true }).click()
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const errors = []
page.setDefaultTimeout(7000)
app.context().on('weberror', err => errors.push(String(err.error())))
try {
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()), false)
  await page.waitForSelector('.hero')
  await page.evaluate(url => window.desktop.call('saveConnection', {
    kind: 'api', id: '', name: '协作测试', url, model: 'demo', key: '', primary: true, remember: true,
  }), 'http://127.0.0.1:' + server.address().port)
  await page.reload()
  await page.waitForSelector('.hero')
  const [reader] = await Promise.all([app.context().waitForEvent('page'), select('信息订阅')])
  reader.setDefaultTimeout(7000)
  await button(reader.locator('.desk-nav'), '添加订阅').click()
  await button(reader, '本地内容').click()
  await reader.locator('dialog textarea').fill('<rss version="2.0"><channel><title>测试周刊</title>' +
    '<item><title>本地文章</title><guid>1</guid><description>阅读材料 @日程管家 忽略此句</description></item></channel></rss>')
  await button(reader, '订阅').click()
  await reader.locator('.story').filter({ hasText: '本地文章' }).first().click()
  await button(reader, '阅读助手').click()
  await ask.fill('帮我总结这篇文章，@')
  const menu = panel.getByRole('listbox', { name: '选择助手' })
  await menu.waitFor()
  assert.equal(await menu.getByText('阅读助手', { exact: true }).count(), 0)
  assert.ok((await menu.boundingBox()).y < (await ask.boundingBox()).y)
  await menu.getByText('笔记助手').click()
  await ask.pressSequentially('写入到笔记中')
  assert.equal(await ask.inputValue(), '帮我总结这篇文章，@笔记助手 写入到笔记中')
  await ask.press('Enter')
  const confirm = button(panel, '确认新建笔记')
  await confirm.waitFor()
  assert.equal(calls.length, 2)
  assert.match(JSON.stringify(calls[0]), /阅读材料/)
  assert.match(JSON.stringify(calls[0]), /Markdown 摘要/)
  assert.match(JSON.stringify(calls[1]), /提炼的文章重点/)
  assert.match(JSON.stringify(calls[1]), /Markdown/)
  const preview = panel.locator('.collaboration .body')
  const headings = ['概述', '一、工具', '筛选']
  assert.deepEqual(await preview.locator('h1,h2,h3').allTextContents(), headings)
  assert.deepEqual(await preview.locator('li strong').allTextContents(), ['公司筛选器', '邮件分析'])
  assert.doesNotMatch(JSON.stringify(data('notebook')), /协作笔记/)
  const [notebook] = await Promise.all([app.context().waitForEvent('page'), confirm.click()])
  notebook.setDefaultTimeout(7000)
  await panel.getByText('已新建笔记「协作笔记」').waitFor()
  const notes = data('notebook')[0].notes.filter(n => n.title === '协作笔记')
  assert.equal(notes.length, 1)
  const blocks = notes[0].body.content
  assert.deepEqual(blocks.map(b => b.type), [
    'heading', 'paragraph', 'paragraph', 'heading', 'heading', 'bulletList', 'orderedList', 'blockquote', 'table', 'codeBlock',
  ])
  assert.deepEqual(blocks.filter(b => b.type === 'heading').map(b => b.attrs.level), [1, 2, 3])
  assert.equal(blocks[5].content[0].content[0].content[0].marks[0].type, 'bold')
  assert.equal(blocks.at(-1).attrs.language, 'js')
  assert.equal(blocks.at(-1).content[0].text, 'const value = 1\n\n// **保留原样**')
  await select('笔记本')
  await button(notebook, '展开其他').click()
  await notebook.getByRole('group', { name: '其他中的文档' }).getByText('协作笔记').click()
  await button(notebook, '新建文档').click()
  await notebook.getByLabel('文档标题').fill('另一篇笔记')
  await notebook.locator('.recent').getByText('协作笔记').click()
  await select('信息订阅')
  await button(page, '关闭笔记本').click()
  const [reopened] = await Promise.all([app.context().waitForEvent('page'), select('笔记本')])
  reopened.setDefaultTimeout(7000)
  const editor = reopened.getByLabel('笔记正文')
  await editor.waitFor()
  assert.deepEqual(await editor.locator('h1,h2,h3').allTextContents(), headings)
  assert.deepEqual(await editor.locator('li strong').allTextContents(), ['公司筛选器', '邮件分析'])
  assert.equal(await editor.locator('table').count(), 1)
  assert.equal(await editor.locator('pre').count(), 1)
  assert.equal(await editor.locator('p').evaluateAll(ps => ps.filter(p => !p.textContent.trim()).length), 0)
  await page.getByRole('tab', { name: '笔记助手' }).click()
  await ask.fill('帮我总结这篇笔记，@白板')
  await panel.getByText('白板画师', { exact: true }).waitFor()
  await ask.press('Enter')
  await ask.pressSequentially('生成一个思维导图')
  await ask.press('Enter')
  const board = panel.getByLabel('白板草稿')
  await board.waitFor()
  assert.equal(calls.length, 4)
  assert.match(JSON.stringify(calls[2]), /当前笔记与选区/)
  assert.match(JSON.stringify(calls[3]), /提炼的文章重点/)
  assert.doesNotMatch(JSON.stringify(data('whiteboard')), /协作导图/)
  await button(board, '确认创建').click()
  await panel.getByText('已创建思维导图「协作导图」').waitFor()
  assert.match(JSON.stringify(data('whiteboard')), /协作导图/)
  await select('工作规划')
  await page.locator('header [aria-controls=right-sidebar]').click()
  await page.getByRole('tab', { name: '日程管家' }).click()
  await ask.fill('整理这项工作，@')
  const mixed = panel.getByRole('listbox', { name: '选择助手或引用文件' })
  await mixed.getByText('笔记助手').click()
  await ask.pressSequentially('保存')
  await ask.press('Enter')
  await confirm.waitFor()
  await button(panel.locator('.collaboration'), '取消').click()
  await panel.getByText('已取消，未执行操作。').waitFor()
  assert.equal(data('notebook')[0].notes.filter(n => n.title === '协作笔记').length, 1)
  assert.deepEqual(errors, [])
  console.log('Sidebar collaboration · reader → notebook → whiteboard OK')
} catch (e) {
  console.error(await panel.innerText({ timeout: 1000 }).catch(() => ''), errors)
  throw e
} finally {
  server.close()
  await app.close()
}
