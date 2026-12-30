import { canInvite } from './assistantPolicy.ts'
import type { AppInfo, AppCall } from './model.ts'
import type { PlanAction } from './planActions.ts'

export type CollaborationDraft = { id: string; hash: string; revision?: string; action: AppCall | PlanAction; ticket?: string }

const names: Record<string, string> = {
  plan: '日程管家', routine: '习惯教练', notebook: '笔记助手', reader: '阅读助手', pdf: 'PDF 阅读助手',
  whiteboard: '白板画师', 'x-feed': 'X 观察员',
}
export function assistantName(app: AppInfo) {
  if (app.builtin && names[app.id]) return names[app.id]
  if (app.id === 'xmind' && app.assistantTools?.some(t => typeof t !== 'string' && t.preview === 'mindmap'))
    return app.name + ' 智能体'
  return app.name + '助手'
}

export function candidates(apps: AppInfo[], source: string, includeBlocked = false) {
  const enabled = apps.filter(app => app.enabled && app.assistant && app.id !== source)
  const labels = enabled.map(assistantName)
  return enabled.map((app, i) => ({
    app, name: labels.indexOf(labels[i]) === labels.lastIndexOf(labels[i]) ? labels[i] : labels[i] + ' [' + app.id + ']',
  })).filter(({ app }) => includeBlocked || canInvite(app))
}

export function assistantToken(prefix: string, apps: AppInfo[], source?: string) {
  const token = prefix.match(/(?<![\w.%+@-])@[^@\n]*$/)?.[0]
  if (token && source && mentions(token, apps, source).some(m => m.end < token.length)) return
  return token
}

// Parse only the user's original question. Never inspect article text, filenames or model output for recipients.
export function mentions(text: string, apps: AppInfo[], source: string, sending = false) {
  const options = candidates(apps, source, sending).sort((a, b) => b.name.length - a.name.length)
  const matches: { app: AppInfo; start: number; end: number }[] = []
  for (const match of text.matchAll(/(?<![\w.%+@-])@/g)) {
    const start = match.index
    if (start < (matches.at(-1)?.end ?? 0)) continue
    const row = options.find(({ name }) => text.startsWith(name, start + 1) &&
      !/[\w.]/.test(text[start + 1 + name.length] ?? ''))
    if (row && !canInvite(row.app)) throw Error(row.name + ' 已停用或不接受协作邀请，请移除点名后再发送。')
    if (row) matches.push({ app: row.app, start, end: start + 1 + row.name.length })
  }
  return matches
}
