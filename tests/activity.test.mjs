import test from 'node:test'
import assert from 'node:assert/strict'
import { recordActivity, summarize } from '../packages/shared/activity.ts'
import { schedule } from '../packages/shared/schedule.ts'

test('Activity keeps days unique across apps, filters by year and counts only foreground visits', () => {
  const log = { since: '2024-01-01', paused: false, apps: [] }
  const a = { name: '工作规划', id: 'plan' },
    b = { name: '清单', id: 'check' }
  recordActivity(log, a, '2024-02-29')
  recordActivity(log, b, '2024-02-29')
  recordActivity(log, b, '2024-12-31')
  recordActivity(log, a, '2025-01-01')
  log.paused = true
  recordActivity(log, a, '2025-01-02')
  const t = summarize(log, '2025-01-02', '2024')
  assert.equal(t.active, 2)
  assert.equal(t.total, 3)
  assert.equal(t.months.length, 12)
  assert.equal(t.weeks.at(-1).total, 3)
  assert.equal(t.cells.filter((d) => d.level >= 0).length, 366)
  assert.equal(t.ranking[0].name, '清单')
  assert.equal(summarize(log, '2025-01-02', '2024', 'check').total, 2)
  assert.equal(summarize(log, '2025-01-02', '2025').total, 1)
})
test('Calendar covers partial weeks and distinguishes days before recording from zero visits', () => {
  const stats = summarize({ since: '2012-01-02', paused: false, apps: [] }, '2012-12-31', '2012')
  assert.equal(stats.weeks.length, 54)
  assert.equal(stats.cells.find((d) => d.date === '2012-01-01').level, -2)
  assert.equal(stats.cells.find((d) => d.date === '2012-01-02').level, 0)
  assert.equal(stats.total, 0)
})
test('Schedule respects preferred hours, duration and lunch break', () => {
  const day = '2026-01-02'
  const tasks = Array.from({ length: 5 }, () => ({ date: day }))
  const rows = schedule(tasks, day, new Date(day + 'T09:00:00'), {
    start: '11:00',
    end: '14:00',
    duration: 45,
    lunch: true,
  })
  assert.deepEqual(
    rows.map((t) => t.time),
    ['11:00', '13:00']
  )
  assert.equal(rows[1].end, '13:45')
})
