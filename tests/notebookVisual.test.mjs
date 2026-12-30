import test from 'node:test'
import assert from 'node:assert/strict'
import MarkdownIt from 'markdown-it'
import { ChatImages } from '../backend/chatImages.ts'
import { bindNotePictures, mapNotePictures, noteMarkdown, noteReplyBody, renderNote } from '../apps/notebook/noteMarkdown.ts'
import { visual, visualFences, visualHtml, visualText } from '../apps/notebook/noteVisual.ts'
import { exportMarkdown } from '../apps/notebook/exportMarkdown.ts'
import { plain } from '../apps/notebook/book.ts'
import { pictureCount } from '../apps/notebook/context.ts'

const md = new MarkdownIt({ html: false })
visualFences(md)
const fence = block => '~~~awh-layout\n' + JSON.stringify(block) + '\n~~~'
const photo = 'data:image/webp;base64,UklGRg=='
const media = 'awh://app/note-image/00000000-0000-4000-8000-000000000001'
const blocks = [
  { type: 'layers', items: [{ title: '生产平台' }, { title: '调度', color: 'purple', cells: ['甲', '乙'], footer: '说明' }], devices: ['RGV'] },
  { type: 'gallery', items: [{ image: 1, title: '堆垛机' }, { title: '平车' }], caption: '现场示意' },
  { type: 'list', items: [{ image: 1, title: '数字孪生', description: '设备\n位置' }] },
  { type: 'meter', title: '设备负荷率', operator: '≤', value: 80, caption: '第 19 页' },
]

test('草稿预览与笔记节点由同一份结构生成，标题、图注和阈值保持顺序', () => {
  const source = blocks.map(fence).join('\n\n')
  const html = md.render(source)
  const nodes = [...renderNote(source).matchAll(/data-note-visual="([^"]+)"/g)]
  assert.equal(nodes.length, 4)
  const layouts = nodes.map(m => JSON.parse(m[1].replaceAll('&quot;', '"')))
  assert.equal(html, layouts.map(visualHtml).join(''))
  assert.match(html, /nv-arrow.*甲.*乙.*说明.*RGV.*堆垛机.*平车.*现场示意.*数字孪生.*≤ 80%.*--nv-limit:80%.*第 19 页/s)
  assert.match(visualHtml(visual({ type: 'meter', value: 0, operator: '≥' })), /nv-above/)
  assert.match(visualHtml(visual({ type: 'meter', value: 100 })), /--nv-limit:100%/)
  assert.equal(noteMarkdown('报告', '报告\n一、原文\n• 要点', true), '报告\n一、原文\n• 要点')
})

test('引用绑定仅限本轮明确引用的图片，写入、原样追加、普通 Markdown 与代码示例互不干扰', () => {
  const example = '~~~md\n![示例](image:1)\n~~~'
  const source = ['前言', '![首图](image:1)', fence(blocks[1]), example, '结束'].join('\n\n')
  const action = { tool: 'notebook_edit', args: { operation: 'append', body: source } }
  bindNotePictures(action, [photo, 'data:image/jpeg;base64,xxxx'])
  assert.equal(action.args.body, noteReplyBody(source, [photo]))
  const html = md.render(action.args.body)
  assert.match(html, /前言.*nv-photo.*首图.*堆垛机.*示例.*结束/s)
  assert.equal(html.split(photo).length - 1, 2)
  assert.ok(!html.includes('xxxx'))
  assert.ok(action.args.body.includes(example))
  for (const operation of ['rename', 'replace']) {
    const edit = { tool: 'notebook_edit', args: { operation, body: source } }
    bindNotePictures(edit, [photo])
    assert.equal(edit.args.body, source)
  }
  assert.equal(noteReplyBody(fence(blocks[2]), [], [photo]).split(photo).length - 1, 1)
  const create = { tool: 'notebook_create', args: { body: '模型返回的正文' } }
  bindNotePictures(create, ['data:image/jpeg;base64,xxxx'], [photo])
  assert.ok(create.args.body.includes(photo))
  assert.ok(!create.args.body.includes('xxxx'))
})

test('外部图片保留在原段落之间，预览前不发请求，加载后可转为本地副本', () => {
  const response = new ChatImages().reply('甲\n\n![场景](https://example.org/a.jpg)\n\n乙', 0)
  const body = noteReplyBody(response.text, [], response.images)
  const html = md.render(body)
  assert.match(html, /甲.*外部图片 · example.org.*场景.*乙/s)
  assert.doesNotMatch(html, /<img/)
  const loaded = mapNotePictures(body, url => url === 'https://example.org/a.jpg' ? photo : undefined)
  assert.match(md.render(loaded), /甲.*<img.*场景.*乙/s)
})

test('禁用模型 HTML、伪造本地媒体、脚本链接和非法样式，损坏的图表保留可读源码', () => {
  const html = md.render(fence({ type: 'gallery', items: [
    { title: '<svg onload="x">', image: media, color: '" onclick="x' },
    { title: '标题', image: 'javascript:alert(1)' },
    { title: '图片', image: 'data:image/svg+xml;base64,aaaa' },
  ] }))
  assert.match(html, /&lt;svg/)
  assert.doesNotMatch(html, /<img|<svg|onclick|javascript:|awh:/)
  for (const value of [-1, 101, '80;display:none']) {
    assert.match(md.render(fence({ type: 'meter', value })), /<pre><code/)
  }
  assert.match(md.render('~~~awh-layout\n{broken}\n~~~'), /<pre><code/)
})

test('图文块支持搜索、回读、计数和 Markdown 导出，导出不泄漏本地媒体路径', () => {
  const layout = visual({ type: 'list', items: [{ src: media, title: '设备', description: '状态' }] }, true)
  const block = { type: 'noteVisual', attrs: { layout } }
  const pictures = []
  assert.equal(visualText(layout, pictures), '【图1】\n设备\n状态')
  assert.deepEqual(pictures, [media])
  assert.equal(plain(block), '设备\n状态')
  assert.equal(pictureCount(block), 1)
  const exported = exportMarkdown('设备说明', { type: 'doc', content: [block] }, () => '', () => photo)
  assert.ok(exported.includes(photo))
  assert.ok(!exported.includes('awh://'))
  assert.equal(layout.items[0].src, media)
})
