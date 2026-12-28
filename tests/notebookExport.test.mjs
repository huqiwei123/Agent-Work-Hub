import test from 'node:test'
import assert from 'node:assert/strict'
import { exportMarkdown, exportName } from '../apps/notebook/exportMarkdown.ts'

const text = (text, ...types) => ({ type: 'text', text, marks: types.map(type => ({ type })) })
const block = (type, ...content) => ({ type, content })
const p = value => block('paragraph', text(value))
const render = (...nodes) => exportMarkdown('出行计划', block('doc', ...nodes), () => '关联文档 · 日记', n => n.attrs.src)

test('笔记导出文件名保留中文，移除路径字符、保留名及尾部点', () => {
  assert.equal(exportName('周末 / 计划...', 'pdf'), '周末 计划.pdf')
  assert.equal(exportName('..', 'md'), '无标题文档.md')
  assert.equal(exportName('CON', 'md'), '_CON.md')
  assert.ok(exportName('🙂'.repeat(120), 'pdf').length <= 113)
})

test('Markdown 保留标题、任务、链接、提示块和表格，图片以单文件引用保存', () => {
  const link = text('原文')
  link.marks = [{ type: 'link', attrs: { href: 'https://example.com/a' } }]
  const row = (type, ...cells) => block('tableRow', ...cells.map(s => block(type, p(s))))
  const source = render(
    { ...block('heading', text('第一天')), attrs: { level: 1 } },
    block('paragraph', text('相机', 'bold'), link),
    block('taskList', { ...block('taskItem', p('充电')), attrs: { checked: true } }),
    { ...block('callout', p('带伞')), attrs: { name: '提醒' } },
    block('table', row('tableHeader', '地点', '安排'), row('tableCell', 'A|B', '徒步')),
    { type: 'photo', attrs: { src: 'data:image/webp;base64,YQ==' } },
    { type: 'card' })
  for (const part of ['# 出行计划', '## 第一天', '**相机**[原文](<https://example.com/a>)', '- [x] 充电',
    '> **提醒**', '> 带伞', '| 地点 | 安排 |\n| --- | --- |\n| A\\|B | 徒步 |', '> 关联文档 · 日记',
    '![图片 1][image-1]', '[image-1]: data:image/webp;base64,YQ==']) assert.ok(source.includes(part), part)
})

test('原文中的标记按字面量输出，代码围栏不截断代码，不导出批注和非网页链接', () => {
  const value = text('<img> [x]')
  value.marks = [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }, { type: 'annotation', attrs: { comment: '批注内容' } }]
  const source = render(block('paragraph', value), block('codeBlock', text('```\n1+2')))
  assert.ok(source.includes('&lt;img&gt; \\[x\\]'))
  assert.ok(source.includes('````\n```\n1+2\n````'))
  assert.doesNotMatch(source, /批注内容|javascript:|<img>/)
})

test('合并的表头和跨行单元格不丢失后续列', () => {
  const cell = (s, attrs) => ({ ...block('tableCell', p(s)), attrs })
  const source = render(block('table',
    block('tableRow', { ...cell('周末', { colspan: 2 }), type: 'tableHeader' }),
    block('tableRow', cell('周六', { rowspan: 2 }), cell('上午')),
    block('tableRow', cell('下午'))))
  assert.ok(source.includes('| 周末 |  |\n| --- | --- |\n| 周六 | 上午 |\n|  | 下午 |'))
})
