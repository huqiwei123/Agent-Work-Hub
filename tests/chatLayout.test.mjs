import assert from 'node:assert/strict'
import test from 'node:test'
import MarkdownIt from 'markdown-it'
import { ChatImages } from '../backend/chatImages.ts'
import { hasLayout, layoutBody, packLayout, presentReply } from '../packages/shared/chatLayout.ts'
import { noteReplyBody } from '../apps/notebook/noteMarkdown.ts'
import { visualFences } from '../apps/notebook/noteVisual.ts'

const md = new MarkdownIt({ html: false })
visualFences(md)
const input = 'data:image/png;base64,QUJD'
const returned = 'data:image/webp;base64,REVG'
const layer = '~~~awh-layout\n{"type":"layers","items":[{"title":"平台"},{"title":"调度"}]}\n~~~'
const gallery = '~~~awh-layout\n{"type":"gallery","items":[{"image":2,"title":"模型图"},{"image":1,"title":"本轮附件"}]}\n~~~'
const list = '~~~awh-layout\n{"type":"list","items":[{"image":2,"title":"设备","description":"运行数据"}]}\n~~~'
const meter = '~~~awh-layout\n{"type":"meter","title":"设备负荷率","operator":"≤","value":80}\n~~~'

test('对话与写入预览的图文顺序一致，同图复用，历史不保存本轮输入图', () => {
  const text = ['## 设计', layer, gallery, '说明', list, meter, '**结论**'].join('\n\n')
  const body = noteReplyBody(text, [input], [returned])
  const chat = presentReply({ text, images: [returned] }, [input])
  assert.equal(md.render(layoutBody(chat)), md.render(body))
  assert.equal(chat.images.filter(src => src === returned).length, 1)
  assert.ok(!chat.text.includes('base64'))
  const saved = { text: chat.text, images: chat.images }
  assert.ok(!JSON.stringify(saved).includes(input))
  const restored = md.render(layoutBody(saved))
  assert.equal(restored.split(returned).length - 1, 2)
  assert.match(restored, /调度.*模型图.*本轮附件.*说明.*设备.*≤ 80%.*结论/s)
  assert.deepEqual(packLayout(body, [input]), chat)
})

test('Markdown 配图和多模态消息的图片均保留段落位置，外链需要用户点击', () => {
  const images = new ChatImages()
  const content = images.read({ content: [
    { type: 'text', text: '甲' },
    { type: 'image_url', image_url: { url: 'https://example.org/1.jpg' } },
    { type: 'text', text: '乙\n\n![图注](https://example.org/2.jpg)\n\n丙' },
  ] }, 1)
  const reply = presentReply(images.reply(content, 1), [input])
  const html = md.render(layoutBody(reply), { chat: true })
  assert.match(html, /甲.*data-picture="https:\/\/example.org\/1.jpg".*乙.*data-picture="https:\/\/example.org\/2.jpg".*图注.*丙/s)
  assert.doesNotMatch(html, /<img|data:image/)
  assert.equal(reply.images.length, 2)
})

test('流式输出不闪现布局 JSON，非布局回答和普通代码块仍走原通道', () => {
  const partial = layer.slice(0, 35)
  assert.match(md.render(partial, { chat: true, pending: true }), /正在整理图文/)
  assert.doesNotMatch(md.render(partial, { chat: true, pending: true }), /"type"/)
  assert.match(md.render(partial, { chat: true }), /<pre>/)
  assert.match(md.render(layer, { chat: true, pending: true }), /nv-layers/)
  const ordinary = { text: '讨论 awh-layout 语法', images: [returned] }
  assert.equal(hasLayout(ordinary.text), false)
  assert.equal(presentReply(ordinary, []), ordinary)
  assert.match(md.render('~~~js\nconst x = 1\n~~~', { pending: true }), /<pre>/)
})
