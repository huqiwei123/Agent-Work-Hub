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
