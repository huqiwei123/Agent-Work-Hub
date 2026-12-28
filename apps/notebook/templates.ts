import type { JSONContent } from '@tiptap/core'
import { dayKey } from '../../packages/shared/model.ts'
import type { Note, NoteTemplate } from './book.ts'
import type { CalloutStyle } from './callouts'

export function variables(now: Date) {
  const date = dayKey(now)
  return {
    日期: date, 星期: '星期' + '日一二三四五六'[now.getDay()],
    时间: now.toTimeString().slice(0, 5),
    年份: date.slice(0, 4), 月份: date.slice(5, 7), 日: date.slice(8),
  }
}
type Values = ReturnType<typeof variables>
const token = /\{\{([^{}\n]+)\}\}/g

export function expand(text: string, values: Values) {
  return text.replace(token, (raw, name) => Object.hasOwn(values, name) ? values[name as keyof Values] : raw)
}

// Formatting can split a single placeholder into several adjacent text nodes.
// Use the opening brace's formatting and preserve marks on the surrounding text.
function fillText(content: JSONContent[], values: Values) {
  for (let start = 0; start < content.length;) {
    if (content[start].type !== 'text') { start++; continue }
    let end = start + 1
    while (content[end]?.type === 'text') end++
    if (end === start + 1) {
      content[start].text = expand(content[start].text!, values)
      start = end
      continue
    }
    const run = content.slice(start, end)
    const text = run.map(n => n.text).join('')
    for (const match of [...text.matchAll(token)].reverse()) {
      const replacement = expand(match[0], values)
      if (replacement === match[0]) continue
      const from = match.index, to = from + match[0].length
      let offset = 0
      for (const node of run) {
        const value = node.text!
        const next = offset + value.length
        if (offset < to && next > from) {
          node.text = value.slice(0, Math.max(0, from - offset)) +
            (offset <= from ? replacement : '') + value.slice(to - offset)
        }
        offset = next
        if (offset >= to) break
      }
    }
    start = end
  }
  return content.filter(n => n.type !== 'text' || n.text)
}

function copyBody(source: Pick<Note, 'id' | 'body'>, id: string, values?: Values, styles?: Set<string>) {
  const body: JSONContent = JSON.parse(JSON.stringify(source.body))
  function visit(node: JSONContent) {
    if (node.type === 'callout') styles?.add(String(node.attrs?.name ?? 'Note').toLowerCase())
    // Self-links follow this copy. External links and synchronized blocks stay linked.
    if ((node.type === 'wikiLink' || node.type === 'syncBlock' || node.type === 'card') && node.attrs?.id === source.id)
      node.attrs.id = id
    if (!node.content) return
    if (values && node.content.some(n => n.type === 'text')) node.content = fillText(node.content, values)
    node.content.forEach(visit)
  }
  visit(body)
  return body
}

export function makeTemplate(note: Note, name: string, font: string, fontSize: number, styles: CalloutStyle[]): NoteTemplate {
  const id = crypto.randomUUID()
  const used = new Set<string>()
  const body = copyBody(note, id, undefined, used)
  const calloutStyles = styles.filter(s => used.has(s.name.toLowerCase()))
    .map(({ name, color, image }) => ({ name, color, image }))
  return {
    id, name: name.trim(), title: note.title, body, cover: note.cover, paper: note.paper, wide: note.wide,
    font: !note.font || note.font === '默认' ? font || '默认' : note.font,
    fontSize: note.fontSize ?? fontSize, tags: note.tags?.slice(),
    calloutStyles: calloutStyles.length ? calloutStyles : undefined,
  }
}

export function fromTemplate(template: NoteTemplate, folder: string, now = new Date()): Note {
  const id = crypto.randomUUID()
  const values = variables(now)
  return {
    id, folder, changed: now.getTime(), createdDay: values.日期, title: expand(template.title, values),
    body: copyBody(template, id, values),
    cover: template.cover, paper: template.paper, wide: template.wide,
    font: template.font, fontSize: template.fontSize,
    tags: template.tags && [...new Set(template.tags.map(tag => expand(tag, values)))],
    calloutStyles: template.calloutStyles?.map(style => ({ ...style })),
  }
}
