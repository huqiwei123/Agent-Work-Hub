import { offset } from '../../packages/shared/model.ts'

export type Entry = { id: string; date: string; text: string; project: string; star: boolean }
type Notes = { issue: string; plan: string }
type Report = Notes & { start: string; lines: string[] }
export type Edition = Report & { version: number }
export type Journal = {
  version: 1
  entries: Entry[]
  notes: Record<string, Notes>
  archive: Edition[]
}

export function monday(date: string) {
  return offset(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7))
}

export function weekNumber(start: string) {
  const first = monday(offset(start, 3).slice(0, 4) + '-01-04')
  return 1 + Math.round((Date.parse(start) - Date.parse(first)) / 604800000)
}

export function range(start: string) {
  const end = offset(start, 6)
  const suffix = end.slice(0, 4) === start.slice(0, 4) ? end.slice(5) : end
  return (start + ' — ' + suffix).replaceAll('-', '.')
}

function newest(a: Entry, b: Entry) {
  return b.date.localeCompare(a.date)
}

export function weekRows(entries: Entry[], start: string) {
  const end = offset(start, 6)
  return entries.filter(e => start <= e.date && e.date <= end).sort(newest)
}

export function report(data: Journal, start: string): Report {
  const notes = data.notes[start]
  return {
    start,
    lines: weekRows(data.entries, start).map(e => e.text),
    issue: notes?.issue.trim() || '',
    plan: notes?.plan.trim() || '',
  }
}

export function reportText(r: Report) {
  return ['工作周报　' + range(r.start), '', '本周完成', ...r.lines.map(line => '• ' + line),
    '', '问题与支持', r.issue || '无', '', '下周计划', r.plan || '无'].join('\n')
}

export function archive(data: Journal, start: string) {
  const current = report(data, start)
  const last = data.archive.find(a => a.start === start)
  if (!current.lines.length || (last && reportText(last) === reportText(current))) return false
  data.archive.unshift({ ...current, version: (last?.version ?? 0) + 1 })
  data.archive.sort((a, b) => b.start.localeCompare(a.start))
  return true
}

export function annual(entries: Entry[], year: string) {
  const rows = entries.filter(e => e.date.startsWith(year + '-')).sort(newest)
  const months = Array<number>(12).fill(0)
  for (const row of rows) months[Number(row.date.slice(5, 7)) - 1]++
  return { rows, months, weeks: new Set(rows.map(r => monday(r.date))).size }
}
