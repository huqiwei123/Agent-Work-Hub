import type { Sealed } from '../../packages/shared/sealed'
import type { JSONContent } from '@tiptap/core'

export type Note = {
  id: string
  title: string
  folder: string
  body: JSONContent
  cover?: string
  paper?: string
  font?: string
  wide?: boolean
  star?: boolean
  day?: string
  deleted?: boolean
  changed: number
}
export type Book = { notes: Note[]; folders: string[]; current: string; encrypted?: Sealed }

export function newNote(folder = '', day?: string): Note {
  return {
    id: crypto.randomUUID(), folder, day, title: day ? dateTitle(day) : '',
    body: { type: 'doc', content: [{ type: 'paragraph' }] }, changed: Date.now(),
  }
}
export function dateTitle(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', { dateStyle: 'full' })
}
export function label(note: Note) {
  return note.title.trim() || '无标题文档'
}
export function plain(node: JSONContent): string {
  return node.text ?? node.content?.map(plain).join(node.type === 'paragraph' ? '' : ' ') ?? ''
}
export function tasks(node: JSONContent): JSONContent[] {
  const children = node.content?.flatMap(tasks) ?? []
  return node.type === 'taskItem' ? [node, ...children] : children
}
export function references(node: JSONContent, id: string): boolean {
  return (node.type === 'card' && node.attrs?.id === id) || !!node.content?.some(child => references(child, id))
}
export function moveFolder(book: Book, from: string, to: string) {
  for (const note of book.notes) if (note.folder === from) note.folder = to
  if (to) book.folders[book.folders.indexOf(from)] = to
  else book.folders = book.folders.filter(name => name !== from)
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
  return { notes: [trip, lake, sunset], folders: [folder], current: trip.id }
}
