import type { JSONContent } from '@tiptap/core'
import { attachmentImageLimit, type NotebookQuery, type NoteReference, type ReadingContent } from '../../packages/shared/agent.ts'
import { label, plain, type Note } from './book.ts'
import { isNoteImage } from '../../packages/shared/creative.ts'
import { visualText } from './noteVisual.ts'

export function customCover(src?: string): src is string {
  return !!src?.startsWith('data:') || isNoteImage(src)
}

export function pictureCount(node: JSONContent): number {
  if (node.type === 'noteVisual' && node.attrs?.layout) {
    const pictures: string[] = []
    visualText(node.attrs.layout, pictures)
    return pictures.length
  }
  return node.type === 'photo' || node.type === 'inlineEmoji' ? 1 : node.content?.reduce((n, child) => n + pictureCount(child), 0) ?? 0
}

// Image references stay in the notebook view until the user asks a question.
function noteText(node: JSONContent, pictures: string[], links: Map<string, string>): string {
  const attrs = node.attrs ?? {}
  const children = node.content?.map(child => noteText(child, pictures, links)) ?? []
  const lines = children.join('\n')
  switch (node.type) {
    case 'noteVisual': return visualText(attrs.layout, pictures)
    case 'text': {
      const href = node.marks?.find(m => m.type === 'link')?.attrs?.href
      return href ? '[' + node.text + '](' + href + ')' : node.text ?? ''
    }
    case 'paragraph': return children.join('')
    case 'heading': return '#'.repeat(attrs.level) + ' ' + children.join('')
    case 'hardBreak': return '\n'
    case 'horizontalRule': return '---'
    case 'blockquote': return '> ' + lines.replaceAll('\n', '\n> ')
    case 'callout': return '> [!' + attrs.name + ']\n> ' + lines.replaceAll('\n', '\n> ')
    case 'orderedList': return children.map((item, i) => (i + (attrs.start ?? 1)) + '. ' + item).join('\n')
    case 'bulletList': return children.map(item => '- ' + item).join('\n')
    case 'taskItem': return (attrs.checked ? '[x] ' : '[ ] ') + lines
    case 'codeBlock': return '```' + (attrs.language ?? '') + '\n' + children.join('') + '\n```'
    case 'table': return '<table>\n' + lines + '\n</table>'
    case 'tableRow': return '<tr>' + children.join('') + '</tr>'
    case 'tableHeader':
    case 'tableCell': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td'
      const span = ['rowspan', 'colspan'].map(key => attrs[key] > 1 ? ' ' + key + '="' + attrs[key] + '"' : '').join('')
      return '<' + tag + span + '>' + lines + '</' + tag + '>'
    }
    case 'columns': return children.map((text, i) => '第' + (i + 1) + '栏\n' + text).join('\n')
    case 'inlineEmoji':
    case 'photo': return '【图' + pictures.push(attrs.src) + '】'
    case 'card': return '【文档链接：' + (links.get(attrs.id) ?? '未提供') + '】'
    case 'whiteboard': return '【引用白板，未附画布】'
    default: return lines
  }
}

type Search = Extract<NotebookQuery, { picks: number[] }>
function keywords({ query, terms }: Search) {
  const words = new Intl.Segmenter('zh', { granularity: 'word' }).segment(query)
  const tokens = Array.from(words, part => part.isWordLike && part.segment.length > 1 ? part.segment : '')
  return [...new Set([query, ...tokens, ...terms].map(w => w.trim().toLowerCase()))]
    .filter(w => w && !/^(帮我|搜索|找到|哪些|什么|文档|笔记|关于|内容|相关|一下|总结|介绍|提到|有关)$/.test(w)).slice(0, 32)
}

