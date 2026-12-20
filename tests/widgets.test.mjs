import test from 'node:test'
import { checkFromWidget, widgetSummary } from '../backend/widgetSummary.ts'
import { dayKey } from '../packages/shared/model.ts'
import assert from 'node:assert/strict'
import { addWidget, checkWidgets, defaultWidgets, moveWidget, readCountdown } from '../packages/shared/widgets.ts'

test('countdown cards receive a consistent deadline and only supported fields', () => {
  const card = { label: '专注', detail: '阅读', status: 'running', end: Date.now() + 15000, remaining: 15000 }
  assert.deepEqual(readCountdown({ ...card, id: 'other', history: [1] }), card)
  const settings = { cycles: 4, short: 5, long: 15 }
  assert.deepEqual(readCountdown({ ...card, pomodoro: { ...settings, id: 'other' } }), { ...card, pomodoro: settings })
  for (const patch of [{ cycles: 0 }, { cycles: 1.5 }, { short: -1 }, { long: 1441 }, { long: '15' }])
    assert.deepEqual(readCountdown({ ...card, pomodoro: { ...settings, ...patch } }), card)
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

const workspace = (id, data, extra = {}) => ({
  app: () => ({ info: { id, builtin: true, enabled: true, hash: 'current', ...extra } }),
  storage: () => data,
  widgetData: () => data,
})
const summary = (id, data) => widgetSummary(workspace(id, data), id, 'current', '2026-12-20')

test('widget snapshots omit deleted records, document bodies and muted articles', () => {
  const note = { id: 'a', title: '文档', changed: 10, body: '隐私' }
  const notes = summary('notebook', [{ notes: [note, { ...note, deleted: true }] }])
  assert.deepEqual(notes.items, [{ id: 'a', title: '文档', changed: 10 }])
  const idea = { id: 'i', title: '想法', kind: '文字', created: 1, snapshot: '网页正文' }
  const ideas = summary('ideas', { version: 1, items: [idea, { ...idea, deleted: true }, { ...idea, archived: true }] })
  assert.deepEqual(ideas.items, [{ id: 'i', title: '想法', type: '文字' }])
  const reader = summary('reader', {
    version: 1, feeds: [{ id: 'r', name: '周刊' }], muted: 'sale，促销', items: [
      { id: '1', title: 'Sale', feed: 'r' }, { id: '2', title: '阅读', feed: 'r', note: '批注' },
      { id: '3', title: '已读', read: true }, { id: '4', title: '今日促销' },
    ],
  })
  assert.equal(reader.unread, 1)
  assert.deepEqual(reader.items, [{ id: '2', title: '阅读', source: '周刊' }])
})

test('ledger widget uses the current month, excludes transfers and respects hidden amounts', () => {
  const book = {
    version: 1, entries: [
      { date: '2026-12-01', kind: '支出', cents: 999 }, { date: '2026-12-02', kind: '收入', cents: 20000 },
      { date: '2026-12-11', kind: '转账', cents: 800 }, { date: '2026-11-30', kind: '支出', cents: 1234 },
    ], budgets: [{ month: '2026-12', cents: 5000 }, { month: '2026-11', cents: 7000 }],
  }
  assert.deepEqual(summary('ledger', book).amounts, { expense: 999, income: 20000, budget: 5000 })
  assert.deepEqual(summary('ledger', { ...book, mask: true }), { kind: 'ledger', amounts: null, total: 3 })
})

test('project widget uses the actual completion column and prioritizes upcoming tasks', () => {
  const project = { id: 'p', name: '设计', columns: [{ id: 'released', done: true }], tasks: [
    { id: 'one', column: 'released' }, { id: 'two', archived: true }, { id: 'later', due: '2026-12-26' },
    { id: 'now', due: '2026-12-20' }, { id: 'backlog' },
  ] }
  const tile = summary('projects', { version: 1, current: 'p', projects: [project] })
  assert.deepEqual([tile.total, tile.done, ...tile.items.map(i => i.id)], [4, 1, 'now', 'later'])
})

test('widget actions stay scoped to the active checklist and preserve earlier dates', () => {
  const id = 'my-abc12345'
  const entry = { id: 't', title: '出发', body: '2020-01-01' }
  const ws = workspace(id, [entry], { builtin: false, name: '旅行', description: '自定义清单 · 旅行',
    permissions: ['storage.read','storage.write'] })
  assert.throws(() => checkFromWidget(ws, id, 'stale', entry.id))
  checkFromWidget(ws, id, 'current', entry.id)
  assert.equal(entry.body, '2020-01-01,' + dayKey())
  assert.equal(widgetSummary(ws, id, 'current').done, 1)
  checkFromWidget(ws, id, 'current', entry.id)
  assert.equal(entry.body, '2020-01-01')
  const local = workspace('ledger', null, { builtin: false })
  local.widgetData = local.storage = () => assert.fail('local app data must not be read')
  assert.deepEqual(widgetSummary(local, 'ledger', 'current'), { kind: 'local' })
  assert.throws(() => checkFromWidget(local, 'ledger', 'current', entry.id))
})
