import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { getSchema } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { complete, coverAction, custom, writingGroups } from '../packages/shared/notebookAI.ts'
import { noteCanvas, writingPrompt } from '../backend/notebookAI.ts'
import { Columns } from '../apps/notebook/columns.ts'
import { coverBrief, coverPreview, coverRequest } from '../apps/notebook/coverArt.ts'
import {
  coverAppearance, coverGroups, coverMoods, coverPalettes, coverRichness, coverTechniques, defaultCoverOptions,
} from '../apps/notebook/coverStyles.ts'
import { noteMarkdown, renderNote } from '../apps/notebook/noteMarkdown.ts'
import { writingTarget, writingTransaction } from '../apps/notebook/writing.ts'

test('封面只发送可编辑的文字摘录，长文兼顾首尾，不带附件、代码或图片', () => {
  const p = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const brief = coverBrief({ title: '春天', cover: '旧封面', body: { type: 'doc', content: [
    p('出发' + '山'.repeat(1800) + '湖面' + '水'.repeat(1800) + '抵达'),
    { type: 'photo', attrs: { src: 'data:image/webp;base64,secret' } },
    { type: 'attachment', attrs: { name: '附件' } }, { ...p('秘密'), type: 'codeBlock' },
  ] } })
  assert.match(brief, /^春天\n\n出发.*湖面.*抵达$/)
  assert.ok(brief.length < 4000)
  const { instructions, prompt } = writingPrompt({ id: 'cover', ...coverRequest('用户修改后的摘录', coverGroups[0].styles[0]) })
  assert.deepEqual(JSON.parse(prompt), { text: '用户修改后的摘录' })
  assert.match(instructions, /原创横幅插画/)
})

