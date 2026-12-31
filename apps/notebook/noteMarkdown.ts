import MarkdownIt from 'markdown-it'
import { notebookLinks } from './markdownLink.ts'
import { parseVisual, visual, visualFences } from './noteVisual.ts'
import { attachmentImageLimit } from '../../packages/shared/agent.ts'
import type { AppCall } from '../../packages/shared/model.ts'

const md = new MarkdownIt({ html: false, breaks: true }).disable('image')
md.use(notebookLinks)
visualFences(md, true)

// Process only real top-level blocks. Never rewrite examples inside code fences.
export function mapNotePictures(body: string, resolve: (ref: string | number) => string | number | undefined) {
  if (!body.includes('awh-layout') && !body.includes('![')) return body
  const lines = body.split(/\r?\n/)
  let size = 0
  for (const token of md.parse(body, {}).reverse()) {
    if (token.level || !token.map) continue
    const [start, end] = token.map
    if (token.type === 'paragraph_open') {
      for (let index = end - 1; index >= start; index--) {
        const match = /^\s*!\[([^\]\n]*)\]\((image:\d+|(?:https:\/\/|data:image\/)[^\s)]+)\)\s*$/i.exec(lines[index])
        if (!match) continue
        const image = match[2].startsWith('image:') ? Number(match[2].slice(6)) : match[2]
        const block = visual({ type: 'image', items: [{ image }], caption: match[1] })
        if (block && block.type === 'image' && block.items[0].src) {
          block.items[0].src = load(block.items[0].src)
          lines[index] = '~~~awh-layout\n' + JSON.stringify(block) + '\n~~~'
        }
      }
    }
    if (token.type !== 'fence' || token.info.trim() !== 'awh-layout') continue
    const block = parseVisual(token.content)
    if (!block || block.type === 'meter') continue
    let changed = false
    for (const item of block.items) {
      if (!item.src) continue
      const src = load(item.src)
      if (src !== item.src) { item.src = src; changed = true }
    }
    if (changed) lines.splice(start, end - start, '~~~awh-layout', JSON.stringify(block), '~~~')
  }
  return lines.join('\n')

  function load(ref: string | number) {
    const src = resolve(ref) ?? ref
    if (typeof src === 'string' && src.startsWith('data:')) size += src.length
    if (size > attachmentImageLimit) throw Error('草稿引用的图片过大，请分次插入图片。')
    return src
  }
}

export function bindNotePictures(action: AppCall, input: string[], output: string[] = []) {
  if (action.tool !== 'notebook_create' && !(action.tool === 'notebook_edit' &&
      (action.args.operation === 'append' || action.args.operation === 'insertAfter' || action.args.operation === 'rewrite'))) return
  if (typeof action.args.body === 'string' && (input.length || output.length))
    action.args.body = noteReplyBody(action.args.body, input, output)
}

// Keep the chat transcript free of the user's input images. Only this turn's
// in-memory presentation and the explicitly confirmed note need those pixels.
export function noteReplyBody(text: string, input: string[], output: string[] = []) {
  const available = [...input, ...output]
  const extra = new Set(output)
  let body = mapNotePictures(text, ref => {
    const src = typeof ref === 'number' ? available[ref - 1] : ref
    if (src) extra.delete(src)
    return src
  })
  for (const src of extra)
    body += '\n\n~~~awh-layout\n' + JSON.stringify({ type: 'image', items: [{ image: src }] }) + '\n~~~'
  if (body.length > attachmentImageLimit) mapNotePictures(body, () => undefined)
  return body.trim()
}

function markdownLines(body: string) {
  const lines = body.trim().split(/\r?\n/)
  if (/^```(?:markdown|md)\s*$/i.test(lines[0]) && lines.at(-1) === '```' &&
      !lines.slice(1, -1).some(line => line.startsWith('```'))) {
    lines.shift()
    lines.pop()
  }
  return lines
}

// Older proposals put the article title in a leading H1. Keep section headings
// and never consume the only block or a heading inside a list, quote or code block.
export function articleDraft(body: string, documentTitle: string) {
  const lines = markdownLines(body)
  const [heading, inline] = md.parse(lines.join('\n'), {})
  if (heading?.type === 'heading_open' && heading.tag === 'h1' && heading.map) {
    const rest = lines.slice(heading.map[1]).join('\n').trim()
    const title = inline.children?.map(token => token.content).join('').trim()
    if (rest && title && title.length <= 100 && !/[\r\n]/.test(title) && (!documentTitle || title === documentTitle))
      return { documentTitle: title, body: rest }
  }
  return { documentTitle, body }
}

export function noteMarkdown(title: string, body: string, preserveLayout = false) {
  if (preserveLayout) return mapNotePictures(body, () => undefined)
  const lines = markdownLines(body)
  if (lines.slice(1).some(line => line.trim()) && lines[0].replace(/^#{1,6}\s+/, '').trim() === title.trim()) lines.shift()

  // A reader summary may arrive as several plain lines in one Markdown paragraph.
  for (const token of md.parse(lines.join('\n'), {})) {
    if (token.type !== 'paragraph_open' || token.level || !token.map) continue
    const [start, end] = token.map
    for (let i = start; i < end; i++) {
      const line = lines[i].trimEnd()
      if (/^(?:核心摘要|核心概述|[一二三四五六七八九十]+、[^。！？；：]{1,32})$/.test(line))
        lines[i] = '## ' + line
      else if (/^•\s+/.test(line))
        lines[i] = line.replace(/^•\s+/, '- ').replace(/^- ([^：*\x60[\]]{1,28})：(?=.)/, '- **$1**：')
      else if (line.startsWith('原文标题：')) lines[i] = line.replace('原文标题：', '**原文标题**：')
    }
  }
  return mapNotePictures(lines.join('\n').trim(), () => undefined)
}

export function renderNote(source: string) {
  const tokens = md.parse(source, {})
  for (const token of tokens) {
    if (token.type === 'fence' || token.type === 'code_block') token.content = token.content.replace(/\n$/, '')
  }
  return md.renderer.render(tokens, md.options, {})
}
