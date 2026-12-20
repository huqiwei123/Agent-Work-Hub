export const types = ['文字', '链接', '图片', '代码'] as const
export const colors = ['#8172df', '#467cea', '#129e8c', '#dca034', '#e07064', '#cf66a3']
export type Kind = typeof types[number]
export type Folder = { id: string; name: string; color: string }
export interface Idea {
  id: string
  kind: Kind
  title: string
  url: string
  body: string
  snapshot?: string
  image: string
  color: string
  tags: string[]
  folder: string
  created: number
  updated: number
  favorite: boolean
  archived: boolean
  deleted: boolean
}
export type Library = { items: Idea[]; folders: Folder[]; layout: 'grid' | 'list'; order: string }
export function newIdea(kind: Kind, folder: string, color: string): Idea {
  const now = Date.now()
  return {
    id: crypto.randomUUID(), kind, title: '', url: '', body: '', image: '', color, tags: [], folder,
    created: now, updated: now, favorite: false, archived: false, deleted: false,
  }
}
export function linkKey(value: string) {
  if (!URL.canParse(value)) return ''
  const u = new URL(value)
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return ''
  for (const key of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) u.searchParams.delete(key)
  return u.href
}
export function titleOf(item: Idea) {
  return item.title.trim() || item.body.trim().split('\n')[0].slice(0, 65) ||
    (item.url && URL.canParse(item.url) ? new URL(item.url).hostname : '未命名图片')
}
export function inSection(item: Idea, section: string) {
  if (section === '最近删除') return item.deleted
  if (item.deleted) return false
  if (section === '已归档') return item.archived
  if (item.archived) return false
  if (section === '我的收藏') return item.favorite
  if (section === '未整理') return !item.folder && !item.tags.length
  if (section.startsWith('#')) return item.tags.includes(section.slice(1))
  return section === '全部灵感' || item.folder === section
}
export function renameTag(items: Idea[], tag: string, target: string) {
  for (const i of items) if (i.tags.includes(tag)) {
    i.tags = [...new Set(i.tags.map(t => t === tag ? target : t).filter(Boolean))]
    i.updated = Date.now()
  }
}
export function findIdeas(items: Idea[], section: string, query: string, kind: string, order: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(item => {
    if (!inSection(item, section) || (kind && kind !== item.kind)) return false
    if (!words.length) return true
    const text = [item.title, item.body, item.url, item.snapshot, item.tags.join(' ')].join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  }).sort((a, b) => order === '标题' ? titleOf(a).localeCompare(titleOf(b), 'zh-CN')
    : order === '最早收集' ? a.created - b.created
    : order === '最近修改' ? b.updated - a.updated : b.created - a.created)
}
export function checkImport(raw: any) {
  if (raw?.format !== 'awh-ideas-1' || !Array.isArray(raw.items) || !Array.isArray(raw.folders) ||
    !raw.folders.every((f: Folder) => f && typeof f.name === 'string' && typeof f.id === 'string' && colors.includes(f.color)) ||
    !raw.items.every((i: Idea) => i && typeof i.id === 'string' && i.id && types.includes(i.kind) && colors.includes(i.color) &&
      [i.title, i.url, i.body, i.image, i.folder].every(s => typeof s === 'string') &&
      (i.snapshot === undefined || typeof i.snapshot === 'string') &&
      Array.isArray(i.tags) && i.tags.every(t => typeof t === 'string' && t.trim() && t.length <= 32) &&
      Number.isFinite(i.created) && Number.isFinite(i.updated) &&
      (i.kind === '链接' ? !!linkKey(i.url) : !i.url) && (i.kind !== '图片' || i.image)))
    throw Error('请选择灵感收集导出的 JSON 备份')
  return raw as { items: Idea[]; folders: Folder[] }
}
