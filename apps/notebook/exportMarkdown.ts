import type { JSONContent } from '@tiptap/core'
import { webLink } from './markdownTable.ts'
import { visual } from './noteVisual.ts'
import { isNoteImage } from '../../packages/shared/creative.ts'

type Reference = (node: JSONContent) => string

export function exportName(title: string, format: 'md' | 'pdf') {
  let base = Array.from(title.replace(/[/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, 54).join('').replace(/^\.+|[. ]+$/g, '').trim()
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) base = '_' + base
  return (base || '无标题文档') + '.' + format
}

function escapeText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\\x60*_[\]~|]/g, '\\$&').replace(/^(\s*)([#+-])/gm, '$1\\$2')
    .replace(/^(\s*\d+)([.)])/gm, '$1\\$2')
}

function ticks(text: string, min: number) {
  let length = min
  for (const run of text.matchAll(/\x60+/g)) length = Math.max(length, run[0].length + 1)
  return '\x60'.repeat(length)
}

function marked(node: JSONContent) {
  const raw = node.text ?? ''
  let text = escapeText(raw)
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case 'code': {
        const fence = ticks(raw, 1)
        const space = /^[ \x60]|[ \x60]$/.test(raw) ? ' ' : ''
        text = fence + space + raw + space + fence
        break
      }
      case 'bold': text = '**' + text + '**'; break
      case 'italic': text = '*' + text + '*'; break
      case 'strike': text = '~~' + text + '~~'; break
      case 'underline': text = '<u>' + text + '</u>'; break
      case 'highlight': text = '<mark>' + text + '</mark>'; break
      case 'link': {
        const url = mark.attrs?.href
        if (typeof url === 'string' && webLink(url)) text = '[' + text + '](<' + new URL(url).href + '>)'
      }
    }
  }
  return text
}

// Markdown has no merged cells. Keep their content in the first slot and pad the others.
function tableRows(rows: JSONContent[]) {
  const grid = rows.map(() => [] as JSONContent[])
  const blank: JSONContent = { type: 'tableCell' }
  rows.forEach((row, i) => {
    let col = 0
    for (const cell of row.content ?? []) {
      while (grid[i][col]) col++
      const width = Math.max(1, Math.min(1000, Number(cell.attrs?.colspan) || 1))
      const end = Math.min(rows.length, i + (Number(cell.attrs?.rowspan) || 1))
      for (let y = i; y < end; y++)
        for (let x = col; x < col + width; x++) grid[y][x] = blank
      grid[i][col++] = cell
    }
  })
  return grid
}

export function exportMarkdown(title: string, body: JSONContent, reference: Reference, photo: Reference) {
  const images: string[] = []
  function render(node: JSONContent): string {
    const children = node.content ?? []
    const attrs = node.attrs ?? {}
    switch (node.type) {
      case 'text': return marked(node)
      case 'inlineMath': return '$' + attrs.source + '$'
      case 'blockMath': return '$$\n' + attrs.source + '\n$$'
      case 'noteVisual': {
        const block = visual(attrs.layout, true)
        if (!block) return ''
        if (block.type !== 'meter') for (const item of block.items) {
          if (isNoteImage(item.src)) item.src = photo({ type: 'photo', attrs: { src: item.src } })
        }
        return '~~~awh-layout\n' + JSON.stringify(block) + '\n~~~'
      }
      case 'mermaid': {
        const fence = ticks(attrs.source, 3)
        return fence + 'mermaid\n' + attrs.source + '\n' + fence
      }
      case 'details': return '<details' + (attrs.open ? ' open' : '') + '>\n<summary>' +
        render(children[0]) + '</summary>\n\n' + render(children[1]) + '\n\n</details>'
      case 'detailsSummary': return children.map(render).join('')
      case 'attachment': return '> 附件 · ' + escapeText(attrs.name)
      case 'hardBreak': return '  \n'
      case 'paragraph': return children.map(render).join('')
      case 'heading': return '#'.repeat(Math.min(6, attrs.level + 1)) + ' ' + children.map(render).join('')
      case 'horizontalRule': return '---'
      case 'blockquote':
      case 'callout': {
        const label = node.type === 'callout' ? '**' + escapeText(attrs.name) + '**\n\n' : ''
        return (label + children.map(render).join('\n\n')).replace(/^/gm, '> ')
      }
      case 'codeBlock': {
        const code = children.map(n => n.text).join('')
        const fence = ticks(code, 3)
        return fence + String(attrs.language ?? '').replace(/[^\w+#.-]/g, '') + '\n' + code + '\n' + fence
      }
      case 'orderedList':
      case 'bulletList':
      case 'taskList':
        return children.map((item, i) => {
          const prefix = node.type === 'orderedList' ? ((attrs.start ?? 1) + i) + '. ' : '- '
          const box = node.type === 'taskList' ? (item.attrs?.checked ? '[x] ' : '[ ] ') : ''
          const content = (item.content ?? []).map(render).join('\n')
          return prefix + box + content.replace(/\n/g, '\n' + ' '.repeat(prefix.length))
        }).join('\n')
      case 'table': {
        const rows = tableRows(children)
        if (!rows.length) return ''
        const line = (values: string[]) => '| ' + values.join(' | ') + ' |'
        const lines = rows.map(row => line(row.map(cell => render(cell).replace(/\n+/g, '<br>').replace(/(?<!\\)\|/g, '\\|'))))
        const headers = rows[0]
        if (!headers.some(c => c.type === 'tableHeader')) lines.unshift(line(headers.map(() => '')))
        lines.splice(1, 0, line(headers.map(c => c.attrs?.align === 'right' ? '---:' : c.attrs?.align === 'center' ? ':---:' : '---')))
        return lines.join('\n')
      }
      case 'inlineEmoji':
      case 'photo': {
        const id = 'image-' + (images.length + 1)
        images.push('[' + id + ']: ' + photo(node))
        const label = node.type === 'inlineEmoji' ? attrs.name || '表情' : attrs.caption
        return '![' + (label ? escapeText(label) : '图片 ' + images.length) + '][' + id + ']'
      }
      case 'wikiLink': return '[[' + escapeText(reference(node)) + ']]'
      case 'syncBlock':
      case 'card':
      case 'whiteboard': return '> ' + escapeText(reference(node))
      default: return children.map(render).join('\n\n')
    }
  }
  const article = render(body)
  return ['# ' + escapeText(title.replace(/[\r\n]+/g, ' ')), article, images.join('\n')].filter(Boolean).join('\n\n') + '\n'
}
