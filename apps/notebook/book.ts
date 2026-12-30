import type { Sealed } from '../../packages/shared/sealed'
import type { JSONContent } from '@tiptap/core'
import type { CalloutStyle } from './callouts'
import { dayKey } from '../../packages/shared/model.ts'
import { visualText } from './noteVisual.ts'

export type Note = {
  id: string
  title: string
  folder: string
  folderOrder?: number
  body: JSONContent
  readOnly?: boolean
  tags?: string[]
  cover?: string
  paper?: string
  font?: string
  fontSize?: number
  calloutStyles?: CalloutStyle[]
  wide?: boolean
  star?: boolean
  day?: string
  createdDay?: string
  editDays?: string[]
  deleted?: boolean
  archived?: boolean
  changed: number
}
export type NoteTemplate = Pick<Note, 'id' | 'title' | 'body' | 'cover' | 'paper' | 'font' | 'fontSize' | 'wide' | 'tags' | 'calloutStyles'> & { name: string }
export type Folder = { id: string; name: string; parent?: string; archived?: boolean }
export type FolderPath = Folder & { ancestors: Folder[] }
export type CustomEmoji = { src: string; name: string }
export type FolderDrop = 'before' | 'inside' | 'after'
export type Book = {
  notes: Note[]
  emojis?: CustomEmoji[]
  recentIds?: string[]
  pinnedIds?: string[]
  foldersCollapsed?: boolean
  pinnedCollapsed?: boolean
  recentCollapsed?: boolean
  templates?: NoteTemplate[]
  folders: Folder[]
  current: string
  encrypted?: Sealed
  oldestFirst?: boolean
  graphPreviews?: boolean
  folderSort?: Record<string, 'latest' | 'oldest'>
}
export type SavedBook = Omit<Book, 'folders'> & { folders: (Folder | string)[] }
export const otherFolder: FolderPath = { id: '', name: '其他', ancestors: [] }

export function readBook(saved?: SavedBook): Book {
  if (!saved) return firstBook()
  // Old notes and assistant conversations used the folder name as their key.
  const folders = saved.folders.filter(f => f !== otherFolder.name)
    .map(f => typeof f === 'string' ? { id: f, name: f } : f)
  const ids = new Set(folders.map(f => f.id))
  const notes = saved.notes.map(n => n.folder === '' || ids.has(n.folder) ? n : { ...n, folder: '' })
  return { ...saved, folders, notes }
}

export function folderTree(folders: Folder[]) {
  const children = new Map<string | undefined, Folder[]>()
  for (const f of folders) {
    if (!children.has(f.parent)) children.set(f.parent, [])
    children.get(f.parent)!.push(f)
  }
  const rows: FolderPath[] = []
  function visit(parent: string | undefined, ancestors: Folder[]) {
    for (const f of children.get(parent) ?? []) {
      rows.push({ ...f, ancestors })
      visit(f.id, [...ancestors, f])
    }
  }
  visit(undefined, [])
  return rows
}

export function folderTaken(folders: Folder[], name: string, parent?: string, except?: string) {
  return name === '加密文件夹' || (!parent && name === otherFolder.name) ||
    folders.some(f => f.parent === parent && f.name === name && f.id !== except)
}

export function moveFolder(folders: Folder[], from: string, to: FolderPath, edge: FolderDrop) {
  const source = folders.find(f => f.id === from)
  const parent = edge === 'inside' ? to.id : to.parent
  if (!source || !to.id || to.id === from || to.ancestors.some(f => f.id === from) ||
      folderTaken(folders, source.name, parent, from)) return false
  folders.splice(folders.indexOf(source), 1)
  source.parent = parent
  const index = edge === 'inside' ? folders.length : folders.findIndex(f => f.id === to.id) + Number(edge === 'after')
  folders.splice(index, 0, source)
  return true
}

export function removeFolder(book: Book, id: string) {
  const folders = book.folders
  const folder = folders.find(f => f.id === id)
  if (!folder) return
  const children = folders.filter(f => f.parent === id)
  for (const child of children) folders.splice(folders.indexOf(child), 1)
  let index = folders.indexOf(folder)
  folders.splice(index, 1)
  for (const child of children) {
    const name = child.name
    let suffix = 2
    while (folderTaken(folders, child.name, folder.parent)) child.name = name + ' ' + suffix++
    child.parent = folder.parent
    folders.splice(index++, 0, child)
  }
  delete book.folderSort?.['f:' + id]
  for (const note of book.notes) if (note.folder === id) {
    note.folder = ''
    delete note.folderOrder
  }
}

