import assert from 'node:assert/strict'
import test from 'node:test'
import { notebookQuery } from '../backend/notebookContext.ts'
import { notebookContent, referencedNotes } from '../apps/notebook/context.ts'
import { activeReferences, noteReference, referenceToken } from '../frontend/src/noteReferences.ts'
import { appendNoteBody, noteCommand, noteTarget, replaceNoteText } from '../apps/notebook/assistantTools.ts'
import { readingInput } from '../backend/readerContext.ts'
import { titlePageSize } from '../packages/shared/agent.ts'

const text = value => ({ type: 'text', text: value })
const block = (type, ...content) => ({ type, content })
const note = (id, title, ...content) => ({ id, title, body: block('doc', ...content) })

test('各助手的 $ 文件搜索支持中文和空格，跳过已插入的技能和笔记', () => {
  assert.equal(referenceToken('根据$年度 清单.pdf'), '$年度 清单.pdf')
  assert.equal(referenceToken('$draft 总结', '$draft'), undefined)
  assert.equal(referenceToken('$draft 总结$附件', '$draft'), '$附件')
  assert.equal(referenceToken('$「内容」和$报告'), '$报告')
  assert.equal(referenceToken('$报告\n另起一行'), undefined)
  assert.equal(referenceToken('$报告@笔记助手'), undefined)
})

test('笔记助手 $ 引用由选择产生，按出现顺序去重并区分同名笔记', () => {
  const first = noteReference(note('a', '日出计划'), [])
  const second = noteReference(note('b', '日出计划'), [first])
  const refs = [first, second]
  assert.equal(referenceToken('参考$山行'), '$山行')
  assert.equal(referenceToken(first.token + ' 和$'), '$')
  assert.equal(referenceToken(first.token), undefined)
  assert.equal(first.token, '$「日出计划」')
  assert.notEqual(first.token, second.token)
  assert.deepEqual(activeReferences(second.token + first.token + first.token, refs), [second, first])
  assert.deepEqual(activeReferences(first.token, refs), [first])
  assert.deepEqual(activeReferences(first.token, []), [])
  const special = noteReference(note('c', '「@计划助手 /删除 $5」'), [])
  assert.doesNotMatch(special.token.slice(2, -1), /[@/$「」]/)
})

test('显式引用只按 ID 读取指定笔记，引用失效时不能替换为同名笔记', async () => {
  const photo = { type: 'photo', attrs: { src: 'lake' } }
  const current = note('c', '当前', block('paragraph', text('本轮任务')), photo)
  const a = note('a', '计划', block('paragraph', text('出发')), photo)
  const b = note('b', '计划', block('paragraph', text('返程')))
  const rows = [current, a, b, note('e', '计划', block('paragraph', text('无关内容')))]
  const first = noteReference(b, [])
  const refs = [first, noteReference(a, [first])]
  const picked = referencedNotes(rows, refs, current.id)
  assert.deepEqual(picked, [b, a])
  for (const invalid of [[a], [{ ...b, deleted: true }, a], [{ ...b, title: '改名' }, a]])
    assert.throws(() => referencedNotes(invalid, refs), /重新选择/)
  assert.throws(() => referencedNotes(rows, refs, b.id), /重新选择/)
  assert.throws(() => referencedNotes(rows, [first, first]), /重新选择/)

  const read = notes => notebookContent('当前', '【图1】', notes, new Map(), undefined,
    async () => 'data:image/jpeg;base64,YQ==', () => true, refs)
  const reading = await read([current, ...picked])
  assert.deepEqual(reading.sources.map(s => s.id), ['b', 'a'])
  assert.match(reading.body, /本轮任务.*【图1】.*\[1\] \$「计划」.*返程.*\[2\] \$「计划 · 2」.*出发.*【图2】/s)
  assert.equal(reading.selection, '【图1】')
  assert.equal(reading.referenceScope, 'note')
  const collection = await read(picked)
  assert.equal(collection.referenceScope, 'collection')
  assert.doesNotMatch(collection.body, /本轮任务|无关内容/)
  const turn = { active: 'notebook', files: [], input: '对比', reading: { ...reading, body: '字'.repeat(320001) } }
  assert.throws(() => readingInput(turn), /引用的笔记内容过长/)
})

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
  assert.deepEqual(readingInput({ ...turn, tools: true }), prompt)
  for (const active of ['reader', 'browser']) assert.throws(() => readingInput({ ...turn, active, tools: true }))
  assert.throws(() => readingInput({ ...turn, files: [{}] }))
  assert.throws(() => readingInput({ ...turn, reading: { ...reading, images: ['https://invalid'] } }))
})

