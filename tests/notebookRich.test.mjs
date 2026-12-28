import test from 'node:test'
import assert from 'node:assert/strict'
import { markdownHTML } from '../apps/notebook/pasteMarkdown.ts'
import { exportMarkdown } from '../apps/notebook/exportMarkdown.ts'
import { getSchema } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { markdownLink, markdownLinkPlugin, normalizeMarkdownLinks } from '../apps/notebook/markdownLink.ts'

test('旧笔记和富文本只显示链接名称，保留相邻文字、标签格式和代码示例', () => {
  const schema = getSchema([StarterKit])
  const href = 'https://www.baidu.com'
  const link = schema.mark('link', { href })
  const raw = '[百度](www.baidu.com)'
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, [
      schema.text(raw, [link]), schema.text(' 和 ['), schema.text('百度', [schema.mark('bold')]),
      schema.text(']('), schema.text('www.baidu.com', [link]), schema.text(')。'),
    ]),
    schema.node('paragraph', null, schema.text(raw, [schema.mark('code')])),
    schema.node('codeBlock', null, schema.text(raw)),
  ])
  const state = EditorState.create({ doc })
  const next = state.apply(normalizeMarkdownLinks(state))
  const line = next.doc.firstChild
  assert.equal(line.textContent, '百度 和 百度。')
  assert.ok(link.isInSet(line.firstChild.marks))
  assert.ok(link.isInSet(line.child(2).marks))
  assert.ok(schema.marks.bold.isInSet(line.child(2).marks))
  assert.equal(next.doc.child(1).textContent, raw)
  assert.equal(next.doc.lastChild.textContent, raw)
  assert.equal(normalizeMarkdownLinks(next), undefined)
})

test('自动配对括号内继续输入网址，移出括号后只显示可点击的名称', () => {
  const schema = getSchema([StarterKit])
  const doc = schema.node('doc', null, schema.node('paragraph', null, schema.text('[百度]()')))
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 6), plugins: [markdownLinkPlugin] })
  state = state.apply(state.tr.insertText('www.baidu.com'))
  assert.equal(state.doc.textContent, '[百度](www.baidu.com)')
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.selection.from + 1)))
  assert.equal(state.doc.textContent, '百度')
  assert.equal(state.doc.firstChild.firstChild.marks[0].attrs.href, 'https://www.baidu.com')
  state = state.apply(state.tr.insertText('后文'))
  assert.equal(state.doc.firstChild.lastChild.marks.length, 0)
})

test('Markdown 网页链接支持省略协议、转义点号、路径和查询参数', () => {
  for (const text of ['[百度](www.baidu.com)', '[百度]\\(www\\.baidu.com)']) {
    assert.equal(markdownLink(text).href, 'https://www.baidu.com')
    assert.match(markdownHTML(text), /<a href="https:\/\/www\.baidu\.com">百度<\/a>/)
  }
  assert.equal(markdownLink('[词条](http://example.org/wiki/A_(B))').href, 'http://example.org/wiki/A_(B)')
  assert.match(markdownHTML('查看 [文档](example.org/a?q=1&b=2)'), /href="https:\/\/example\.org\/a\?q=1&amp;b=2"/)
  for (const text of ['[x](javascript:alert(1))', '[x](file:///private.txt)', '[x](./file.md)', '[[百度]]'])
    assert.equal(markdownLink(text), undefined)
  assert.doesNotMatch(markdownHTML('`[百度](www.baidu.com)`'), /<a /)
})

test('粘贴只转换结构化 Markdown，保留公式反斜线和代码中的美元符号', () => {
  assert.equal(markdownHTML('第一行\n第二行'), undefined)
  assert.equal(markdownHTML('价格 $10 和 $15'), undefined)
  const html = markdownHTML('# 标题\n\n文本 $\\frac{a}{b}$\n\n$$\nx^2\n$$\n\n`$a$`\n\n```mermaid\nflowchart LR\nA-->B\n```')
  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /data-formula="inlineMath" data-source="\\frac\{a\}\{b\}"/)
  assert.match(html, /data-formula="blockMath" data-source="x\^2"/)
  assert.match(html, /<code>\$a\$<\/code>/)
  assert.match(html, /data-formula="mermaid"/)
})

test('粘贴不执行 HTML 或非网页链接，导出保留公式、折叠内容和图表源码', () => {
  const html = markdownHTML('**文字** <script>alert(1)</script> [不可用](javascript:alert) [网页](https://example.org)')
  assert.doesNotMatch(html, /<script>|href="javascript:/)
  assert.match(html, /href="https:\/\/example.org"/)
  const body = { type: 'doc', content: [{ type: 'details', content: [
    { type: 'detailsSummary', content: [{ type: 'text', text: '详情' }] },
    { type: 'detailsContent', content: [
      { type: 'blockMath', attrs: { source: 'x^2' } },
      { type: 'mermaid', attrs: { source: 'flowchart LR\nA-->B' } },
    ] },
  ] }] }
  const result = exportMarkdown('笔记', body)
  assert.match(result, /<summary>详情<\/summary>/)
  assert.match(result, /\$\$\nx\^2\n\$\$/)
  assert.match(result, /```mermaid\nflowchart LR\nA-->B\n```/)
})
