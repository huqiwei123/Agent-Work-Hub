import { previewElements } from '../apps/whiteboard/preview.ts'
import { label, type Book as Notebook } from '../apps/notebook/book.ts'
import { titleOf, type Library } from '../apps/ideas/library.ts'
import { visibleStories } from '../apps/reader/visible.ts'
import { recommendationByUrl, type Reader, type Story } from '../apps/reader/feeds.ts'
import { bounds, pathFor, resolved, wire, wirePath, type Boards } from '../apps/whiteboard/scene.ts'
import { completed, priorities, type Projects } from '../apps/projects/project.ts'
import type { Preferences } from '../apps/devtools/catalog.ts'
import { volume, type Book } from '../apps/ledger/book.ts'
import { isChecklist, type WidgetId } from '../packages/shared/widgets.ts'
import { dayKey, type Item } from '../packages/shared/model.ts'
import { isCreativeApp } from '../packages/shared/creative.ts'
import type { Workspace } from './workspace.ts'

function checklist(rows: unknown): Item[] {
  if (rows === null) return []
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.id === 'string' &&
    typeof r.title === 'string' && (r.body == null || typeof r.body === 'string')))
    throw Error('无法识别清单数据')
  return rows
}

export function checkFromWidget(ws: Workspace, id: string, hash: string, item: string) {
  const { info } = ws.app(id)
  if (!isChecklist(info) || info.hash !== hash) throw Error('清单已变更，请重新打开组件台')
  const rows = checklist(ws.storage(id, false))
  const row = rows.find(r => r.id === item)
  if (!row) throw Error('这条记录已移除')
  const days = new Set(row.body?.split(',').filter(Boolean))
  const today = dayKey()
  if (!days.delete(today)) days.add(today)
  row.body = [...days].join(',')
  ws.storage(id, true, rows)
  return rows
}

function readerLatest(reader: Reader | undefined, limit: number) {
  const sources = (reader?.feeds ?? []).filter(f => f.star).map(f => ({
    id: f.id, name: f.name, group: f.group,
    url: recommendationByUrl.has(f.url) ? f.url : '',
    icon: f.icon?.startsWith('data:image/webp;base64,') ? f.icon : undefined,
    unread: 0, items: [] as Pick<Story, 'id' | 'title' | 'read' | 'time'>[],
  }))
  const byId = new Map(sources.map(source => [source.id, source]))
  const stories = reader && sources.length
    ? visibleStories(reader.items.filter(i => byId.has(i.feed)), reader.muted).sort((a, b) => b.time - a.time)
    : []
  for (const story of stories) {
    const source = byId.get(story.feed)!
    if (!story.read) source.unread++
    if (source.items.length < limit)
      source.items.push({ id: story.id, title: story.title, read: story.read, time: story.time })
  }
  sources.sort((a, b) => (b.items[0]?.time ?? 0) - (a.items[0]?.time ?? 0))
  return { kind: 'reader' as const, sources, unread: sources.reduce((n, s) => n + s.unread, 0) }
}

// Summarize in the data service. Do not transfer full documents or account histories to the board.
export function widgetSummary(ws: Workspace, id: string, hash: string, today = dayKey(), widget?: WidgetId) {
  const { info } = ws.app(id)
  if (info.hash !== hash) throw Error('应用已更新，请重新打开组件台')
  if (isChecklist(info)) {
    const items = checklist(ws.widgetData(id)).map(row => ({
      id: row.id, title: row.title, checked: !!row.body?.split(',').includes(today),
    }))
    return { kind: 'checklist' as const, done: items.filter(i => i.checked).length, items }
  }
  if (!isCreativeApp(info) && !(info.builtin && id === 'notebook')) return { kind: 'local' as const }
  const raw = ws.widgetData(id)
  if (id === 'notebook') {
    const notes = (raw as Notebook[])[0]?.notes.filter(n => !n.deleted) ?? []
    const items = notes.sort((a,b) => b.changed - a.changed).slice(0, 3)
      .map(n => ({ id: n.id, title: label(n), changed: n.changed }))
    return { kind: 'notebook' as const, items }
  }
  const data = Array.isArray(raw) && !raw.length ? undefined : raw
  if (data && data.version !== 1) throw Error('无法识别应用数据')
  switch (id) {
    case 'ideas': {
      const items = (data as Library | undefined)?.items.filter(i => !i.archived && !i.deleted) ?? []
      const latest = items.sort((a,b) => b.created - a.created).slice(0, 2)
        .map(i => ({ id: i.id, title: titleOf(i).slice(0, 120), type: i.kind }))
      return { kind: 'ideas' as const, items: latest, total: items.length }
    }
    case 'reader':
      return readerLatest(data as Reader | undefined, widget === 'reader:latest' ? 10 : 3)
    case 'whiteboard': {
      const boards = data as Boards | undefined
      const board = boards?.boards.find(b => b.id === boards.current)
      const elements = board ? previewElements(board) : []
      const visible = resolved(elements).slice(-200)
      const shapes = visible.map(el => {
        const { kind, x, y, w, h, fill, stroke } = el
        if (wire(el)) return { kind, x, y, w, h, fill, stroke, path: wirePath(el), text: '' }
        const path = kind === 'pen' && el.points && el.points.length <= 300 ? pathFor(el) : ''
        const text = kind === 'image' ? '图片' : el.text.trim().split('\n')[0].slice(0, 8)
        return { kind, x, y, w, h, fill, stroke, path, text }
      })
      return { kind: 'whiteboard' as const, name: board?.name || '我的白板', total: elements.length,
        shapes, box: bounds(visible) }
    }
    case 'projects': {
      const list = data as Projects | undefined
      const project = list?.projects.find(p => p.id === list.current && !p.archived)
        ?? list?.projects.find(p => !p.archived)
      const tasks = project?.tasks.filter(t => !t.archived) ?? []
      const todo = project ? tasks.filter(t => !completed(project, t)) : []
      const items = todo.sort((a,b) => (a.due || 'z').localeCompare(b.due || 'z') ||
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority)).slice(0, 2)
        .map(t => ({ id: t.id, title: t.title, due: t.due, priority: t.priority }))
      return { kind: 'projects' as const, project: project?.id || '', name: project?.name || '我的项目',
        items, total: tasks.length, done: tasks.length - todo.length }
    }
    case 'devtools':
      return { kind: 'devtools' as const, favorites: (data as Preferences | undefined)?.favorites ?? [] }
    case 'ledger': {
      const book = data as Book | undefined
      const month = today.slice(0, 7)
      const rows = book?.entries.filter(t => t.date.startsWith(month)) ?? []
      const amounts = book?.mask ? null : {
        income: volume(rows, '收入'), expense: volume(rows, '支出'),
        budget: book?.budgets.reduce((n,b) => n + (b.month === month ? b.cents : 0), 0) ?? 0,
      }
      return { kind: 'ledger' as const, amounts, total: rows.length }
    }
    default: return { kind: 'local' as const }
  }
}

export type WidgetSummary = ReturnType<typeof widgetSummary>
