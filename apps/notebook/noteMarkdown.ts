import MarkdownIt from 'markdown-it'
import { notebookLinks } from './markdownLink.ts'

const md = new MarkdownIt({ html: false, breaks: true }).disable('image')
md.use(notebookLinks)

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

export function noteMarkdown(title: string, body: string) {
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
  return lines.join('\n').trim()
}

export function renderNote(source: string) {
  const tokens = md.parse(source, {})
  for (const token of tokens) {
    if (token.type === 'fence' || token.type === 'code_block') token.content = token.content.replace(/\n$/, '')
  }
  return md.renderer.render(tokens, md.options, {})
}
