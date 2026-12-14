export type Item = {
  id: string
  title: string
  date: string
  time?: string
  end?: string
  tag?: number
  done?: boolean
  body?: string
  amount?: number
  changed?: number
}
export type Manifest = {
  id: string
  name: string
  description?: string
  version: string
  apiVersion: 1
  entry: 'main.js'
  permissions: string[]
}
export type AppInfo = Manifest & { builtin: boolean; enabled: boolean; hash: string }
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
export function week(date: string) {
  const first = offset(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => offset(first, i))
}
export const tags = [
  ['产品', '#e9f1ff', '#386cd7'],
  ['设计', '#f1eefe', '#8055ce'],
  ['开发', '#e4f7f3', '#158575'],
  ['个人', '#fff2e1', '#ae6618'],
]
export const weekdays = '一二三四五六日'
export function initialItems(app: string, date = dayKey()): Item[] {
  const values: Record<string, Partial<Item>[]> = {
    plan: [
      { title: '完善 AWH 项目规划书', tag: 0, time: '10:30', done: false },
      { title: '整理应用市场交互原型', tag: 1, time: '14:00', done: false },
      { title: '编写 SDK 接口文档', tag: 2, time: '16:30', done: false },
      { title: '阅读《设计心理学》', tag: 3, time: '20:00', done: false },
      { title: '梳理本周工作目标', tag: 0, time: '09:00', done: true },
      { title: '同步上周会议纪要', tag: 0, time: '08:30', done: true },
    ],
    day: [
      { title: '产品需求讨论', time: '10:30', end: '11:00', tag: 0 },
      { title: '工作台界面设计', time: '14:00', end: '15:30', tag: 1 },
      { title: '项目进度复盘', time: '17:00', end: '17:30', tag: 2 },
    ],
    note: [
      {
        title: 'AWH 产品规划书',
        body: '个人工作台 · 初版规划\n\n让每个人都能在自己的电脑上搭建工作空间。\n\n01  从应用市场发现并加载工具\n02  在工作台上管理任务与日程\n03  由助手提出计划，确认后再写入日历',
        changed: Date.now() - 600000,
      },
      {
        title: '界面设计灵感收集',
        body: '雾蓝山景、清晰的侧边栏和可收起的助手。\n\n保留呼吸感，让工作内容成为视觉重点。',
        changed: Date.now() - 2100000,
      },
    ],
  }
  return (values[app] || []).map((e, i) => ({ title: '', id: 'sample-' + app + i, date, ...e }))
}
