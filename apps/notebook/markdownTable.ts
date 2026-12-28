import MarkdownIt from 'markdown-it'
import type { Mark, Node, Schema } from '@tiptap/pm/model'
import { notebookLinks } from './markdownLink.ts'
export { webLink } from './markdownLink.ts'

const inline = new MarkdownIt('zero').enable(['escape', 'entity', 'emphasis', 'strikethrough', 'link', 'backticks'])
inline.use(notebookLinks)

// Build editor nodes directly. Never interpret a cell as HTML or load embedded media.
function paragraph(schema: Schema, text: string) {
  const content: Node[] = []
  const marks: Mark[] = []
  for (const token of inline.parseInline(text, {})[0].children ?? []) {
    if (token.nesting === -1) marks.pop()
    else if (token.type === 'link_open') marks.push(schema.mark('link', { href: token.attrGet('href') }))
    else if (token.type === 'strong_open') marks.push(schema.mark('bold'))
    else if (token.type === 'em_open') marks.push(schema.mark('italic'))
    else if (token.type === 's_open') marks.push(schema.mark('strike'))
    else if (token.type === 'code_inline') content.push(schema.text(token.content, [schema.mark('code')]))
    else token.content.split(/<br\s*\/?>/i).forEach((part, i) => {
      if (i) content.push(schema.node('hardBreak'))
      if (part) content.push(schema.text(part, marks))
    })
  }
  return schema.node('paragraph', null, content)
}

export function markdownTable(schema: Schema, value: string) {
  const source = value.trim().replace(/^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i, '$1').trim()
  if (!source.includes('|')) return
  // Check widths before conversion so a malformed row can never silently lose cells.
  const rows = source.split(/\r?\n/).map(line => line.trim().replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|')))
  const [header, divider, ...body] = rows
  if (!divider || divider.some(cell => !/^:?-+:?$/.test(cell)) || rows.some(row => row.length !== header.length)) return
  const data = [header, ...body]
  const short = header.map((_, i) => data.every(row => row[i].length <= 3))
  const mixed = short.includes(false)
  const columns = divider.map((cell, i) => {
    const align = cell.startsWith(':') ? cell.endsWith(':') ? 'center' : 'left' : cell.endsWith(':') ? 'right' : null
    return { align, colwidth: mixed && short[i] ? [80] : null }
  })
  return schema.node('table', null, data.map((row, i) => {
    const type = i ? 'tableCell' : 'tableHeader'
    return schema.node('tableRow', null, row.map((cell, j) => schema.node(type, columns[j], paragraph(schema, cell))))
  }))
}
