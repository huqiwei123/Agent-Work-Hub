import type { TimedTask } from '../../packages/shared/timeline.ts'
export * from '../../packages/shared/timeline.ts'

export function isOverdue(task: TimedTask, today: string, minute: string) {
  if (task.done) return false
  if (task.date !== today) return task.date < today
  return task.end ? task.end <= minute : task.time < minute
}
