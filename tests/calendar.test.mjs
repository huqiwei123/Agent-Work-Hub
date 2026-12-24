import assert from 'node:assert/strict'
import test from 'node:test'
import { calendarDays, defaults, proposeSchedule, shift, timeLabel } from '../apps/plan/calendar.ts'
import { layoutDay, timelineScale } from '../packages/shared/timeline.ts'

test('one shared week scale keeps all occupied hours and compresses only common gaps', () => {
  const blocks = [
    layoutDay([{ time: '08:30', end: '10:00' }]),
    layoutDay([{ time: '09:30', end: '11:00', done: true }]),
    layoutDay([{ time: '19:00', end: '21:30' }]),
  ]
  const axis = timelineScale(blocks.flat(), undefined, true)
  assert.deepEqual(axis.rows.filter(r => !r.folded).map(r => r.start / 60), [8, 9, 10, 19, 20, 21])
  assert.deepEqual(axis.rows.filter(r => r.folded).map(r => [r.start / 60, r.end / 60]), [[0, 8], [11, 19], [22, 24]])
  assert.equal(axis.minuteAt(30 + 180 + 30 + 15), 19 * 60 + 15)
  assert.equal(timeLabel('24:00', true), '上午12:00')
})

test('period navigation clamps month ends and respects the first weekday', () => {
  assert.equal(shift('2028-01-31', '月', 1), '2028-02-29')
  assert.equal(shift('2026-01-31', '月', 1), '2026-02-28')
  assert.equal(shift('2027-01-01', '周', -1), '2026-12-25')
  assert.equal(shift('2026-12-31', '日', 1), '2027-01-01')
  assert.equal(calendarDays('2026-12-18', '周', true)[0], '2026-12-13')
  const month = calendarDays('2026-12-18', '月', false)
  assert.equal(month[0], '2026-11-30')
  assert.equal(month.at(-1), '2027-01-03')
})

test('draft follows priority and workdays, respects scheduled blocks and does not mutate backlog', () => {
  const days = ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21']
  const items = [
    { id: 'a', date: days[1], time: '10:00' },
    { id: 'b', date: days[1], time: '10:30', end: '11:30', done: true },
    { id: 'regular', date: days[0] },
    { id: 'important', important: true, date: days[0] },
    { id: 'urgent', priority: 'urgent', date: days[0] },
    { id: 'done', done: true, date: days[0] },
  ]
  const snapshot = structuredClone(items)
  const prefs = { ...defaults, end: '13:30', workdays: 5, lunch: true }
  const now = new Date('2026-12-18T09:48:00')
  const draft = proposeSchedule(items, items, days, prefs, now)
  assert.deepEqual(draft.map(t => [t.id, t.date, t.time]), [
    ['urgent', days[1], '11:30'], ['important', days[1], '13:00'], ['regular', days[4], '09:00'],
  ])
  assert.deepEqual(items, snapshot)
  assert.equal(proposeSchedule(items, [items[2]], days.slice(2, 4), prefs, now).length, 0)
})
