import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { newSheet, topic, type Sheet, type Structure, type Topic } from '../../packages/mindmap/map.ts'

const classes: Record<Structure, string> = {
  思维导图: 'map.clockwise', 逻辑图: 'logic.right', 左向逻辑图: 'logic.left', 组织结构图: 'org-chart.down',
  树形图: 'tree.right', 括号图: 'brace.right', 时间轴: 'timeline.horizontal', 鱼骨图: 'fishbone.right',
}

export function exportXmind(sheet: Sheet) {
  function encode(t: Topic): object {
    return {
      id: t.id, class: 'topic', title: t.text,
      structureClass: t === sheet.root ? 'org.xmind.ui.' + classes[sheet.structure] : undefined,
      branch: t.folded ? 'folded' : undefined,
      notes: t.note ? { plain: { content: t.note } } : undefined,
      children: t.children.length ? { attached: t.children.map(encode) } : undefined,
    }
  }
  const content = [{
    id: sheet.id, class: 'sheet', title: sheet.name, rootTopic: encode(sheet.root),
    relationships: sheet.relations.map(r => ({
      id: crypto.randomUUID(), class: 'relationship', end1Id: r.from, end2Id: r.to, title: r.label,
    })),
  }]
  return zipSync({
    'content.json': strToU8(JSON.stringify(content)),
    'metadata.json': strToU8(JSON.stringify({ creator: { name: 'AWH' }, activeSheetId: sheet.id })),
    'manifest.json': strToU8(JSON.stringify({ 'file-entries': { 'content.json': {}, 'metadata.json': {} } })),
  })
}

export function importXmind(bytes: Uint8Array): Sheet[] {
  let seen = false
  const files = unzipSync(bytes, { filter(entry) {
    if (entry.name !== 'content.json') return false
    if (seen || entry.originalSize > 8 * 1024 * 1024) throw Error('内容文件重复或超过 8 MB。')
    seen = true
    return true
  } })
  if (!files['content.json']) throw Error('仅支持含 content.json 的新版 XMind 文件。')
  const pages = JSON.parse(strFromU8(files['content.json']))
  if (!Array.isArray(pages) || !pages.length || pages.length > 100) throw Error('无法读取工作表，最多支持 100 张。')
  let total = 0
  return pages.map(page => {
    const ids = new Map<string, string>()
    function decode(source: any, depth: number): Topic {
      if (++total > 3000 || depth > 32) throw Error('文件超过 3000 个主题或 32 级分支。')
      const children = source?.children?.attached ?? []
      if (!source || !Array.isArray(children)) throw Error('无效的主题结构。')
      const text = String(source.title ?? '').replace(/[\r\n]+/g, ' ').trim()
      if (text.length > 500) throw Error('导入的单个主题不能超过 500 字。')
      const t = topic(text || '未命名主题')
      if (typeof source.id === 'string') ids.set(source.id, t.id)
      if (typeof source.notes?.plain?.content === 'string') t.note = source.notes.plain.content
      t.children = children.map(c => decode(c, depth+1))
      if (source.branch === 'folded' && t.children.length) t.folded = true
      return t
    }
    const root = decode(page?.rootTopic, 0)
    const structure = (Object.keys(classes) as Structure[]).find(key =>
      'org.xmind.ui.' + classes[key] === page.rootTopic.structureClass)
    const sheet = newSheet(String(page.title || root.text).slice(0, 80), structure)
    sheet.root = root
    for (const link of page.relationships ?? []) {
      const from = ids.get(link.end1Id), to = ids.get(link.end2Id)
      if (from && to && from !== to)
        sheet.relations.push({ from, to, label: String(link.title || '联系').slice(0, 24) })
    }
    return sheet
  })
}
