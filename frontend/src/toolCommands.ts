import type { AppInfo, AssistantTool } from '../../packages/shared/model.ts'
import { mentions } from '../../packages/shared/collaboration.ts'
import { toolDefinition } from '../../packages/shared/planActions.ts'

const labels: Record<string, string> = {
  plan_find_tasks: '查询任务',
  plan_create_task: '新建任务',
  plan_create_tasks: '批量新建任务',
  plan_update_task: '修改任务',
  plan_schedule_today: '安排今日日程',
  plan_cancel_task: '取消日程',
  plan_delete_task: '删除任务',
  plan_complete_task: '标记完成',
  plan_reopen_task: '撤销完成',
  routine_create_habit: '新建习惯',
  notebook_create: '新建笔记',
  notebook_edit: '编辑笔记',
  notebook_delete: '删除笔记',
  whiteboard_create: '创建白板',
  xmind_create: '新建思维导图',
}

export function toolLabel(app: AppInfo, name: string) {
  return app.builtin && Object.hasOwn(labels, name) ? labels[name] : undefined
}

export function toolOptions(app: AppInfo, tools: AssistantTool[]) {
  return tools.map(tool => {
    const { name, description } = toolDefinition(tool)
    return { name: '/' + (toolLabel(app, name) ?? name), tool: name, description }
  })
}

// A slash in a URL, date or file path is not a command.
export function slashToken(prefix: string) {
  return prefix.match(/(?<![\w@./:\\-])\/[^\s/，。！？、；：（）]*$/u)?.[0]
}

// Keep the highlighted text and the tool dispatched on send in sync.
function commandMatches(input: string, options: ReturnType<typeof toolOptions>, skill?: string) {
  const matches: { start: number; end: number; name: string }[] = []
  if (!options.length || !input.includes('/')) return matches
  for (const match of input.matchAll(/(?<![\w@./:\\-])\/[^\s/，。！？、；：（）]+(?=$|[\s，。！？、；：（）])/gu)) {
    const token = match[0]
    const start = match.index
    if (!start && token === skill) continue
    const option = options.find(row => row.name === token || '/' + row.tool === token)
    if (option) matches.push({ start, end: start + token.length, name: option.tool })
  }
  return matches
}

type Reference = { tool?: string; assistant?: string; skill?: string; note?: string }

export function commandParts(input: string, options: ReturnType<typeof toolOptions>, skill?: string, apps: AppInfo[] = [], source?: string,
  references: { id: string; token: string }[] = []) {
  const parts: ({ text: string } & Reference)[] = []
  const ranges: ({ start: number; end: number } & Reference)[] =
    commandMatches(input, options, skill).map(({ start, end, name }) => ({ start, end, tool: name }))
  if (source === 'notebook' && references.length) {
    for (const match of input.matchAll(/\$「[^」\n]+」/gu)) {
      const note = references.find(row => row.token === match[0])
      if (note) ranges.push({ start: match.index, end: match.index + match[0].length, note: note.id })
    }
  }
  if (source && input.includes('@')) {
    for (const { app, start, end } of mentions(input, apps, source)) ranges.push({ start, end, assistant: app.id })
  }
  if (skill?.startsWith('/') && input.split(/\s/, 1)[0] === skill) ranges.push({ start: 0, end: skill.length, skill })
  ranges.sort((a, b) => a.start - b.start)
  let cursor = 0
  for (const { start, end, ...reference } of ranges) {
    if (start < cursor) continue
    if (start > cursor) parts.push({ text: input.slice(cursor, start) })
    parts.push({ text: input.slice(start, end), ...reference })
    cursor = end
  }
  if (cursor < input.length) parts.push({ text: input.slice(cursor) })
  return parts
}

export function toolCommand(input: string, app: AppInfo, tools: AssistantTool[], skill?: string) {
  const [selected, extra] = commandMatches(input, toolOptions(app, tools), skill)
  if (!selected) return
  if (extra) throw Error('每次只能指定一个应用工具。')
  const { name, start, end } = selected
  return { name, rest: (input.slice(0, start) + input.slice(end).trimStart()).trim() }
}
