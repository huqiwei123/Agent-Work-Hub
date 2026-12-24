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
  description?: string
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
  return item.title.trim() || (item.url && URL.canParse(item.url) ? new URL(item.url).hostname : '') ||
    item.body.trim().split('\n')[0].slice(0, 65) || '未命名图片'
}

// Skip code and URLs before looking for tags, including fragments and escaped hashes.
const tokens = /```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+|(?<![\p{L}\p{N}_\\#])#([\p{L}\p{N}_][\p{L}\p{N}_+&/-]*)/giu
export function inlineTags(body: string) {
  const result = new Set<string>()
  for (const [, tag] of body.matchAll(tokens)) {
    if (tag && tag.length <= 32 && !tag.endsWith('/') && !tag.includes('//')) result.add(tag)
  }
  return [...result]
}
export function memoContent(value: string) {
  const text = value.trim()
  const first = text.split(/\s/, 1)[0]
  const url = linkKey(first) ? first : ''
  const body = text.slice(url.length).trim()
  return { url, body, tags: inlineTags(body) }
}
export function bodyParts(item: Idea) {
  const parts: { text: string; tag?: string }[] = []
  let start = 0
  if (item.kind !== '代码' && item.tags.length) for (const match of item.body.matchAll(tokens)) {
    if (!match[1] || !item.tags.includes(match[1])) continue
    if (match.index > start) parts.push({ text: item.body.slice(start, match.index) })
    parts.push({ text: match[0], tag: match[1] })
    start = match.index + match[0].length
  }
  if (start < item.body.length) parts.push({ text: item.body.slice(start) })
  return parts
}
export function tagCounts(items: Idea[]) {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (item.deleted || item.archived) continue
    const seen = new Set<string>()
    for (const tag of item.tags) {
      seen.add(tag)
      for (let i = tag.indexOf('/'); i > 0; i = tag.indexOf('/', i + 1)) seen.add(tag.slice(0, i))
    }
    for (const t of seen) counts.set(t, (counts.get(t) || 0) + 1)
  }
  return counts
}
function under(tag: string, parent: string) {
  return tag === parent || tag.startsWith(parent + '/')
}
export function inSection(item: Idea, section: string) {
  if (section === '最近删除') return item.deleted
  if (item.deleted) return false
  if (section === '已归档') return item.archived
  if (item.archived) return false
  if (section === '我的收藏') return item.favorite
  if (section === '未整理') return !item.folder && !item.tags.length
  if (section.startsWith('#')) return item.tags.some(t => under(t, section.slice(1)))
  return section === '全部灵感' || item.folder === section
}
export function renameTag(items: Idea[], tag: string, target: string) {
  const change = (t: string) => under(t, tag) ? target && target + t.slice(tag.length) : t
  const rows = items.filter(i => i.tags.some(t => under(t, tag)))
  if (rows.some(i => i.tags.some(t => change(t).length > 32))) return false
  for (const i of rows) {
    i.body = bodyParts(i).map(p => p.tag && under(p.tag, tag) ? (target ? '#' + change(p.tag) : p.tag) : p.text).join('')
    i.tags = [...new Set(i.tags.map(change).filter(Boolean))]
    i.updated = Date.now()
  }
  return true
}
export function findIdeas(items: Idea[], section: string, query: string, kind: string, order: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(item => {
    if (!inSection(item, section) || (kind && kind !== item.kind)) return false
    if (!words.length) return true
    const text = [item.title, item.body, item.url, item.description, item.snapshot, item.tags.join(' ')].join(' ').toLowerCase()
    return words.every(word => word.startsWith('#') && word.length > 1
      ? item.tags.some(t => under(t.toLowerCase(), word.slice(1))) : text.includes(word))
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
      (i.description === undefined || typeof i.description === 'string') &&
      Array.isArray(i.tags) && i.tags.every(t => typeof t === 'string' && t.trim() && t.length <= 32) &&
      Number.isFinite(i.created) && Number.isFinite(i.updated) &&
      (i.kind === '链接' ? !!linkKey(i.url) : !i.url) && (i.kind !== '图片' || i.image)))
    throw Error('请选择灵感收集导出的 JSON 备份')
  return raw as { items: Idea[]; folders: Folder[] }
}
