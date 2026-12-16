import type { Item } from '../../packages/shared/model.ts'
import { minutes } from '../../packages/shared/planActions.ts'

export type TimedTask = Item & { time: string }

export function layoutDay(tasks: TimedTask[]) {
  // One pixel per minute. Reserve a clickable row even for a point in time.
  const blocks = tasks.map(task => {
    const start = minutes(task.time)
    const height = Math.max(30, task.end ? minutes(task.end) - start : 0)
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
