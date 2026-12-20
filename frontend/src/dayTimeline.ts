import type { Item } from '../../packages/shared/model.ts'
import type { TimedTask } from '../../packages/shared/timeline.ts'
export * from '../../packages/shared/timeline.ts'

export function displayTime(value: string, clock12: boolean) {
  if (!clock12) return value
  const [hour, minute] = value.split(':')
  return (+hour % 24 < 12 ? '上午' : '下午') + (+hour % 12 || 12) + ':' + minute
}

export function workStatus(tasks: Item[], today: string, minute: string) {
  const agenda = tasks.filter((t): t is TimedTask => t.date === today && !!t.time)
  const pending = agenda.filter(t => !t.done && !isOverdue(t, today, minute))
    .sort((a, b) => a.time.localeCompare(b.time))
  return {
    current: pending.find(t => t.time <= minute),
    next: pending.find(t => t.time > minute),
    hasSchedule: agenda.length > 0,
  }
}

export function isOverdue(task: TimedTask, today: string, minute: string) {
  if (task.done) return false
  if (task.date !== today) return task.date < today
  return task.end ? task.end <= minute : task.time < minute
}

export function timelineScale(blocks: { start: number; height: number }[], now: number | undefined, compact: boolean) {
  const rows: { start: number; end: number; top: number; height: number; folded: boolean }[] = []
  let top = 0
  for (let start = 0; start < 1440; start += 60) {
    const end = start + 60
    const folded = compact && !(now !== undefined && start <= now && now < end)
      && !blocks.some(b => b.start < end && b.start + b.height > start)
    const previous = rows.at(-1)
    if (folded && previous?.folded) {
      previous.end = end
    } else {
      const height = folded ? 30 : 60
      rows.push({ start, end, top, height, folded })
      top += height
    }
  }
  // Use the same scale in both directions so dragging and creating keep their clock times.
  function yAt(minute: number) {
    const row = rows.find(r => minute < r.end)
    return row ? row.top + (minute - row.start) * row.height / (row.end - row.start) : top + minute - 1440
  }
  function minuteAt(y: number) {
    const row = rows.find(r => y < r.top + r.height)
    return row ? row.start + (y - row.top) * (row.end - row.start) / row.height : 1440 + y - top
  }
  return { rows, yAt, minuteAt }
}