async function retrieve(notes: Note[], search: Search, terms: string[], current: () => boolean) {
  const picks = new Map(search.picks.map((n, i) => [n, 5 + 1 / (i + 1)]))
  const matches = []
  // Supplement title matches locally, including notes whose only hit is in a table or code block.
  for (const [index, note] of notes.entries()) {
    if (index % 32 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0))
      if (!current()) throw Error('笔记范围已变化')
    }
    const title = label(note).toLowerCase()
    const body = plain(note.body).toLowerCase()
    let score = picks.get(index) ?? 0
    for (const term of terms) score += (title.includes(term) ? 4 : 0) + (body.includes(term) ? 2 : 0)
    if (score) matches.push({ note, score })
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 24).map(row => row.note)
}

// Prefer the passage with the most distinct query terms, even deep in a long note.
function excerpt(text: string, limit: number, terms: string[]) {
  if (text.length <= limit) return text
  let best = '', score = -1
  for (let start = 0; start < text.length; start += limit - 200) {
    const chunk = text.slice(start, start + limit)
    const lower = chunk.toLowerCase()
    const hits = terms.filter(term => lower.includes(term)).length
    if (hits > score) { score = hits; best = chunk }
  }
  return '（节选）\n' + best
}

export function referencedNotes(available: Note[], references: NoteReference[], currentId?: string) {
  const lookup = new Map(available.filter(n => !n.deleted && n.id !== currentId).map(n => [n.id, n]))
  return references.map(({ id, title }) => {
    const note = lookup.get(id)
    if (!note || label(note) !== title) throw Error('引用的笔记已变化，请重新选择。')
    lookup.delete(id)
    return note
  })
}

export async function notebookContent(
  title: string, selection: string, notes: Note[], links: Map<string, string>, search: Search | undefined,
  image: (key: string) => Promise<string>, current: () => boolean, references?: NoteReference[],
): Promise<ReadingContent> {
  const terms = search ? keywords(search) : []
  const rows = search ? await retrieve(notes, search, terms, current) : notes
  const offset = references ? rows.length - references.length : 0
  const limit = Math.floor(64000 / Math.max(1, rows.length))
  const parts: string[] = []
  const images: string[] = []
  let size = 0
  for (const [i, note] of rows.entries()) {
    if (!current()) throw Error('笔记范围已变化')
    const reference = references?.[i - offset]
    const pictures: string[] = []
    let text = noteText(note.body, pictures, links)
    if (search) text = excerpt(text, limit, terms)
    else if (!reference && customCover(note.cover)) text += '\n封面【图' + pictures.push(note.cover) + '】'
    const numbers = new Map<number, number>()
    for (const [index, key] of pictures.entries()) {
      if (!current()) throw Error('笔记范围已变化')
      if (!text.includes('【图' + (index + 1) + '】') || images.length >= 900) continue
      const url = await image(key).catch(() => '')
      if (!url || size + url.length > attachmentImageLimit) continue
      size += url.length
      numbers.set(index + 1, images.push(url))
    }
    if (pictures.length) {
      const numberImages = (value: string) => value.replace(/【图(\d+)】/g, (mark, n) => {
        if (Number(n) > pictures.length) return mark
        const number = numbers.get(Number(n))
        return number ? '【图' + number + '】' : '【图片未提供】'
      })
      text = numberImages(text)
      if (!search && !reference) selection = numberImages(selection)
    }
    if (reference) parts.push('[' + (i - offset + 1) + '] ' + reference.token + '\n' + text)
    else if (search) parts.push('[' + (i + 1) + '] ' + label(note) + '\n' + text)
    else parts.push(text)
  }
  if (references) {
    const sources = references.map(({ id, title }) => ({ id, title }))
    return { title, selection, body: parts.join('\n\n'), images, sources, referenceScope: offset ? 'note' : 'collection' }
  }
  const sources = search ? rows.map(note => ({ id: note.id, title: label(note) })) : undefined
  const body = search ? '范围内共 ' + notes.length + ' 篇。\n' + (parts.join('\n\n') || '未检索到相关笔记。') : parts[0]
  return { title, selection, body, images, sources }
}
