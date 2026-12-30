export type PlanCategory = { id: string; name: string }
export type Item = {
  id: string
  title: string
  date: string
  time?: string
  end?: string
  tag?: string | number
  done?: boolean
  important?: boolean
  priority?: 'important' | 'urgent' | 'normal'
  body?: string
  changed?: number
}
export const priorities = [
  { id: 'urgent', name: '紧急' },
  { id: 'important', name: '重要' },
  { id: 'normal', name: '一般' },
] as const
export type Priority = NonNullable<Item['priority']>
export function priorityOf(t: Item) {
  return t.priority ?? (t.important ? 'important' : 'normal')
}
export const cardImageName = /^[^./\\:*?"<>|\x00-\x1f][^/\\:*?"<>|\x00-\x1f]{0,94}\.(?:webp|png|jpe?g)$/i
export const taskOperations = ['plan_delete_task', 'plan_complete_task', 'plan_reopen_task'] as const
export const planTools = [
  'plan_find_tasks', 'plan_create_task', 'plan_create_tasks', 'plan_update_task', 'plan_schedule_today', 'plan_cancel_task', ...taskOperations,
] as const
export type PlanTool = (typeof planTools)[number]
export type AppTool = {
  name: string
  preview?: 'mindmap'
  description: string
  parameters: {
    type: 'object'
    properties: Record<string, { type: 'string' | 'number' | 'integer' | 'boolean'; description?: string }>
    required?: string[]
    additionalProperties: false
  }
}
export type AssistantTool = PlanTool | AppTool
export type AppCall = { tool: string; args: Record<string, string | number | boolean> }
export type Manifest = {
  id: string
  name: string
  description?: string
  version: string
  apiVersion: 1
  entry: 'main.js'
  permissions: string[]
  settings?: import('./workshop.ts').AppOption[]
  assistant?: boolean
  assistantPrompt?: string
  assistantTools?: AssistantTool[]
  widget?: { type: 'countdown'; size: 'medium'; previewSeconds: number }
  cardBackground?: { light: string; dark?: string }
}
export type AppInfo = Manifest & {
  policy?: import('./assistantPolicy.ts').AssistantPolicy
  policyRevision?: string
  promptChanged?: boolean
  builtin: boolean
  enabled: boolean
  hash: string
  iconImage?: string
  cardImages?: { light?: string; dark?: string }
}
export type UninstallOptions = { removeFiles: boolean; removeData: boolean }
export type Catalog = { apps: AppInfo[]; issues: string[]; root: string }
export type Bounds = { x: number; y: number; width: number; height: number }
export function dayKey(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function offset(day: string, n: number) {
  const d = new Date(day + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return dayKey(d)
}
export function week(date: string, sunday = false) {
  const day = new Date(date + 'T12:00:00').getDay()
  const first = offset(date, -(sunday ? day : (day + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => offset(first, i))
}
export const weekdays = '一二三四五六日'
export function initialItems(app: string, date = dayKey()): Item[] {
  const values: Record<string, Partial<Item>[]> = {
    plan: [
      { title: '完善 AWH 项目规划书', time: '10:30', done: false },
      { title: '整理应用市场交互原型', time: '14:00', done: false },
      { title: '编写 SDK 接口文档', time: '16:30', done: false },
      { title: '阅读《设计心理学》', time: '20:00', done: false },
      { title: '梳理本周工作目标', time: '09:00', done: true },
      { title: '同步上周会议纪要', time: '08:30', done: true },
    ],
  }
  return (values[app] || []).map((e, i) => ({ title: '', id: 'sample-' + app + i, date, ...e }))
}