// Use the full folder, even when the visible list is filtered. Keep edit times intact.
export function reorderNotes(items: Note[], source: Note, target: Note, after: boolean) {
  if (source === target || !items.includes(source) || !items.includes(target)) return
  const next = items.filter(item => item !== source)
  next.splice(next.indexOf(target) + Number(after), 0, source)
  next.forEach((item, index) => { item.folderOrder = index })
}

export const fontSizes = { min: 14, max: 22, base: 16 }
export function noteFontSize(size: unknown, fallback = fontSizes.base) {
  if (typeof size !== 'number' || !Number.isInteger(size)) return fallback
  return Math.min(fontSizes.max, Math.max(fontSizes.min, size))
}

export function newNote(folder = '', day?: string, cover = 'ink'): Note {
  const now = new Date()
  return {
    id: crypto.randomUUID(), folder, day, title: day ? dateTitle(day) : '', cover, paper: '随封面',
    body: { type: 'doc', content: [{ type: 'paragraph' }] }, createdDay: dayKey(now), changed: now.getTime(),
  }
}
export function dateTitle(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', { dateStyle: 'full' })
}
export function label(note: Note) {
  return note.title.trim() || '无标题文档'
}
export function plain(node: JSONContent): string {
  if (node.type === 'noteVisual' && node.attrs?.layout) return visualText(node.attrs.layout)
  if (node.type === 'attachment') return node.attrs?.name ?? ''
  if (node.type === 'photo') return node.attrs?.caption ?? ''
  if (node.type === 'inlineEmoji') return '[' + (node.attrs?.name || '表情') + ']'
  if (['inlineMath', 'blockMath', 'mermaid'].includes(node.type!)) return node.attrs?.source ?? ''
  return node.text ?? node.content?.map(plain).join(node.type === 'paragraph' ? '' : ' ') ?? ''
}
export function tasks(node: JSONContent): JSONContent[] {
  const children = node.content?.flatMap(tasks) ?? []
  return node.type === 'taskItem' ? [node, ...children] : children
}
export function referenceId(node: JSONContent): string | undefined {
  if (node.type === 'card' || node.type === 'wikiLink' || node.type === 'syncBlock') return node.attrs?.id
}
export function references(node: JSONContent, id: string): boolean {
  return referenceId(node) === id || !!node.content?.some(child => references(child, id))
}
function text(value: string, mark?: string): JSONContent {
  return { type: 'text', text: value, marks: mark ? [{ type: mark }] : undefined }
}
function paragraph(value: string) {
  return { type: 'paragraph', content: [text(value)] }
}
function heading(value: string) {
  return { type: 'heading', attrs: { level: 2 }, content: [text(value)] }
}

export function firstBook(): Book {
  const folder = '旅行手记'
  const trip = newNote(folder), lake = newNote(folder), sunset = newNote(folder)
  trip.title = '去山里过个周末'
  trip.cover = 'hills'
  trip.star = true
  trip.body.content = [
    { type: 'paragraph', content: [
      text('这个周末，想把时间留给'), text('山风、湖水和日落', 'highlight'),
      text('。沿小路慢慢走，看见喜欢的风景就停下来画张明信片。'),
    ] },
    heading('沿途停靠'),
    { type: 'card', attrs: { id: lake.id } },
    { type: 'card', attrs: { id: sunset.id } },
    heading('出发前'),
    { type: 'taskList', content: ['订好山脚下的民宿', '给相机充电，清空存储卡', '带上速写本、铅笔和水彩'].map((item, i) =>
      ({ type: 'taskItem', attrs: { checked: !i }, content: [paragraph(item)] })) },
    { type: 'horizontalRule' },
    { type: 'blockquote', content: [paragraph('回来的路上，给未来的自己寄一张明信片。')] },
  ]
  lake.title = '清晨的湖畔'
  lake.cover = 'lake'
  lake.body.content = [
    paragraph('天刚亮就从民宿出发，沿着松林走到湖边。带一壶热咖啡，等第一艘白帆经过。'),
    heading('想画下来的颜色'),
    { type: 'bulletList', content: ['松针背光时的墨绿', '水面上碎银一样的光', '远山最淡的一层蓝'].map(item =>
      ({ type: 'listItem', content: [paragraph(item)] })) },
  ]
  sunset.title = '山脊上的落日'
  sunset.cover = 'sunset'
  sunset.body.content = [
    paragraph('沿草坡上的石阶走到观景台，找一块平坦的石头坐下。'),
    { type: 'blockquote', content: [paragraph('等太阳完全落下去，再多留十分钟。')] },
    paragraph('这一次想试着用三张照片，记录同一片山谷从金色变成蓝紫色的过程。'),
  ]
  return { notes: [trip, lake, sunset], folders: [{ id: folder, name: folder }], current: trip.id }
}
