import { basename, isAbsolute, normalize, relative } from 'node:path'
import type { HistoryTurn, Item, Model, Project, Thread } from '../packages/shared/codex.ts'
import type { CodexRpc } from './codexRpc.ts'

type RecordData = Record<string, any>
const clean = (s: unknown) => typeof s === 'string' ? s : ''
export const pinSection = (s: RecordData) => ['Pinned', '置顶', '已置顶'].includes(s?.name)
export function localPath(path: string) {
  if (!path || !isAbsolute(path)) return ''
  return normalize(process.platform === 'win32' ? path.replace(/^\\\\\?\\(?=[A-Za-z]:)/, '') : path)
}
export function pathKey(path: string) {
  return process.platform === 'win32' ? localPath(path).toLowerCase() : localPath(path)
}
export function project(value: RecordData): Project {
  return { id: value.id, name: value.name, roots: value.roots.map((r: RecordData) => localPath(r.path)).filter(Boolean) }
}

export function thread(value: RecordData, projects: Map<string, Project>, nativeProjects = false): Thread {
  const cwd = localPath(value.cwd)
  let owner = projects.get(value.projectId)
  if (!owner && cwd) {
    let best = 0
    for (const p of projects.values()) for (const root of p.roots) {
      if (root.length <= best) continue
      const diff = relative(root, cwd)
      if (!diff || (!diff.startsWith('..') && !isAbsolute(diff))) {
        best = root.length
        owner = p
      }
    }
  }
  if (!owner) {
    const id = nativeProjects ? 'other' : 'local:' + pathKey(cwd)
    owner = nativeProjects ? { id, name: '其他聊天', roots: [] } :
      { id, name: basename(cwd) || cwd || '其他聊天', roots: cwd ? [cwd] : [] }
    projects.set(id, owner)
  }
  return {
    id: value.id, cwd, project: owner.id, active: value.status?.type === 'active',
    title: (clean(value.name) || clean(value.preview)).trim().split('\n')[0].slice(0, 160) || '新聊天',
    updated: value.updatedAt, model: value.model ?? undefined, effort: value.reasoningEffort ?? undefined,
    fork: !!value.forkedFromId, pinned: pinSection(value.section),
  }
}

export function displayItem(raw: RecordData): Item | undefined {
  const id = raw.id
  if (raw.type === 'userMessage') {
    const content = raw.content ?? []
    return {
      id, kind: 'user',
      text: content.map((c: RecordData) => c.type === 'text' ? clean(c.text)
        : c.type === 'localImage' ? '[图片] ' + basename(c.path || '') : clean(c.name)).filter(Boolean).join('\n'),
      images: content.filter((c: RecordData) => c.type === 'image' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(c.url))
        .map((c: RecordData) => c.url),
    }
  }
  if (raw.type === 'agentMessage') return { id, kind: 'reply', text: clean(raw.text) }
  const status = raw.status
  if (raw.type === 'commandExecution') return {
    id, kind: 'command', text: clean(raw.command), status, detail: clean(raw.aggregatedOutput).slice(-16000),
  }
  if (raw.type === 'fileChange') return {
    id, kind: 'file', status,
    changes: raw.changes.map((c: RecordData) => {
      const diff = clean(c.diff)
      return { path: c.path, diff: diff.slice(0, 16000),
        added: diff.match(/^\+(?!\+\+)/gm)?.length ?? 0, removed: diff.match(/^-(?!--)/gm)?.length ?? 0 }
    }),
    text: raw.changes.map((c: RecordData) => basename(c.path)).join('、'),
    detail: raw.changes.map((c: RecordData) => c.path + '\n' + clean(c.diff)).join('\n').slice(0, 48000),
  }
  if (raw.type === 'webSearch') return { id, kind: 'tool', text: '搜索 ' + clean(raw.query), status }
  if (raw.type === 'mcpToolCall' || raw.type === 'dynamicToolCall')
    return { id, kind: 'tool', text: [raw.server, raw.tool].filter(Boolean).join(' · '), status }
}

export async function history(rpc: CodexRpc, threadId: string, cursor?: string, limit = 8) {
  const page = await rpc.call('thread/turns/list', { threadId, cursor, itemsView: 'full', sortDirection: 'desc', limit })
  const turns: HistoryTurn[] = page.data.reverse().map((t: RecordData) => ({
    id: t.id, status: t.status, items: t.items.map(displayItem).filter(Boolean), error: t.error?.message, completed: t.completedAt,
  }))
  return { turns, cursor: page.nextCursor ?? undefined }
}

export async function pages(rpc: CodexRpc, method: string, params: object = {}) {
  const rows: RecordData[] = []
  let cursor: string | undefined
  const seen = new Set<string>()
  do {
    const page = await rpc.call(method, { ...params, cursor, limit: 100 })
    rows.push(...page.data)
    cursor = page.nextCursor
    if (cursor && seen.has(cursor)) throw Error('Codex 列表未能加载完整，请刷新。')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return rows
}

export async function models(rpc: CodexRpc): Promise<Model[]> {
  const { config } = await rpc.call('config/read', { includeLayers: false })
  return (await pages(rpc, 'model/list')).filter(m => !m.hidden).map(m => ({
    id: m.model, name: m.displayName || m.model, efforts: m.supportedReasoningEfforts.map((e: RecordData) => e.reasoningEffort),
    defaultEffort: (config.model === m.model && config.model_reasoning_effort) || m.defaultReasoningEffort,
    primary: config.model ? config.model === m.model : !!m.isDefault,
    fast: m.additionalSpeedTiers?.includes('fast') || m.serviceTiers?.some((t: RecordData) => t.id === 'priority'),
  }))
}
