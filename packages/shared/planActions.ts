import { dayKey, type AppCall, type AppInfo, type AssistantTool, type Item, type PlanTool } from './model.ts'

export type TaskFields = Pick<Item, 'title' | 'date' | 'time' | 'end'>
export type PlanAction =
  | { name: 'plan_find_tasks'; args: { date?: string; keyword?: string } }
  | { name: 'plan_create_task'; args: TaskFields }
  | { name: 'plan_update_task'; args: Partial<TaskFields> & { originalTitle: string; originalDate?: string } }
  | { name: 'plan_schedule_today'; args: Record<string, never> }

export type TaskChange = { hash: string; fields: TaskFields; original?: Item }
export type AssistantReply = { text: string } | { action: PlanAction | AppCall }

export function availableTools(app?: AppInfo): PlanTool[] {
  if (!app?.builtin || app.id !== 'plan' || !app.enabled || !app.assistant || !app.permissions.includes('storage.read'))
    return []
  return (app.assistantTools ?? []).filter(
    (name): name is PlanTool => typeof name === 'string' &&
      (name === 'plan_find_tasks' || app.permissions.includes('storage.write'))
  )
}

export function toolsForApp(app: AppInfo): AssistantTool[] {
  if (!app.enabled || !app.assistant || app.id === 'x-feed') return []
  if (app.builtin && app.id === 'plan') return availableTools(app)
  return (app.assistantTools ?? []).filter(tool => typeof tool !== 'string')
}

export function validDate(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    dayKey(new Date(value + 'T12:00:00')) === value
}
export function taskFields({ title, date, time, end }: TaskFields): TaskFields {
  if (typeof title !== 'string' || !title.trim() || title.length > 100 || /[\r\n]/.test(title))
    throw Error('请填写有效的任务标题。')
  if (!validDate(date)) throw Error('请检查任务日期。')
  for (const value of [time, end]) {
    if (value !== undefined && value !== '' &&
        (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)))
      throw Error('请检查任务时间。')
  }
  if (end && (!time || end <= time)) throw Error('结束时间须晚于开始时间，且在同一天。')
  return { title: title.trim(), date, time: time || undefined, end: end || undefined }
}

export function taskLabel(task: TaskFields) {
  const hours = task.time ? task.time + (task.end ? '–' + task.end : '') : '全天'
  return [task.date, hours, task.title].join('  ')
}

export function findTasks(rows: Item[], { keyword, date }: { keyword?: string; date?: string }) {
  if (date !== undefined && !validDate(date)) throw Error('请检查查询日期。')
  const needle = keyword?.trim().toLowerCase() ?? ''
  const hits = rows
    .filter((t) => (!date || date === t.date) && t.title.toLowerCase().includes(needle))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
  if (!hits.length) return '工作规划中没有找到相关任务。'
  return ['工作规划 · ' + hits.length + ' 项', ...hits.map(t => (t.done ? '✓ ' : '· ') + taskLabel(t))].join('\n')
}

export function proposeChange(
  rows: Item[], action: Extract<PlanAction, { name: 'plan_create_task' | 'plan_update_task' }>, hash: string
): TaskChange {
  if (action.name === 'plan_create_task') return { hash, fields: taskFields(action.args) }
  const { originalTitle, originalDate, ...changes } = action.args
  const matches = rows.filter(t => t.title === originalTitle && (!originalDate || t.date === originalDate))
  if (!matches.length) throw Error('没找到要修改的任务，请核对原任务标题和日期。')
  if (matches.length > 1) throw Error('找到多项同名任务，请指定原日期或在工作规划中选择任务。')
  const original = matches[0]
  const fields = { ...original, ...changes }
  if (changes.time && !changes.end && original.time && original.end) {
    const duration = minutes(original.end) - minutes(original.time)
    fields.end = clock(minutes(changes.time) + duration)
  }
  return { hash, original, fields: taskFields(fields) }
}

export function minutes(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return hour * 60 + minute
}
export function clock(n: number) {
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}

// Only the host generates IDs and decides which stored row can be replaced.
export function applyChange(rows: Item[], change: TaskChange) {
  const { original } = change
  const fields = taskFields(change.fields)
  const current = original && rows.find(t => t.id === original.id)
  if (original && (!current || JSON.stringify(current) !== JSON.stringify(original)))
    throw Error('原任务已变化，请重新生成修改草稿。')
  if (rows.some(t => t.id !== current?.id && t.title === fields.title &&
      t.date === fields.date && (t.time || '') === (fields.time || '')))
    throw Error('工作规划中已有同一时间的同名任务。')
  const task: Item = {
    ...(current ?? { id: crypto.randomUUID(), done: false }),
    ...fields, changed: Date.now(),
  }
  return current ? rows.map(t => t === current ? task : t) : [...rows, task]
}