test('封面风格分别提供专属提示词与色板，每次生成只携带选中的风格', () => {
  const styles = coverGroups.flatMap(g => g.styles)
  assert.ok(styles.length >= 202)
  assert.equal(new Set(styles.map(s => s.name)).size, styles.length)
  assert.equal(new Set(styles.map(s => s.sample)).size, styles.length)
  for (const style of styles) {
    assert.match(style.sample, /^[a-z]+$/)
    assert.ok(existsSync(new URL('../apps/notebook/cover-samples/sample' + style.sample + '.webp', import.meta.url)), style.name)
    const { instructions, prompt } = writingPrompt({ id: 'art', ...coverRequest('浏览器开发', style) })
    assert.equal(JSON.parse(prompt).text, '浏览器开发')
    assert.ok(instructions.includes(style.name))
    assert.ok(instructions.includes(style.prompt))
    assert.ok(styles.every(s => s === style || !instructions.includes(s.prompt)))
    assert.equal(style.palette.length, 5)
    for (const color of style.palette) {
      assert.match(color, /^#[0-9a-f]{6}$/i)
      assert.ok(instructions.includes(color))
    }
  }
})

test('各画风可独立调整丰富度，图层数量和配色强度随之变化', () => {
  for (const style of coverGroups.flatMap(group => group.styles)) {
    const variations = new Set()
    for (const [richness, level] of Object.entries(coverRichness)) {
      const options = { ...defaultCoverOptions, richness }
      const request = coverRequest('夏日', style, options)
      const { instructions, prompt } = writingPrompt({ id: 'richness', ...request })
      assert.ok(instructions.includes(style.prompt))
      assert.ok(instructions.includes('画面丰富度：' + richness))
      assert.ok(instructions.includes(level.prompt))
      assert.match(instructions, /直接生成并返回一张图片/)
      assert.doesNotMatch(instructions, /layers|ellipse|SVG|Path2D|六位色值/)
      assert.ok(instructions.includes(coverMoods[level.mood].prompt))
      assert.deepEqual(JSON.parse(prompt), { text: '夏日' })
      variations.add(instructions)
      if (richness === '均衡') assert.deepEqual(request, coverRequest('夏日', style))
    }
    assert.equal(variations.size, 4)
  }
})

test('自选构图、色板、技法和强度独立于丰富度，提示词与渲染使用同一组参数', () => {
  const style = coverGroups[1].styles[1]
  for (const palette of Object.keys(coverPalettes)) {
    for (const [technique, choice] of Object.entries(coverTechniques)) {
      const options = { richness: '绚丽', mood: '柔和', composition: '视觉隐喻', technique, palette }
      const { instructions } = writingPrompt({ id: 'custom', ...coverRequest('春游', style, options) })
      const art = coverAppearance(style, options)
      assert.ok(instructions.includes('构图：视觉隐喻'))
      assert.match(instructions, /工程蓝图.*轴测图/)
      assert.doesNotMatch(instructions, /深蓝制图纸|冰蓝细线/)
      assert.ok(instructions.includes(coverRichness.绚丽.prompt))
      assert.ok(instructions.includes(coverMoods.柔和.prompt))
      assert.ok(!instructions.includes(coverMoods.浓烈.prompt))
      assert.ok(instructions.includes(choice.prompt))
      assert.ok(instructions.includes(art.palette.join('、')))
      assert.ok(!instructions.includes(style.palette.join('、')))
      assert.equal(art.technique, choice)
      assert.equal(art.mood, '柔和')
    }
  }
})

test('代码生图只请求文本，保留画风与自选参数，模型生图仍只请求图片', () => {
  const options = { richness: '绚丽', palette: '暗夜', technique: '手绘线稿', composition: '主体特写', mood: '柔和' }
  for (const style of coverGroups.flatMap(group => group.styles)) {
    const text = '用户确认的摘录'
    const model = coverRequest(text, style, options)
    const code = coverRequest(text, style, options, 'code')
    assert.equal(model.action, coverAction)
    assert.equal(code.action, custom)
    assert.doesNotMatch(model.instruction, /SVG 源码/)
    const { instructions, prompt } = writingPrompt({ id: 'code', ...code })
    assert.deepEqual(JSON.parse(prompt), { text })
    assert.match(instructions, /静态 SVG 源码/)
    assert.doesNotMatch(instructions, /直接生成并返回一张图片/)
    for (const choice of [style.name, ...Object.values(options), ...coverAppearance(style, options).palette]) {
      assert.ok(instructions.includes(choice))
      assert.ok(model.instruction.includes(choice))
    }
  }
})

test('模型生图模式不接受文字、绘图代码和链接', async () => {
  for (const result of ['{"layers":[]}', '<svg></svg>', 'https://example.com/cover.png', 'data:image/svg+xml;base64,AAAA', null]) {
    await assert.rejects(coverPreview(result), /模型没有生图能力/)
  }
})

test('从信息订阅收到的纯文本摘要也能生成章节、列表和加粗标签', () => {
  const source = noteMarkdown('新工具', [
    '核心摘要', '', '', '介绍本周更新。', '', '一、主要功能', '', '• 资料整理：保留来源',
    '• 全文搜索：支持多语言', '', '二、性能表现', '实测结果如下。', '• 方案 A：82.7%', '',
    '原文标题：Introducing the tools',
  ].join('\n'))
  assert.equal(noteMarkdown('新工具', source), source)
  const html = renderNote(source)
  assert.equal(html.match(/<h2>/g)?.length, 3)
  assert.equal(html.match(/<ul>/g)?.length, 2)
  assert.match(html, /<strong>资料整理<\/strong>：保留来源/)
  assert.match(html, /<strong>方案 A<\/strong>：82.7%/)
  assert.match(html, /<strong>原文标题<\/strong>：Introducing the tools/)
  assert.doesNotMatch(html, /<p>\s*<\/p>|•/)
})

test('笔记助手兼容纯文本小节和项目符号，保留代码里的空行和标点', () => {
  const source = noteMarkdown('周报', [
    '# 周报', '', '一、进展', '', '', '• **已完成**', '• 待办', '', '```txt', '• 保留', '', '二、原样', '```',
  ].join('\r\n'))
  const html = renderNote(source)
  assert.doesNotMatch(html, /周报|<p>\s*<\/p>/)
  assert.match(html, /<h2>一、进展<\/h2>/)
  assert.match(html, /<li><strong>已完成<\/strong><\/li>/)
  assert.match(html, /• 保留\n\n二、原样<\/code>/)
})

test('笔记助手仅解析 Markdown，不执行 HTML 或加载外部图片', () => {
  const source = noteMarkdown('摘要', '```markdown\n## 详情\n<img src="x"> ![图](https://example.org/a.png) [链接](javascript:alert)\n```')
  const html = renderNote(source)
  assert.match(html, /<h2>详情<\/h2>/)
  assert.doesNotMatch(html, /<img|href="javascript:|<pre>/)
})

test('笔记 AI 每项指令均有任务，限定上下文，不允许伪造指令或附带额外数据', () => {
  const request = { id: 'test', text: '待编辑', instruction: '自定义要求', suffix: '后文', secret: '其他资料' }
  for (const action of [complete, custom, ...Object.values(writingGroups).flat()]) {
    const { prompt, instructions } = writingPrompt({ ...request, action })
    assert.deepEqual(JSON.parse(prompt), action === complete ? { text: '待编辑', suffix: '后文' } : { text: '待编辑' })
    assert.equal(instructions.includes(request.instruction), action === custom)
  }
  assert.throws(() => writingPrompt({ ...request, action: '伪造' }))
  assert.throws(() => writingPrompt({ ...request, action: custom, instruction: '' }))
  assert.throws(() => writingPrompt({ ...request, action: complete, text: '长'.repeat(40001) }))
})

test('导出 Canvas 按行生成纯文字节点和连线，拒绝空画布', () => {
  const { nodes, edges } = JSON.parse(noteCanvas('旅行计划\n住宿\n路线'))
  assert.deepEqual(nodes.map(n => n.text), ['旅行计划', '住宿', '路线'])
  assert.ok(nodes.every(n => n.type === 'text'))
  assert.ok(edges.every((e, i) => e.fromNode === nodes[0].id && e.toNode === nodes[i+1].id))
  assert.throws(() => noteCanvas('只有标题'))
})

const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { content: 'text*', group: 'block' },
  photo: { group: 'block', atom: true }, text: {},
} })
const p = s => schema.node('paragraph', null, schema.text(s))
const doc = schema.node('doc', null, [p('原文示例'), schema.node('photo'), p('下文')])
const select = (from, to) => EditorState.create({ doc, selection: TextSelection.create(doc, from, to) })
test('笔记 AI 优先处理选区，单段改写保留两侧文字，回复只能作为文本，拒绝过期结果', () => {
  const state = select(2, 4)
  const target = writingTarget(state, '缩短内容')
  assert.equal(target.text, '文示')
  assert.equal(writingTarget(select(3), '优化写作').text, '原文示例')
  assert.equal(writingTarget(select(3), '继续写作').text, '原文')
  const tr = writingTransaction(state, target, '缩短内容', '<b>字</b>', true)
  assert.equal(tr.doc.firstChild.textContent, '原<b>字</b>例')
  assert.throws(() => writingTransaction(state.apply(tr), target, '缩短内容', '字', true))
})

