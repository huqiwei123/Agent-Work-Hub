import { dayKey, taskOperations, type AppCall, type AppInfo, type AssistantTool, type Item, type PlanTool } from './model.ts'

export type TaskFields = Pick<Item, 'title' | 'date' | 'time' | 'end'>
export type TaskTarget = Partial<TaskFields> & { reference?: 'last' | 'current' | 'next' }
type TaskOperation = { name: (typeof taskOperations)[number]; args: TaskTarget }
export type PlanAction =
  | TaskOperation
  | { name: 'plan_cancel_task'; args: TaskTarget }
  | { name: 'plan_find_tasks'; args: { date?: string; keyword?: string } }
  | { name: 'plan_create_task'; args: TaskFields }
  | { name: 'plan_create_tasks'; args: { tasks: TaskFields[] } }
  | { name: 'plan_update_task'; args: Partial<TaskFields> & { originalTitle: string; originalDate?: string } }
  | { name: 'plan_schedule_today'; args: Record<string, never> }

export type TaskChange =
  | { hash: string; fields: TaskFields; original?: Item; operation?: TaskOperation }
  | { hash: string; tasks: TaskFields[]; original?: never; operation?: never }
export type AssistantReply = { text: string } | { action: PlanAction | AppCall; normalized?: string }

export function availableTools(app?: AppInfo): PlanTool[] {
  if (!app?.builtin || app.id !== 'plan' || !app.enabled || !app.assistant || !app.permissions.includes('storage.read'))
    return []
  const tools = app.assistantTools ?? []
  return tools.filter(
    (name): name is PlanTool => typeof name === 'string' &&
      (name !== 'plan_cancel_task' || (tools.includes('plan_delete_task') && tools.includes('plan_reopen_task'))) &&
      (name === 'plan_find_tasks' || app.permissions.includes('storage.write'))
  )
}

export function toolsForApp(app: AppInfo): AssistantTool[] {
  if (!app.enabled || !app.assistant || app.id === 'x-feed' || (app.builtin && app.id === 'reader')) return []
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

export function batchFields(tasks: unknown) {
  if (!Array.isArray(tasks) || tasks.length < 2) throw Error('请提供至少两项新计划。')
  return tasks.map(taskFields)
}

export function findTasks(rows: Item[], { keyword, date }: { keyword?: string; date?: string }) {
  if (date !== undefined && !validDate(date)) throw Error('请检查查询日期。')
  const needle = keyword?.trim().toLowerCase() ?? ''
  const hits = rows
    .filter((t) => (!date || date === t.date) && t.title.toLowerCase().includes(needle))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
  const text = hits.length
    ? ['工作规划 · ' + hits.length + ' 项', ...hits.map(t => (t.done ? '✓ ' : '· ') + taskLabel(t))].join('\n')
    : '工作规划中没有找到相关任务。'
  return { text, taskId: hits.length === 1 ? hits[0].id : undefined }
}

export function checkTarget({ title, date, time, end, reference }: TaskTarget) {
  if (!reference && !title?.trim() && !(date && time)) throw Error('请说明完整的任务标题，或同时给出日期和开始时间。')
  if (date !== undefined && !validDate(date)) throw Error('请检查任务日期。')
  if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('请检查开始时间。')
  if (end !== undefined && (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= time))
    throw Error('请检查起止时间，结束时间须晚于同日开始时间。')
}

function resolveTask(rows: Item[], target: TaskTarget, now = new Date(), lastTaskId?: string) {
  checkTarget(target)
  const { title, date, time, end, reference } = target
  const meeting = (reference || (date && time)) && /^(会|开会|会议)$/.test(title?.trim() ?? '')
  let matches = rows.filter(t => (!title || t.title === title.trim() || (meeting && /会议$|^开会$/.test(t.title))) &&
    (!date || t.date === date) && (!time || t.time === time) && (!end || t.end === end))
  if (reference === 'last') {
    if (!lastTaskId) throw Error('当前对话没有唯一的上一项任务，请说明标题或时间。')
    matches = matches.filter(t => t.id === lastTaskId)
  } else if (reference) {
    const today = dayKey(now)
    const at = clock(now.getHours() * 60 + now.getMinutes())
    if (reference === 'current') {
      matches = matches.filter(t => t.date === today && t.time && t.time <= at && t.end && at < t.end)
    } else {
      const upcoming = matches.filter(t => !t.done && t.time && t.date + t.time > today + at)
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
      matches = upcoming.filter(t => t.date === upcoming[0].date && t.time === upcoming[0].time)
    }
  }
  if (!matches.length) throw Error('没有找到对应任务，请核对标题、日期和开始时间。')
  if (matches.length > 1) throw Error('找到多个匹配的任务，请补充完整标题、日期或起止时间。')
  return matches[0]
}

export function proposeChange(
  rows: Item[], action: Exclude<PlanAction, { name: 'plan_find_tasks' | 'plan_schedule_today' }>, hash: string,
  now = new Date(), lastTaskId?: string
): TaskChange {
  if (action.name === 'plan_create_task') return { hash, fields: taskFields(action.args) }
  if (action.name === 'plan_create_tasks') return { hash, tasks: batchFields(action.args.tasks) }
  if (action.name !== 'plan_update_task') {
    const original = resolveTask(rows, action.args, now, lastTaskId)
    const name = action.name === 'plan_cancel_task'
      ? (original.done ? 'plan_reopen_task' : 'plan_delete_task') : action.name
    if (action.name === 'plan_complete_task' && original.done) throw Error('这项任务已经完成。')
    if (action.name === 'plan_reopen_task' && !original.done) throw Error('这项任务已经是未完成状态。')
    const fields = taskFields(original)
    // Freeze relative references so a different appointment cannot become the target during confirmation.
    const args = action.args.reference ? fields : action.args
    return { hash, fields, original, operation: { name, args } }
  }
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
export function applyChange(rows: Item[], change: TaskChange): Item[] {
  if ('tasks' in change) {
    // Build the entire result in memory before the workspace performs its single write.
    return batchFields(change.tasks).reduce((items, fields) => applyChange(items, { hash: change.hash, fields }), rows)
  }
  const { original, operation } = change
  const fields = taskFields(change.fields)
  const current = original && rows.find(t => t.id === original.id)
  if (original && (!current || JSON.stringify(current) !== JSON.stringify(original)))
    throw Error('原任务已变化，请重新发起操作。')
  if (operation) {
    if (!current || !taskOperations.includes(operation.name) || resolveTask(rows, operation.args) !== current)
      throw Error('无法确认目标任务，请重新发起操作。')
    if (operation.name === 'plan_delete_task') return rows.filter(t => t !== current)
    const done = operation.name === 'plan_complete_task'
    return rows.map(t => t === current ? { ...t, done, changed: Date.now() } : t)
  }
  if (rows.some(t => t.id !== current?.id && t.title === fields.title &&
      t.date === fields.date && (t.time || '') === (fields.time || '')))
    throw Error('工作规划中已有同一时间的同名任务。')
  const task: Item = {
    ...(current ?? { id: crypto.randomUUID(), done: false }),
    ...fields, changed: Date.now(),
  }
  return current ? rows.map(t => t === current ? task : t) : [...rows, task]
}
