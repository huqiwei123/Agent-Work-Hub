import { copyOf, exportAs, readText, uid } from '../../packages/sdk/desk'
import { inlineImage, unpackImage } from '../../packages/sdk/images'
import { checkImport, colors, linkKey, newIdea, type Folder, type Idea, type Library } from './library'

export async function backup(items: Idea[], folders: Folder[]) {
  const rows = copyOf(items)
  for (const item of rows) if (item.image) item.image = await inlineImage(item.image)
  await exportAs('灵感收集.json', JSON.stringify({ format: 'awh-ideas-1', items: rows, folders }))
}

export async function readLibrary(file: File, library: Library) {
  const folders: Folder[] = []
  const items: Idea[] = []
  const links = new Set(library.items.filter(i => !i.deleted && i.url).map(i => linkKey(i.url)))
  const keys = new Set(library.items.map(i => i.id))
  function folder(name: string, color = colors[folders.length % colors.length]) {
    const title = name.trim().slice(0, 60)
    if (!title) return ''
    const current = [...library.folders, ...folders].find(f => f.name === title)
    if (current) return current.id
    const id = uid()
    folders.push({ id, name: title, color })
    return id
  }
  const text = await readText(file, 96)
  if (/\.json$/i.test(file.name)) {
    const data = checkImport(JSON.parse(text))
    const map = new Map(data.folders.map(f => [f.id, folder(f.name, f.color)]))
    for (const i of data.items) {
      if (keys.has(i.id) || (i.url && links.has(linkKey(i.url)))) continue
      keys.add(i.id)
      if (i.url) links.add(linkKey(i.url))
      const image = i.image ? await unpackImage(i.image) : ''
      items.push({
        ...newIdea(i.kind, map.get(i.folder) || '', i.color),
        id: typeof i.id === 'string' && /^[a-z0-9-]{36}$/.test(i.id) ? i.id : uid(),
        body: i.body, title: i.title, image, url: i.url, snapshot: i.snapshot, description: i.description, tags: i.tags, created: i.created,
        updated: i.updated, archived: !!i.archived, favorite: !!i.favorite, deleted: !!i.deleted,
      })
    }
  } else {
    const doc = new DOMParser().parseFromString(text, 'text/html')
    const nodes = doc.querySelectorAll('a[href]')
    if (!nodes.length) throw Error('没有找到浏览器书签')
    for (const a of nodes) {
      const key = linkKey(a.getAttribute('href') || '')
      if (!key || links.has(key)) continue
      links.add(key)
      const group = a.closest('dl')?.parentElement?.querySelector(':scope > h3')?.textContent || ''
      const row = newIdea('链接', folder(group), colors[1])
      const added = Number(a.getAttribute('add_date')) * 1000
      if (added > 0 && added <= Date.now()) row.created = row.updated = added
      row.url = key
      row.title = a.textContent?.trim().slice(0, 240) || ''
      items.push(row)
    }
  }
  return { items, folders }
}
