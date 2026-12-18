import { dayKey, offset, week, type Item, type PlanCategory } from '../../packages/shared/model.ts'
import { clock, minutes } from '../../packages/shared/planActions.ts'
import { schedule } from '../../packages/shared/schedule.ts'

export const views = ['日', '周', '月'] as const
export type View = typeof views[number]
export const defaults = {
  categories: [] as PlanCategory[], start: '09:00', end: '22:00', lunch: false,
  sunday: false, workdays: 7, duration: 30, clock12: false,
}
export type Settings = typeof defaults
export const priorities = [
  { id: 'urgent', name: '紧急' },
  { id: 'important', name: '重要' },
  { id: 'normal', name: '一般' },
] as const
export type Priority = NonNullable<Item['priority']>
export function priorityOf(t: Item) {
  return t.priority ?? (t.important ? 'important' : 'normal')
}
export function shift(date: string, view: View, step: number) {
  if (view !== '月') return offset(date, step * (view === '周' ? 7 : 1))
  const first = new Date(date.slice(0, 7) + '-01T12:00:00')
  first.setMonth(first.getMonth() + step + 1, 0)
  first.setDate(Math.min(first.getDate(), +date.slice(8)))
  return dayKey(first)
}
export function calendarDays(date: string, view: View, sunday: boolean) {
  if (view === '日') return [date]
  if (view === '周') return week(date, sunday)
  const first = date.slice(0, 7) + '-01'
  const start = week(first, sunday)[0]
  const last = offset(shift(first, '月', 1), -1)
  const days: string[] = []
  do {
    days.push(offset(start, days.length))
  } while (days.length % 7 || days[days.length - 1] < last)
  return days
}
export function timeLabel(value: string, clock12: boolean) {
  if (!clock12) return value
  const hour = +value.slice(0, 2)
  return (hour < 12 ? '上午' : '下午') + (hour % 12 || 12) + value.slice(2)
}
export function timeRange(t: Item, clock12: boolean) {
  if (!t.time) return ''
  return timeLabel(t.time, clock12) + (t.end ? '–' + timeLabel(t.end, clock12) : '')
}

// Only the visible backlog is eligible. Existing appointments, even point events, stay fixed.
export function proposeSchedule(items: Item[], backlog: Item[], days: string[], prefs: Settings, now: Date) {
  const today = dayKey(now)
  const draft: Item[] = []
  const pending = priorities.flatMap(p => backlog.filter(t => !t.done && !t.time && priorityOf(t) === p.id))
  for (const date of days) {
    if (draft.length === pending.length) break
    const start = new Date(date + 'T00:00:00')
    if (date < today || (start.getDay() + 6) % 7 >= prefs.workdays) continue
    const fixed = items.filter(t => t.date === date && t.time).map(t => ({
      ...t, done: false, end: t.end || clock(minutes(t.time!) + prefs.duration),
    }))
    const queue = pending.slice(draft.length).map(t => ({ ...t, date }))
    draft.push(...schedule([...fixed, ...queue], date, date === today ? now : start, prefs))
  }
  return draft
}
