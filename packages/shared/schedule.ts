import type { Item } from './model.ts'
import { clock, minutes } from './planActions.ts'
export function schedule(
  tasks: Item[],
  day: string,
  now = new Date(),
  prefs = { duration: 30, start: '09:00', end: '22:00', lunch: false }
) {
  const draft: Item[] = []
  const fixed = tasks
    .filter(t => t.date === day && !t.done && t.time && t.end && t.end > t.time)
    .map(t => [minutes(t.time!), minutes(t.end!)])
  if (prefs.lunch) fixed.push([12 * 60, 13 * 60])
  fixed.sort(([a], [b]) => a - b)
  let cursor = Math.max(
    minutes(prefs.start),
    Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15
  )
  for (const t of tasks) {
    if (t.done || t.date !== day || (t.time && t.end && t.end > t.time)) continue
    for (const [start, end] of fixed) {
      if (cursor + prefs.duration <= start) break
      cursor = Math.max(cursor, end)
    }
    if (cursor + prefs.duration > minutes(prefs.end)) break
    draft.push({
      ...t,
      time: clock(cursor),
      end: clock(cursor + prefs.duration),
    })
    cursor += prefs.duration + 15
  }
  return draft
}
