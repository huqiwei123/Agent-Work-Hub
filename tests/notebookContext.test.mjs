import assert from 'node:assert/strict'
import test from 'node:test'
import { notebookQuery } from '../backend/notebookContext.ts'
import { notebookContent } from '../apps/notebook/context.ts'
import { readingInput } from '../backend/readerContext.ts'
import { titlePageSize } from '../packages/shared/agent.ts'

const text = value => ({ type: 'text', text: value })
const block = (type, ...content) => ({ type, content })
const note = (id, title, ...content) => ({ id, title, body: block('doc', ...content) })

test('笔记助手保留选区、分栏、表格、代码和实际图片，用图号关联', async () => {
  const n = note('n', '测试',
    block('columns', block('column', block('paragraph', text('复盘'))),
      block('column', { type: 'photo', attrs: { src: 'lake' } })),
    block('table', block('tableRow', block('tableHeader', block('paragraph', text('成绩'))),
      block('tableCell', block('paragraph', text('98'))))),
    { ...block('codeBlock', text('a = 1\nb = a')), attrs: { language: 'python' } },
    { type: 'card', attrs: { id: 'next' } })
  const reading = await notebookContent('测试', '复盘', [n], new Map([['next', '下一页']]), undefined, async key => {
    assert.equal(key, 'lake')
    return 'data:image/jpeg;base64,YQ=='
  }, () => true)
  assert.match(reading.body, /第1栏\n复盘\n第2栏\n【图1】/)
  assert.match(reading.body, /<th>成绩<\/th><td>98<\/td>/)
  assert.match(reading.body, /```python\na = 1\nb = a\n```/)
  assert.match(reading.body, /下一页/)
  const turn = { active: 'notebook', reading, files: [], input: '问题' }
  const prompt = readingInput(turn)
  assert.match(prompt.text, /"selection":"复盘"/)
  assert.deepEqual(prompt.images, ['data:image/jpeg;base64,YQ=='])
  assert.throws(() => readingInput({ ...turn, files: [{}] }))
  assert.throws(() => readingInput({ ...turn, reading: { ...reading, images: ['https://invalid'] } }))
})

test('分批筛选标题，只采纳本批有效序号，检索正文中命中的长文片段', async () => {
  const notes = Array.from({ length: titlePageSize }, (_, i) => note('n' + i, '笔记' + i, text('其他内容')))
  notes.push(note('last', '海边旅行', text('日出')))
  notes[0] = note('first', '随手记', text('无关的段落'.repeat(18000) + '离岸流预警'))
  const pages = []
  const search = await notebookQuery({ input: '去哪看海？', history: [] }, notes.length, async offset =>
    notes.slice(offset, offset + titlePageSize).map(n => n.title), async prompt => {
      const { titles } = JSON.parse(prompt)
      pages.push(titles.length)
      assert.doesNotMatch(prompt, /日出|预警/)
      return titles.length === 1 ? '{"picks":[1,1,0,2,"n2"],"terms":["离岸流"]}' : '无匹配'
    })
  assert.deepEqual(pages, [titlePageSize, 1])
  assert.deepEqual(search.picks, [titlePageSize])
  const result = await notebookContent('全部文档', '', notes, new Map(), search, assert.fail, () => true)
  assert.deepEqual(result.sources.map(n => n.id), ['last', 'first'])
  assert.match(result.body, /日出[\s\S]*离岸流预警/)
  assert.doesNotMatch(result.body, /其他内容/)
  await assert.rejects(notebookContent('全部文档', '', notes, new Map(), search, assert.fail, () => false), /变化/)
})

test('缺失配图不影响后续图片编号和选区', async () => {
  const photo = src => ({ type: 'photo', attrs: { src } })
  const n = note('n', '测试', photo('missing'), photo('hills'))
  const result = await notebookContent('测试', '【图2】', [n], new Map(), undefined, async key => {
    if (key === 'missing') throw Error()
    return 'data:image/jpeg;base64,YQ=='
  }, () => true)
  assert.equal(result.body, '【图片未提供】\n【图1】')
  assert.equal(result.selection, '【图1】')
  assert.equal(result.images.length, 1)
})
