import test from 'node:test'
import assert from 'node:assert/strict'
import { addWidget, checkWidgets, defaultWidgets, moveWidget, readCountdown } from '../packages/shared/widgets.ts'

test('countdown cards only receive display fields and a consistent deadline', () => {
  const card = { label: '专注', detail: '阅读', status: 'running', end: Date.now() + 15000, remaining: 15000 }
  assert.deepEqual(readCountdown({ ...card, id: 'other', history: [1] }), card)
  assert.ok(readCountdown({ ...card, status: 'paused', end: 0 }))
  for (const patch of [{ end: 0 }, { status: 'idle' }, { status: 'other' }, { end: Infinity },
    { remaining: -1 }, { remaining: NaN }, { label: {} }, { detail: 'a'.repeat(121) }])
    assert.equal(readCountdown({ ...card, ...patch }), undefined)
})

test('move between applications without overlapping the second row of a large widget', () => {
  const original = addWidget(defaultWidgets, 'app:my-list')
  assert.deepEqual(
    original.map((w) => w.slot),
    [0, 1, 3]
  )
  const moved = moveWidget(original, 'plan:agenda', 1)
  assert.deepEqual(moved, [
    { id: 'plan:month', slot: 0 },
    { id: 'plan:agenda', slot: 1 },
    { id: 'app:my-list', slot: 2 },
  ])
  assert.equal(original[0].slot, 0)
  assert.deepEqual(moveWidget(moved, 'plan:agenda', 0), original)
  const lower = moveWidget(original, 'plan:agenda', 4)
  assert.deepEqual(
    lower.map((w) => w.slot),
    [1, 3, 4]
  )
})
test('small widgets can move within a slot and keep their alignment when displaced', () => {
  const original = addWidget(defaultWidgets, 'plan:today')
  const center = moveWidget(original, 'plan:today', 3, 'center')
  assert.deepEqual(center[2], { id: 'plan:today', slot: 3, align: 'center' })
  const right = moveWidget(center, 'plan:today', 3, 'end')
  assert.deepEqual(moveWidget(right, 'plan:today', 3, 'start'), original)
  const swapped = moveWidget(right, 'plan:month', 3)
  assert.deepEqual(swapped[1], { id: 'plan:today', slot: 1, align: 'end' })
  assert.deepEqual(moveWidget(swapped, 'plan:today', 3), right)
})
test('reject invalid, duplicate and overlapping widgets', () => {
  for (const row of [
    { id: 'plan:month', slot: 5 },
    { id: 'app:one', slot: 2 },
    { id: 'unknown', slot: 4 },
    { id: 'app:other', slot: 1.5 },
    { id: 'app:other', slot: Infinity },
    { id: 'plan:today', slot: 3, align: 'outside' },
    { id: 'app:other', slot: 3, align: 'end' },
  ])
    assert.throws(() => checkWidgets([...defaultWidgets, row]))
})
