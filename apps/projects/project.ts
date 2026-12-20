import { dayKey, offset } from '../../packages/shared/model.ts'

export type Column = { id: string; name: string; color: string; limit: number; done: boolean }
export type Milestone = { id: string; title: string; due: string }
export type Priority = '紧急' | '高' | '中' | '低'
export interface Task {
  id: string; number: number; title: string; body: string; owner: string; tags: string[]
  priority: Priority; start: string; due: string; column: string; milestone: string
  checklist: { id: string; title: string; done: boolean }[]
  comments: { id: string; content: string; time: number }[]
  depends: string[]; archived: boolean; created: number; changed: number
}
export interface Project {
  id: string; name: string; color: string; description: string; prefix: string; serial: number
  columns: Column[]; milestones: Milestone[]; tasks: Task[]; archived: boolean
}
export type Projects = { projects: Project[]; current: string; view: string }
export const palette = ['#4685ec', '#9a70da', '#16a287', '#dc7e39', '#da6683', '#20a0bd', '#8493a8']
export const priorities: Priority[] = ['紧急','高','中','低']
export const templates = {
  '通用看板': ['待处理', '进行中', '待确认', '已完成'],
  '产品研发': ['需求池', '设计中', '开发中', '测试中', '已上线'],
  '内容创作': ['选题', '写作', '审校', '待发布', '已发布'],
  '个人学习': ['计划学习', '正在学习', '待复习', '已掌握'],
}
export function newProject(name: string, prefix: string, template: keyof typeof templates, color = palette[0]): Project {
  const stages = templates[template]
  return {
    id: crypto.randomUUID(), name, prefix, description: '', serial: 0, color, tasks: [], milestones: [], archived: false,
    columns: stages.map((stage, i) => ({
      id: crypto.randomUUID(), name: stage, limit: 0, done: i === stages.length - 1,
      color: i === stages.length - 1 ? palette[2] : [palette[6], palette[0], palette[1], palette[3]][i],
    })),
  }
}
export function draft(project: Project, column = project.columns[0].id): Task {
  const now = Date.now()
  return {
    id: crypto.randomUUID(), title: '', body: '', number: project.serial + 1, column, priority: '中', owner: '', tags: [],
    start: '', due: '', milestone: '', checklist: [], comments: [], depends: [], archived: false, created: now, changed: now,
  }
}
export const completed = (p: Project, t: Task) => !!p.columns.find(c => c.id === t.column)?.done
export const late = (p: Project, t: Task, today = dayKey()) => !!t.due && t.due < today && !completed(p, t)
export function blocked(p: Project, t: Task) {
  return t.depends.some(id => p.tasks.some(i => i.id === id && !completed(p, i)))
}
export function ratio(tasks: Task[], p: Project) {
  return tasks.length ? Math.round(100 * tasks.filter(t => completed(p, t)).length / tasks.length) : 0
}
export function checkWorkflow(p: Project) {
  const columns = new Map(p.columns.map(c => [c.id, c]))
  const counts = new Map<string, number>()
  const tasks = new Map(p.tasks.map(t => [t.id, t]))
  const remaining = new Map<string, number>()
  const following = new Map<string, string[]>()
  const ready: string[] = []
  for (const t of p.tasks) {
    const c = columns.get(t.column)
    if (!c || !t.title.trim()) throw Error('请填写任务标题和状态')
    if (t.start && t.due && t.start > t.due) throw Error('截止日期不能早于开始日期')
    if (!t.archived && c.limit) {
      const next = (counts.get(c.id) || 0) + 1
      if (next > c.limit) throw Error('「' + c.name + '」已达到在制任务上限 ' + c.limit)
      counts.set(c.id, next)
    }
    if (!t.depends.length) ready.push(t.id)
    remaining.set(t.id, t.depends.length)
    for (const key of t.depends) {
      const previous = tasks.get(key)
      if (!previous) throw Error('找不到前置任务')
      if (c.done && !columns.get(previous.column)?.done) throw Error('「' + t.title + '」还有未完成的前置任务')
      if (!following.has(key)) following.set(key, [])
      following.get(key)!.push(t.id)
    }
  }
  while (ready.length) {
    const key = ready.pop()!
    remaining.delete(key)
    for (const next of following.get(key) || []) {
      const count = remaining.get(next)! - 1
      if (!count) ready.push(next)
      remaining.set(next, count)
    }
  }
  if (remaining.size) throw Error('前置任务形成循环，请重新选择')
}
export function saveTask(p: Project, t: Task, before?: string) {
  const task = { ...t, title: t.title.trim(), owner: t.owner.trim(), changed: Date.now() }
  checkWorkflow({ ...p, tasks: [...p.tasks.filter(i => i.id !== task.id), task] })
  const at = p.tasks.findIndex(i => i.id === task.id)
  if (at < 0) task.number = ++p.serial
  if (at >= 0 && before === undefined) p.tasks[at] = task
  else {
    if (at >= 0) p.tasks.splice(at, 1)
    const target = before ? p.tasks.findIndex(i => i.id === before && i.column === task.column) : -1
    if (target < 0) p.tasks.push(task)
    else p.tasks.splice(target, 0, task)
  }
}
export function removeTask(p: Project, id: string) {
  p.tasks = p.tasks.filter(t => t.id !== id)
  for (const item of p.tasks) item.depends = item.depends.filter(dep => dep !== id)
}
export function moveBatch(p: Project, keys: string[], column: string) {
  const ids = new Set(keys)
  const tasks = p.tasks.map(t => ids.has(t.id) ? { ...t, column, changed: Date.now() } : t)
  checkWorkflow({ ...p, tasks })
  p.tasks = tasks
}
export function days(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
}
export function period(t: Task) {
  return { first: t.start || t.due, last: t.due || t.start }
}
export function shiftDate(t: Task, mode: 'start' | 'due' | 'move', delta: number) {
  const { first, last } = period(t)
  if (!first) return t
  if (mode === 'start') return { ...t, start: offset(first, Math.min(delta, days(first, last))) }
  if (mode === 'due') return { ...t, due: offset(last, Math.max(delta, -days(first, last))) }
  return { ...t, start: t.start && offset(first, delta), due: t.due && offset(last, delta) }
}