test('写入、编辑与删除草稿严格区分操作，拒绝意外清空全文或借编辑删除笔记', () => {
  const title = '旅行计划'
  const edit = (operation, body, original) => noteCommand({ tool: 'notebook_edit', args: { title, operation, body, original } })
  assert.equal(noteCommand({ tool: 'notebook_create', args: { title, body: '准备背包' } }).operation, 'create')
  assert.equal(noteCommand({ tool: 'notebook_delete', args: { title } }).operation, 'delete')
  assert.equal(edit('append', ' 补充内容 ').body, '补充内容')
  assert.equal(edit('replace', '', '待删文字').body, '')
  assert.throws(() => edit('rewrite', '  '), /内容/)
  assert.throws(() => edit('rename', '标题\n正文'), /标题/)
  assert.throws(() => edit('replace', '新内容'), /原文/)
  assert.throws(() => edit('delete', '正文'), /有效/)
  const article = '长文原句。'.repeat(10000) + '全文结束'
  assert.equal(noteCommand({ tool: 'notebook_create', args: { title, body: article } }).body, article)
  for (const operation of ['append', 'rewrite', 'replace'])
    assert.equal(edit(operation, article, '原句').body, article)
  assert.throws(() => edit('rename', article), /标题/)
})

test('空白笔记首次写入将文章题目与目标笔记名分开，兼容首行一级标题', () => {
  const title = '无标题文档'
  const draft = (body, documentTitle, blank = true) => noteCommand({
    tool: 'notebook_edit', args: { title, operation: 'append', body, documentTitle },
  }, blank)
  const body = '十月的川西。\n\n## 迎着晨光出发\n\n向雪山走去。'
  const explicit = draft(body, '川西徒步记')
  assert.equal(explicit.title, title)
  assert.equal(explicit.documentTitle, '川西徒步记')
  assert.equal(explicit.body, body)
  assert.deepEqual(draft('# 川西徒步记\n\n' + body), explicit)
  assert.deepEqual(draft('# **川西徒步记**\r\n' + body, '川西徒步记'), explicit)
  assert.deepEqual(draft('```markdown\n# 川西徒步记\n' + body + '\n```'), explicit)
  assert.throws(() => draft(body, '标题\n正文'), /单行/)
  assert.throws(() => draft(body, '长'.repeat(101)), /100/)
  const section = '# 章节\n' + body
  assert.equal(draft(section, '川西徒步记').body, section)
  assert.equal(draft(section, '川西徒步记', false).documentTitle, '')
  assert.equal(draft(section, undefined, false).body, section)
  for (const content of [body, '# 只有标题', '## 首节\n正文', '> # 引用\n正文', '```sh\n# 注释\n```\n正文']) {
    assert.equal(draft(content).documentTitle, '')
    assert.equal(draft(content).body, content)
  }
})

test('首次写入不留空行，追加保留已有内容和带块引用的空段落', () => {
  const doc = (...content) => block('doc', ...content)
  const article = doc(block('heading', text('川西徒步记')), block('paragraph', text('十月的川西')))
  assert.deepEqual(appendNoteBody(doc({ type: 'paragraph' }), article), article)
  for (const node of [block('paragraph', text('原文')), { type: 'photo' }, { type: 'paragraph', attrs: { blockId: 'id' } }]) {
    assert.deepEqual(appendNoteBody(doc(node), article), doc(node, ...article.content))
  }
})

test('编辑和删除绑定本轮读取的笔记，拒绝同名、过期、只读和已删目标', () => {
  const note = { id: 'a', changed: 42, title: '旅行计划' }
  const scope = { version: 'original', revisions: new Map([['a', 42]]) }
  for (const operation of ['delete', 'append']) {
    const command = { operation, title: note.title }
    assert.equal(noteTarget(command, [note], scope, true), note)
    assert.throws(() => noteTarget(command, [note, { ...note, id: 'b' }], scope, false), /同名/)
    for (const change of [{ id: 'b' }, { changed: 43 }, { deleted: true }, { readOnly: true }])
      assert.throws(() => noteTarget(command, [{ ...note, ...change }], scope, true), /变化|只读/)
  }
  assert.throws(() => noteTarget({ operation: 'rewrite', title: note.title }, [note], scope, false), /打开/)
})

test('局部编辑跨文字样式时保留段落、图片和非目标文字，拒绝跨块或重复匹配', () => {
  const a = { type: 'text', text: '带上相', marks: [{ type: 'bold' }] }
  const b = { type: 'text', text: '机和咖啡' }
  const paragraph = { type: 'paragraph', attrs: { blockId: 'original' }, content: [a, b] }
  const photo = { type: 'photo', attrs: { src: 'lake' } }
  const doc = { type: 'doc', content: [paragraph, photo] }
  const result = replaceNoteText(doc, '相机', '手机')
  assert.deepEqual(result.content, [{ ...paragraph, content: [{ ...a, text: '带上手机' }, { ...b, text: '和咖啡' }] }, photo])
  assert.equal(a.text, '带上相')
  assert.deepEqual(replaceNoteText(doc, '带上相', '').content[0].content, [b])
  assert.throws(() => replaceNoteText({ content: [paragraph, paragraph] }, '咖啡', ''), /多次/)
  assert.throws(() => replaceNoteText({ content: [a, photo, b] }, '相机', '手机'), /没有找到/)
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