test('笔记 AI 跨图片选区只能插入结果，不覆盖原有块', () => {
  const state = select(1, 10)
  const target = writingTarget(state, '总结')
  assert.equal(target.replace, false)
  assert.throws(() => writingTransaction(state, target, '总结', '结果', true))
  const tr = writingTransaction(state, target, '总结', '结果', false)
  assert.equal(tr.doc.child(1).type.name, 'photo')
  assert.equal(tr.doc.lastChild.textContent, '结果')
})

test('跨段改写保留选区两侧的文字和结果分段', () => {
  const doc = schema.node('doc', null, [p('先去看山'), p('再去看海')])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 9) })
  const target = writingTarget(state, '优化写作')
  const tr = writingTransaction(state, target, '优化写作', '登山\n然后', true)
  assert.equal(tr.doc.childCount, 2)
  assert.equal(tr.doc.firstChild.textContent, '先去登山')
  assert.equal(tr.doc.lastChild.textContent, '然后看海')
})

test('AI 转为表格插入原生表头和单元格，保留链接、空单元格和转义竖线', () => {
  const schema = getSchema([StarterKit, TableKit])
  const original = schema.node('paragraph', null, schema.text('应用清单'))
  const state = EditorState.create({ doc: schema.node('doc', null, original) })
  const target = writingTarget(state, '转为表格')
  const insert = value => writingTransaction(state, target, '转为表格', value, false).doc
  const md = [
    '| 序号 | 应用名称 | 核心功能 | 参考产品 | 建议 |',
    '|---|---|---|---|---|',
    '| 01 | 🧠 **个人知识库** | 文档\\|笔记 | [示例](https://example.org/) | 内置 |',
    '| 02 | 智能会议纪要 | <img src=x> | [链接](javascript:bad) | |',
  ].join('\r\n')
  const doc = insert(md)
  doc.check()
  assert.equal(doc.firstChild, original)
  const table = doc.child(1)
  assert.equal(table.type.name, 'table')
  assert.equal(table.childCount, 3)
  assert.equal(table.firstChild.childCount, 5)
  assert.equal(table.firstChild.firstChild.type.name, 'tableHeader')
  assert.equal(table.child(1).firstChild.type.name, 'tableCell')
  assert.equal(table.child(1).child(1).textContent, '🧠 个人知识库')
  assert.equal(table.child(1).child(2).textContent, '文档|笔记')
  assert.equal(table.child(1).child(3).firstChild.firstChild.marks[0].attrs.href, 'https://example.org/')
  assert.equal(table.lastChild.child(2).textContent, '<img src=x>')
  assert.deepEqual(table.lastChild.child(3).firstChild.firstChild.marks, [])
  assert.equal(table.lastChild.lastChild.textContent, '')
  assert.ok(insert('```markdown\n' + md + '\n```').eq(doc))
  assert.throws(() => insert('没有表格'), /表格/)
  assert.throws(() => insert('A | B\n---|---\n1|2|3'), /表格/)
  const replaced = writingTransaction(state, target, '转为表格', md, true).doc
  assert.equal(replaced.childCount, 1)
  assert.ok(replaced.firstChild.eq(table))
  assert.throws(() => writingTransaction(state, target, '转为表格', '没有表格', true), /表格/)
})