export function projectBackup(project: Project) {
  return JSON.stringify({ format: 'awh-project-1', project })
}
export function readProject(json: string, projects: Project[]) {
  const { format, project: p }: { format: string; project: Project } = JSON.parse(json)
  const text = (v: string) => typeof v === 'string'
  const named = (v: string) => text(v) && !!v.trim()
  const date = (v: string) => v === '' || (text(v) && /^\d{4}-\d\d-\d\d$/.test(v) && offset(v, 0) === v)
  const color = (v: string) => text(v) && /^#[a-f0-9]{6}$/i.test(v)
  const unique = (items: { id: string }[]) => Array.isArray(items) && items.every(e => e && named(e.id)) &&
    new Set(items.map(e => e.id)).size === items.length
  const invalid = Error('请选择项目管理导出的完整 JSON 备份')
  if (format !== 'awh-project-1' || !p || !named(p.name) || !text(p.description) ||
    !text(p.prefix) || !/^[A-Z0-9-]{1,10}$/.test(p.prefix) || !color(p.color) ||
    !Number.isSafeInteger(p.serial) || p.serial < 0 || p.serial >= Number.MAX_SAFE_INTEGER ||
    !unique(p.columns) || !unique(p.tasks) || !unique(p.milestones) ||
    !p.columns.some(c => c.done) || p.columns.every(c => c.done) ||
    p.columns.some(c => !named(c.name) || !color(c.color) || typeof c.done !== 'boolean' || !Number.isInteger(c.limit) || c.limit < 0) ||
    p.milestones.some(m => !named(m.title) || !date(m.due))) throw invalid
  const milestones = new Set(['', ...p.milestones.map(m => m.id)])
  if (new Set(p.tasks.map(t => t.number)).size !== p.tasks.length ||
    p.tasks.some(t => !Number.isSafeInteger(t.number) || t.number < 1 || t.number > p.serial ||
      !named(t.title) || !text(t.body) || !text(t.owner) || !priorities.includes(t.priority) ||
      !date(t.start) || !date(t.due) || !milestones.has(t.milestone) || typeof t.archived !== 'boolean' ||
      !Number.isFinite(t.created) || !Number.isFinite(t.changed) ||
      !Array.isArray(t.tags) || !t.tags.every(named) || !Array.isArray(t.depends) || !t.depends.every(named) ||
      !unique(t.checklist) || !t.checklist.every(i => named(i.title) && typeof i.done === 'boolean') ||
      !unique(t.comments) || !t.comments.every(i => named(i.content) && Number.isFinite(i.time)))) throw invalid
  checkWorkflow(p)
  const taken = new Set(projects.map(i => i.prefix))
  let prefix = p.prefix
  for (let n = 2; taken.has(prefix); n++) prefix = p.prefix.slice(0, 9 - String(n).length) + '-' + n
  return { ...p, id: crypto.randomUUID(), prefix, archived: false,
    name: prefix === p.prefix ? p.name : p.name.slice(0, 57) + ' 副本' }
}
