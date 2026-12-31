import { allowed, toolName, type AssistantPolicy } from './assistantPolicy.ts'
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
export type AssistantReply = { text: string; images?: string[] } | { action: PlanAction | AppCall; normalized?: string; toolText?: string }

const planToolDescriptions: Record<PlanTool, string> = {
  plan_find_tasks: '用户要查看日程、搜索标题或了解完成状态时，按日期和标题关键词查询。结果仅在本机显示。执行操作时直接调用对应工具，无需先查。',
  plan_create_task: '根据整理后的新事项生成一项任务草稿。未说明日期默认今天，未指定时间则省略时间。不能用于取消或修改已有任务。',
  plan_create_tasks: '一次新建多个时段的计划。按原顺序把每个时段分别放入 tasks，同名活动也不合并。每项填写标题、本地日期和用户给出的起止时间。仅用于新建，整组一起处理。',
  plan_update_task: '用户要改名、改期或调整时间时，按原完整标题和可选的原日期定位。只填写变化的字段。仅改开始时间会保留时长。完成状态使用专用工具。',
  plan_schedule_today: '用户要安排今天的工作时，按工作习惯为已有待办预排时间，避开固定日程。不能用于单项新建、改期或取消。',
  plan_cancel_task: '用户说“取消会议”“会议取消”“这场会不开了”等，未明确要求删除或撤销完成标记时使用。本机读取唯一匹配任务的实际状态，未完成则提议删除，已完成则只撤销完成标记并保留日程。不要追问两者选哪一个。',
  plan_delete_task: '仅用于明确要求“删除”“删掉”“移除”一项任务，即使已完成也删除。普通的“取消会议”交给 plan_cancel_task。',
  plan_complete_task: '用户明确表示任务已做完或要求打勾时，保留原日程并标记完成。不能因时间已过就推断已完成。',
  plan_reopen_task: '仅在用户明确要取消完成标记、撤销勾选、恢复未完成时使用。始终保留日程，若原本未完成则无需操作。',
}

const title = { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' }
const date = { type: 'string', description: '本地日期 YYYY-MM-DD', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
const time = { type: 'string', description: '24 小时制 HH:mm', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }
const fields = { title, date, time, end: { ...time, description: '同日结束时间 HH:mm，按时长计算' } }
const target = {
  title: { ...title, description: '用户说出的原任务标题，去掉指代词和操作用语。仅按时间或指代定位时可省略。' },
  date: { ...date, description: '原任务的本地日期 YYYY-MM-DD，按当前日期换算今天、明天等相对日期。' },
  time: { ...time, description: '原任务开始时间 HH:mm，今晚十一点为 23:00。' },
  end: { ...time, description: '用户明确给出的同日结束时间 HH:mm，与 time 一起传入，不能假设默认时长。' },
  reference: {
    type: 'string', enum: ['last', 'current', 'next'],
    description: 'last 指本次对话上一次唯一查到或确认的任务，current 指正在进行的一项，next 指接下来最早的未完成日程。仅在有相应指代时填写。',
  },
}
function define<T extends object>(description: string, properties: T, required: string[] = []) {
  return { description, parameters: { type: 'object', properties, required, additionalProperties: false } }
}

const createTask = define(planToolDescriptions.plan_create_task, fields, ['title', 'date'])
export const planToolRegistry = {
  plan_find_tasks: define(planToolDescriptions.plan_find_tasks, { date, keyword: title }),
  plan_create_task: createTask,
  plan_create_tasks: define(
    planToolDescriptions.plan_create_tasks,
    { tasks: { type: 'array', minItems: 2, items: createTask.parameters } }, ['tasks']
  ),
  plan_update_task: define(
    planToolDescriptions.plan_update_task,
    { originalTitle: title, originalDate: date, ...fields }, ['originalTitle']
  ),
  plan_schedule_today: define(planToolDescriptions.plan_schedule_today, {}),
  plan_cancel_task: define(planToolDescriptions.plan_cancel_task, target),
  plan_delete_task: define(planToolDescriptions.plan_delete_task, target),
  plan_complete_task: define(planToolDescriptions.plan_complete_task, target),
  plan_reopen_task: define(planToolDescriptions.plan_reopen_task, target),
} satisfies Record<PlanTool, ReturnType<typeof define>>

export function toolDefinition(tool: AssistantTool) {
  return typeof tool === 'string' ? { name: tool, ...planToolRegistry[tool] } : tool
}

export function availableTools(app?: AppInfo, delegated = false): PlanTool[] {
  if (!app?.builtin || app.id !== 'plan' || !app.enabled || !app.assistant || !app.permissions.includes('storage.read'))
    return []
  const tools = app.assistantTools ?? []
  return tools.filter(
    (name): name is PlanTool => typeof name === 'string' && allowed(app, name, delegated) &&
      (name !== 'plan_cancel_task' || (tools.includes('plan_delete_task') && tools.includes('plan_reopen_task') &&
        allowed(app, 'plan_delete_task', delegated) && allowed(app, 'plan_reopen_task', delegated))) &&
      (name === 'plan_find_tasks' || app.permissions.includes('storage.write'))
  )
}

export function toolsForApp(app: AppInfo, delegated = false): AssistantTool[] {
  if (!app.enabled || !app.assistant || app.id === 'x-feed' || (app.builtin && app.id === 'reader')) return []
  if (app.builtin && app.id === 'notebook') {
    if (!app.permissions.includes('storage.read') || !app.permissions.includes('storage.write')) return []
    return (app.assistantTools ?? []).filter(tool => typeof tool !== 'string' && allowed(app, tool.name, delegated) &&
      (!delegated || tool.name === 'notebook_create' || tool.name === 'notebook_edit'))
  }
  if (app.builtin && app.id === 'plan') return availableTools(app, delegated)
  return (app.assistantTools ?? []).filter(tool => typeof tool !== 'string' && allowed(app, tool.name, delegated))
}

export function defaultPolicy(app: AppInfo): AssistantPolicy {
  const original = { ...app, policy: undefined }
  const delegated = toolsForApp(original, true).map(toolName)
  return {
    enabled: true,
    invitations: true,
    tools: Object.fromEntries(toolsForApp(original).map(tool => {
      const name = toolName(tool)
      return [name, { scope: delegated.includes(name) ? 2 : 1, approval: tool !== 'plan_find_tasks' }]
    })),
  }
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
