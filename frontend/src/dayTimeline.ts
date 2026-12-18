import type { Item } from '../../packages/shared/model.ts'
import { clock, minutes } from '../../packages/shared/planActions.ts'

export type TimedTask = Item & { time: string }
export type DragMode = 'move' | 'time' | 'end'

const step = 5
const minHeight = 30
const lastMinute = 24 * 60 - 1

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

export function newSlot(minute: number, duration: number) {
  const start = Math.max(0, Math.min(24 * 60 - step, Math.round(minute / step) * step))
  return { time: clock(start), end: clock(Math.min(lastMinute, start + duration)) }
}

export function adjustTask(task: TimedTask, mode: DragMode, delta: number): TimedTask {
  const start = minutes(task.time)
  const change = Math.round(delta / step) * step
  if (mode === 'move') {
    const end = task.end ? minutes(task.end) : start
    const offset = Math.max(-start, Math.min(lastMinute - end, change))
    if (!offset) return task
    const moved = { ...task, time: clock(start + offset) }
    if (task.end) moved.end = clock(end + offset)
    return moved
  }
  // A task without an end initially occupies the same span as its visible block.
  const end = task.end ? minutes(task.end) : Math.min(lastMinute, start + minHeight)
  const gap = Math.min(step, end - start)
  const from = mode === 'time' ? Math.max(0, Math.min(start + change, end - gap)) : start
  const to = mode === 'end' ? Math.min(lastMinute, Math.max(end + change, start + gap)) : end
  if (from === start && to === end) return task
  return { ...task, time: clock(from), end: clock(to) }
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

export function layoutDay(tasks: TimedTask[]) {
  // One pixel per minute. Reserve a clickable row even for a point in time.
  const blocks = tasks.map(task => {
    const start = minutes(task.time)
    const height = Math.max(minHeight, task.end ? minutes(task.end) - start : 0)
    return { task, start, height, lane: 0, columns: 1 }
  }).sort((a, b) => a.start - b.start || b.height - a.height || a.task.id.localeCompare(b.task.id))

  // Reuse the first free lane. A gap starts a new group with the full width.
  let i = 0
  while (i < blocks.length) {
    const first = i
    const ends: number[] = []
    do {
      const block = blocks[i++]
      const free = ends.findIndex(end => end <= block.start)
      block.lane = free < 0 ? ends.length : free
      ends[block.lane] = block.start + block.height
    } while (i < blocks.length && ends.some(end => end > blocks[i].start))
    for (let j = first; j < i; j++) blocks[j].columns = ends.length
  }
  return blocks
}
