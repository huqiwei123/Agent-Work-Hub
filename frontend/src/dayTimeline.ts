import type { Item } from '../../packages/shared/model.ts'
import { clock, minutes } from '../../packages/shared/planActions.ts'

export type TimedTask = Item & { time: string }
export type DragMode = 'move' | 'time' | 'end'

const step = 5
const minHeight = 30
const lastMinute = 24 * 60 - 1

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
