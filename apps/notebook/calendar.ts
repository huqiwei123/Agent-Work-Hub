import { dayKey, offset, week } from '../../packages/shared/model.ts'
import type { Note } from './book.ts'

export type CalendarMode = 'month' | 'week' | 'year'
export type Activity = { note: Note; created: boolean }
export type DaySummary = { entries: Activity[]; daily?: Note }

function priorDays(note: Note) {
  // Old documents have only a last-modified timestamp. Preserve that day on first edit.
  if (note.editDays) return note.editDays
  return !note.createdDay && Number.isFinite(note.changed) ? [dayKey(new Date(note.changed))] : []
}

export function recordEdit(note: Note, now = new Date()) {
  const date = dayKey(now)
  if (date !== note.createdDay) {
    const days = priorDays(note)
    if (days.at(-1) !== date && !days.includes(date)) note.editDays = [...days, date]
    else if (!note.editDays) note.editDays = days
  }
  note.changed = now.getTime()
}

export function activityByDay(notes: Note[]) {
  const index = new Map<string, DaySummary>()
  function entry(date: string) {
    if (!index.has(date)) index.set(date, { entries: [] })
    return index.get(date)!
  }
  for (const note of notes) {
    if (note.deleted) continue
    if (note.day) entry(note.day).daily = note
    if (note.createdDay) entry(note.createdDay).entries.push({ note, created: true })
    for (const date of new Set(priorDays(note))) {
      if (date !== note.createdDay) entry(date).entries.push({ note, created: false })
    }
  }
  return index
}

export function shiftDate(date: string, mode: CalendarMode, step: number) {
  if (mode === 'week') return offset(date, 7 * step)
  const d = new Date(date + 'T12:00:00')
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + step * (mode === 'year' ? 12 : 1))
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, last))
  return dayKey(d)
}

export function monthDays(date: string) {
  const first = date.slice(0, 7) + '-01'
  const start = week(first)[0]
  const last = offset(shiftDate(first, 'month', 1), -1)
  const length = Math.ceil((week(first).indexOf(first) + Number(last.slice(-2))) / 7) * 7
  return Array.from({ length }, (_, i) => offset(start, i))
}

export function yearGrid(year: number, split = false) {
  const first = year + '-01-01'
  const start = week(first).indexOf(first)
  const days: { date: string; column: number; row: number }[] = []
  const months = []
  const date = new Date(first + 'T12:00:00')
  let origin = 0, rowOffset = 0, columns = 0
  while (date.getFullYear() === year) {
    const index = start + days.length
    const weekIndex = Math.floor(index / 7)
    if (split && date.getMonth() === 6 && date.getDate() === 1) {
      origin = weekIndex
      rowOffset = 9 // month labels, seven weekdays and a spacer
    }
    const column = weekIndex - origin + 1
    columns = Math.max(columns, column)
    if (date.getDate() === 1) months.push({ column, month: date.getMonth() + 1, row: rowOffset + 1 })
    days.push({ date: dayKey(date), column, row: rowOffset + index % 7 + 1 })
    date.setDate(date.getDate() + 1)
  }
  return { days, months, columns }
}
