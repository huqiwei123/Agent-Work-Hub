import assert from 'node:assert/strict'
import test from 'node:test'
import { adjustTask, displayTime, isOverdue, layoutDay, newSlot, timelineScale, workStatus } from '../frontend/src/dayTimeline.ts'

test('home status picks current and next unfinished appointments for today only', () => {
  const date = '2026-12-18'
  const current = { date, time: '10:00', end: '11:00' }
  const next = { date, time: '11:15' }
  const rows = [
    { date, time: '15:00' }, next, { date }, { date, time: '10:01', done: true },
    { date: '2026-12-19', time: '10:03' }, current,
  ]
  assert.deepEqual(workStatus(rows, date, '10:00'), { current, next, hasSchedule: true })
  assert.deepEqual(workStatus(rows, date, '11:00'), { current: undefined, next, hasSchedule: true })
  assert.equal(workStatus(rows, date, '11:15').current, next)
  assert.equal(workStatus(rows, date, '11:16').current, undefined)
  assert.equal(workStatus(rows, '2026-12-20', '10:30').hasSchedule, false)
  assert.equal(displayTime('14:00', true), '下午2:00')
  assert.equal(displayTime('24:00', true), '上午12:00')
})

test('folded timeline preserves short, completed and overlapping tasks and the current hour', () => {
  const blocks = layoutDay([
    { time: '08:55' }, { time: '09:10', end: '10:00' }, { time: '13:00', done: true },
  ])
  const axis = timelineScale(blocks, 11 * 60, true)
  assert.deepEqual(axis.rows.filter(r => r.folded).map(r => [r.start / 60, r.end / 60]),
    [[0, 8], [10, 11], [12, 13], [14, 24]])
  for (const b of blocks) assert.equal(axis.yAt(b.start + b.height) - axis.yAt(b.start), b.height)
  for (let minute = 0; minute <= 1469; minute++) {
    assert.ok(Math.abs(axis.minuteAt(axis.yAt(minute)) - minute) < 0.001)
  }
  assert.equal(timelineScale([], undefined, true).rows.length, 1)
  assert.equal(timelineScale([], undefined, false).yAt(1439), 1439)
})

test('only unfinished tasks past their time are overdue on the timeline', () => {
  const today = '2026-12-17'
  const task = { date: today, time: '14:20', end: '16:20' }
  assert.equal(isOverdue(task, today, '16:19'), false)
  assert.equal(isOverdue(task, today, '16:20'), true)
  assert.equal(isOverdue({ ...task, done: true }, today, '17:14'), false)
  assert.equal(isOverdue(task, '2026-12-18', ''), true)
  assert.equal(isOverdue(task, '2026-12-16', ''), false)
  assert.equal(isOverdue({ date: today, time: '14:20' }, today, '14:20'), false)
  assert.equal(isOverdue({ date: today, time: '14:20' }, today, '14:21'), true)
})

test('new timeline slots snap to five minutes and respect the preferred duration and day boundary', () => {
  assert.deepEqual(newSlot(0, 15), { time: '00:00', end: '00:15' })
  assert.deepEqual(newSlot(568, 45), { time: '09:30', end: '10:15' })
  assert.deepEqual(newSlot(1439, 30), { time: '23:55', end: '23:59' })
})

test('moving a task keeps its duration, even when stopped at a day boundary', () => {
  const task = { id: 'a', time: '09:02', end: '10:15', done: true }
  assert.deepEqual(adjustTask(task, 'move', 28), { ...task, time: '09:32', end: '10:45' })
  assert.deepEqual(adjustTask(task, 'move', -700), { ...task, time: '00:00', end: '01:13' })
  assert.deepEqual(adjustTask(task, 'move', 1000), { ...task, time: '22:46', end: '23:59' })
  assert.equal(adjustTask(task, 'move', 2), task)
  assert.deepEqual(adjustTask({ time: '12:00' }, 'move', -15), { time: '11:45' })
})

test('dragging either edge keeps the opposite time and task data intact', () => {
  const task = { id: 'a', time: '09:02', end: '10:15', important: true }
  assert.deepEqual(adjustTask(task, 'time', -16), { ...task, time: '08:47' })
  assert.deepEqual(adjustTask(task, 'end', 29), { ...task, end: '10:45' })
  assert.equal(adjustTask(task, 'time', -700).time, '00:00')
  assert.equal(adjustTask(task, 'end', 1000).end, '23:59')
  assert.equal(adjustTask(task, 'time', 120).time, '10:10')
  assert.equal(adjustTask(task, 'end', -120).end, '09:07')
  assert.equal(adjustTask(task, 'time', 2), task)
  assert.equal(task.time, '09:02')
})

test('short and start-only tasks resize without silently changing times on click', () => {
  const task = { time: '13:30' }
  assert.equal(adjustTask(task, 'end', 0), task)
  assert.deepEqual(adjustTask(task, 'time', -10), { time: '13:20', end: '14:00' })
  assert.deepEqual(adjustTask(task, 'end', 15), { time: '13:30', end: '14:15' })
  const short = { time: '23:57', end: '23:59' }
  assert.equal(adjustTask(short, 'time', 30), short)
  assert.equal(adjustTask(short, 'end', -30), short)
  assert.deepEqual(adjustTask({ time: '23:59' }, 'end', 30), { time: '23:59' })
})

test('timeline uses minute offsets and shares space only within each overlap group', () => {
  const blocks = layoutDay([
    { time: '11:30', end: '12:15' },
    { time: '09:00', end: '11:30' },
    { time: '09:15', end: '10:00' },
    { time: '09:30', end: '10:30' },
    { time: '10:00', end: '10:45' },
  ])
  assert.deepEqual(blocks.map(b => [b.start, b.height, b.lane, b.columns]), [
    [540, 150, 0, 3],
    [555, 45, 1, 3],
    [570, 60, 2, 3],
    [600, 45, 1, 3],
    [690, 45, 0, 1],
  ])
})

test('short and start-only tasks stay clickable without changing their stored times', () => {
  const tasks = [{ time: '00:00', end: '00:05' }, { time: '00:06' }, { time: '23:59' }]
  const blocks = layoutDay(tasks)
  assert.deepEqual(blocks.map(b => b.start), [0, 6, 1439])
  assert.notEqual(blocks[0].lane, blocks[1].lane)
  assert.ok(blocks.every(b => b.height >= 26))
  assert.equal(tasks[0].end, '00:05')
  assert.equal(tasks[1].end, undefined)
  assert.deepEqual(layoutDay([]), [])
})
