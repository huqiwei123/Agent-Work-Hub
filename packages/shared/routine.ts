import { offset, week } from './model.ts'

export const periods = ['全天', '早晨', '上午', '下午', '晚上']
export const scenes = ['晨光', '山林', '海浪', '星夜', '花园', '旋律'] as const
export const colors = ['#388ffe', '#9980f9', '#ef87bb', '#ff995e', '#36b884', '#f3bd41']
export type Entry = { time: string; value: number; note?: string }
type Rule = {
  from: string
  goal: number
  repeat: '每天' | '指定日' | '每周几次'
  days: number[]
  quota: number
  state: '进行中' | '已暂停' | '已归档'
}
export type Habit = Rule & {
  id: string
  title: string
  icon: number | string
  scene?: typeof scenes[number]
  color: string
  mode: '打卡' | '计数' | '计时'
  unit: string
  period: string
  reminder: string
  previous: Rule[]
  logs: Record<string, Entry[]>
  timer?: { date: string; since: number; seconds: number }
}

export function templates(date: string): Habit[] {
  const base: Habit = {
    id: '', title: '', icon: 7, color: colors[4], mode: '打卡', unit: '次',
    from: date, goal: 1, repeat: '每天', days: [0, 2, 4], quota: 3, period: '全天',
    reminder: '', state: '进行中', previous: [], logs: {},
  }
  const choices: Partial<Habit>[] = [
    { title: '喝水', mode: '计数', goal: 8, unit: '杯' },
    { title: '阅读', mode: '计时', goal: 30, unit: '分钟', period: '下午' },
    { title: '早起', reminder: '07:00', period: '早晨' },
    { title: '晨跑', mode: '计数', goal: 3, unit: '公里', period: '早晨', repeat: '每周几次' },
    { title: '冥想', mode: '计时', goal: 10, unit: '分钟', period: '早晨' },
    { title: '睡前日记', reminder: '22:00', period: '晚上' },
  ]
  const palette = [0, 1, 5, 3, 2, 3]
  return choices.map((choice, icon) => ({ ...base, ...choice, icon, color: colors[palette[icon]], logs: {} }))
}

export function frequency(h: Habit) {
  if (h.repeat === '每周几次') return '每周 ' + h.quota + ' 次'
  if (h.repeat === '每天') return '每天'
  return '周' + '一二三四五六日'.split('').filter((_, i) => h.days.includes(i)).join('、')
}

export function rule(h: Habit, date: string): Rule | undefined {
  return date >= h.from ? h : h.previous.findLast(r => date >= r.from)
}

// Edits take effect today. Keep the original targets and rest days for past reports.
export function revise(h: Habit, patch: Partial<Habit>, today: string): Habit {
  const next = { ...h, ...patch }
  const { from, goal, repeat, days, quota, state } = h
  if (from < today && (goal !== next.goal || repeat !== next.repeat || quota !== next.quota ||
      state !== next.state || String(days) !== String(next.days))) {
    next.previous = [...h.previous, { from, goal, repeat, days, quota, state }]
    next.from = today
  }
  return next
}

export function total(h: Habit, date: string) {
  return (h.logs[date] ?? []).reduce((sum, e) => sum + e.value, 0)
}
export function complete(h: Habit, date: string) {
  return total(h, date) >= (rule(h, date)?.goal ?? h.goal)
}
export function weekday(date: string) {
  return (new Date(date + 'T12:00:00').getDay() + 6) % 7
}
export function weeklyDone(h: Habit, date: string) {
  return week(date).filter(d => complete(h, d)).length
}
export function scheduled(h: Habit, date: string) {
  const r = rule(h, date)
  if (!r || r.state !== '进行中') return false
  if (r.repeat === '指定日') return r.days.includes(weekday(date))
  if (r.repeat === '每周几次') return !!h.logs[date]?.length || weeklyDone(h, date) < r.quota
  return true
}
export function due(habits: Habit[], date: string) {
  return habits.filter(h => scheduled(h, date))
}
export function record(h: Habit, date: string, entry?: Entry, index = h.logs[date]?.length ?? 0) {
  const rows = [...(h.logs[date] ?? [])]
  if (entry) rows.splice(index, 1, entry)
  else rows.splice(index, 1)
  const logs = { ...h.logs }
  if (rows.length) logs[date] = rows.sort((a, b) => a.time.localeCompare(b.time))
  else delete logs[date]
  return { ...h, logs }
}
export function elapsed(h: Habit, now: number) {
  const t = h.timer
  if (!t) return 0
  const midnight = Date.parse(offset(t.date, 1) + 'T00:00:00')
  return t.seconds + (t.since ? Math.max(0, Math.floor((Math.min(now, midnight) - t.since) / 1000)) : 0)
}
export function clock(date = new Date()) {
  return date.toTimeString().slice(0, 5)
}
export function amount(value: number) {
  return +value.toFixed(2)
}
export function shortDate(date: string) {
  return +date.slice(5, 7) + '月' + +date.slice(8) + '日'
}

export function report(habits: Habit[], dates: string[]) {
  const daily = dates.map(date => ({ date, done: 0, planned: 0 }))
  const rows = habits.map(h => {
    let done = 0, planned = 0
    for (const d of daily) {
      const r = rule(h, d.date)
      const met = complete(h, d.date)
      if (!met) {
        if (!scheduled(h, d.date)) continue
        // Flexible weeks only owe a missed day when the remaining days cannot cover the quota.
        if (r?.repeat === '每周几次') {
          const before = week(d.date).slice(0, weekday(d.date)).filter(day => complete(h, day)).length
          if (r.quota - before <= 6 - weekday(d.date)) continue
        }
      }
      planned++
      d.planned++
      if (met) {
        done++
        d.done++
      }
    }
    return { h, planned, done, percent: planned ? Math.round(100 * done / planned) : 0 }
  }).filter(r => r.planned).sort((a, b) => b.percent - a.percent)
  const done = daily.reduce((n, d) => n + d.done, 0)
  const planned = daily.reduce((n, d) => n + d.planned, 0)
  return { daily, rows, done, planned, full: daily.filter(d => d.done && d.done === d.planned).length }
}