test('AI 表格可替换跨段选文和完整分栏，保留两侧内容，不覆盖其他嵌入块', () => {
  const schema = getSchema([StarterKit, TableKit, Columns])
  const p = text => schema.node('paragraph', null, schema.text(text))
  const pair = (a, b) => schema.node('columns', null, [a, b].map(t => schema.node('column', null, p(t))))
  const replace = (blocks, from, to) => {
    const doc = schema.node('doc', null, blocks)
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) })
    const target = writingTarget(state, '转为表格')
    const tr = writingTransaction(state, target, '转为表格', '地点 | 活动\n---|---\n湖畔 | 写生', true)
    tr.doc.check()
    return tr.doc
  }
  const partial = replace([p('前文湖畔'), p('写生后文')], 3, 9)
  assert.equal(partial.firstChild.textContent, '前文')
  assert.equal(partial.child(1).type.name, 'table')
  assert.equal(partial.lastChild.textContent, '后文')
  const rows = [pair('湖畔', '写生'), pair('山间', '散步')]
  const full = replace(rows, 3, rows[0].nodeSize + rows[1].nodeSize - 3)
  assert.equal(full.childCount, 1)
  assert.equal(full.firstChild.type.name, 'table')
  const left = replace(rows, 3, 5)
  assert.equal(left.firstChild.firstChild.firstChild.type.name, 'table')
  assert.equal(left.firstChild.lastChild.textContent, '写生')
  assert.ok(left.lastChild.eq(rows[1]))
  for (const block of [schema.node('horizontalRule'), full.firstChild])
    assert.throws(() => replace([p('前'), block, p('后')], 1, block.nodeSize + 5), /笔记内容已变化/)
})
