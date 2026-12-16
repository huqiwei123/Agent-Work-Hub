import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutDay } from '../frontend/src/dayTimeline.ts'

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
