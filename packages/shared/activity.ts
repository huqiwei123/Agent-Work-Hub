import { offset, week } from './model.ts'

export type Usage = { id: string; name: string; days: Record<string, number> }
export type Activity = { since: string; paused: boolean; apps: Usage[] }

export function recordActivity(log: Activity, app: { id: string; name: string }, date: string) {
  if (log.paused) return
  let usage = log.apps.find((row) => row.id === app.id)
  if (!usage) {
    usage = { id: app.id, name: app.name, days: {} }
    log.apps.push(usage)
  }
  usage.name = app.name
  usage.days[date] = (usage.days[date] || 0) + 1
}

export function summarize(log: Activity, today: string, year: string, appId = '') {
  const start = year + '-01-01',
    end = year + '-12-31'
  const first = week(start)[0],
    last = week(end)[6]
  const days = new Map<string, number>()
  const ranking = log.apps
    .filter((a) => !appId || a.id === appId)
    .map((a) => {
      let count = 0,
        active = 0
      for (const [date, value] of Object.entries(a.days)) {
        if (date < start || date > end || date > today || !value) continue
        days.set(date, (days.get(date) || 0) + value)
        count += value
        active++
      }
      return { id: a.id, name: a.name, count, active }
    })
    .filter((a) => a.count)
    .sort((a, b) => b.count - a.count)
  const cells = [],
    weeks = [],
    months = []
  let total = 0,
    count = 0
  for (let d = first; d <= last; d = offset(d, 1)) {
    const v = days.get(d) || 0
    const inYear = d >= start && d <= end
    if (inYear && d.endsWith('-01'))
      months.push({ column: Math.floor(cells.length / 7) + 1, label: Number(d.slice(5, 7)) + '月' })
    const recorded = inYear && d <= today && (d >= log.since || v > 0)
    cells.push({
      date: d,
      value: v,
      level:
        !inYear || d > today
          ? -1
          : !recorded
            ? -2
            : v === 0
              ? 0
              : v <= 2
                ? 1
                : v <= 4
                  ? 2
                  : v <= 7
                    ? 3
                    : 4,
    })
    count += v
    total += v
    if (cells.length % 7 === 0) {
      const from = cells[cells.length - 7].date
      weeks.push({
        from: from < start ? start : from,
        to: d > today ? today : d > end ? end : d,
        count,
        total,
      })
      count = 0
    }
  }
  return { ranking, active: days.size, total, cells, weeks, months }
}
