import type { Item } from './model.ts'
function minutes(time: string) {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}
function clock(n: number) {
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}
// Allocate half-hour blocks only within the user's remaining day.
export function schedule(tasks: Item[], events: Item[], day: string, now = new Date()) {
  const existing = events.filter((e) => e.date === day)
  const draft: Item[] = []
  let cursor = Math.max(9 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15)
  for (const t of tasks) {
    if (t.done || t.date !== day || existing.some((e) => e.title === t.title)) continue
    while (
      cursor + 30 <= 22 * 60 &&
      existing.some((e) => cursor < minutes(e.end!) && cursor + 30 > minutes(e.time!))
    )
      cursor += 15
    if (cursor + 30 > 22 * 60) break
    draft.push({
      id: crypto.randomUUID(),
      title: t.title,
      date: day,
      time: clock(cursor),
      end: clock(cursor + 30),
      tag: t.tag,
    })
    cursor += 45
  }
  return draft
}
