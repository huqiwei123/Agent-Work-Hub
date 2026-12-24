import test from 'node:test'
import { checkFromWidget, widgetSummary } from '../backend/widgetSummary.ts'
import { dayKey } from '../packages/shared/model.ts'
import assert from 'node:assert/strict'
import { addWidget, checkWidgets, defaultWidgets, moveWidget, occupies, readCountdown } from '../packages/shared/widgets.ts'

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
test('extra-large X feed and medium timeline coexist and do not overlap other widgets', () => {
  const id = 'x-feed:latest'
  const layout = addWidget(addWidget(addWidget(defaultWidgets, 'app:x-feed'), id), 'reader:latest')
  assert.deepEqual(layout.slice(-3), [
    { id: 'app:x-feed', slot: 3 }, { id, slot: 4 }, { id: 'reader:latest', slot: 8 },
  ])
  for (const slot of [4, 5, 6, 7]) {
    assert.ok(occupies(layout[3], slot))
    assert.throws(() => checkWidgets([{ id, slot: 4 }, { id: 'app:other', slot }]))
  }
  assert.throws(() => checkWidgets([{ id, slot: 1 }]))
  const moved = moveWidget(layout, id, 1)
  assert.deepEqual(moved[0], { id, slot: 0 })
  assert.deepEqual(checkWidgets(moved), moved)
})
test('extra-large reader spans both columns, moves by row and coexists with the medium reader', () => {
  const id = 'reader:latest'
  const layout = addWidget(addWidget(defaultWidgets, id), 'app:reader')
  const reader = layout.find(w => w.id === id)
  assert.equal(reader.slot, 4)
  assert.equal(layout.find(w => w.id === 'app:reader').slot, 3)
  for (const slot of [4, 5, 6, 7]) {
    assert.ok(occupies(reader, slot))
    assert.throws(() => checkWidgets([{ id: 'app:other', slot }, reader]))
    assert.throws(() => checkWidgets([reader, { id: 'app:other', slot }]))
  }
  assert.throws(() => checkWidgets([{ id, slot: 1 }]))
  assert.throws(() => checkWidgets([{ id, slot: 4094 }]))
  const top = moveWidget(layout, id, 1)
  assert.deepEqual(top[0], { id, slot: 0 })
  assert.equal(top.length, layout.length)
  assert.deepEqual(checkWidgets(top), top)
  const swapped = moveWidget(top, 'app:reader', 3)
  assert.deepEqual(checkWidgets(swapped), swapped)
  assert.equal(swapped.find(w => w.id === 'app:reader').slot, 3)
  assert.equal(swapped.find(w => w.id === id).slot % 2, 0)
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
    version: 1, feeds: [{ id: 'r', name: '周刊', star: true }], muted: 'sale，促销', items: [
      { id: '1', title: 'Sale', feed: 'r' }, { id: '2', title: '阅读', feed: 'r', read: false, note: '批注' },
      { id: '3', title: '已读', read: true }, { id: '4', title: '今日促销' },
    ],
  })
  assert.equal(reader.unread, 1)
  assert.equal(reader.sources[0].name, '周刊')
  assert.deepEqual(reader.sources[0].items.map(i => i.title), ['阅读'])
})

test('both reader widgets show only the latest visible articles from starred sources', () => {
  const data = { version: 1, muted: '广告', feeds: [
    { id: 's', name: '周刊', star: true, url: 'https://example.org/private', icon: 'https://example.org/logo' },
    { id: 't', name: '简报', star: true }, { id: 'empty', name: '新订阅', star: true },
    { id: 'other', name: '普通订阅' },
  ], items: [
    { id: 'hidden', feed: 's', title: '广告', time: 100 },
    { id: 'other-story', feed: 'other', title: '普通订阅的收藏', time: 101, favorite: true },
    { id: 'saved', feed: 'gone', title: '已取消订阅', favorite: true },
    { id: 'news', feed: 't', title: '简报标题'.repeat(60), time: 1, read: true },
    ...Array.from({ length: 23 }, (_, time) => ({ id: String(time), title: '标题' + time, feed: 's', time,
      read: time === 22, note: '个人笔记', blocks: [{ kind: 'p', text: '正文' }] })),
  ] }
  const medium = summary('reader', data)
  assert.equal(medium.unread, 22)
  assert.deepEqual(medium.sources[0].items.map(i => [i.id, i.read]), [['22', true], ['21', false], ['20', false]])
  assert.equal(medium.sources[1].items[0].title, '简报标题'.repeat(60))
  const overview = () => widgetSummary(workspace('reader', data), 'reader', 'current', undefined, 'reader:latest')
  const result = overview()
  assert.deepEqual(result.sources.map(s => [s.name, s.unread, s.items.length]), [
    ['周刊', 22, 10], ['简报', 0, 1], ['新订阅', 0, 0],
  ])
  assert.equal(result.sources[0].items[0].id, '22')
  assert.equal(result.sources[1].items[0].title, '简报标题'.repeat(60))
  assert.doesNotMatch(JSON.stringify([medium, result]), /example.org|正文|个人笔记|广告|已取消订阅|普通订阅/)
  for (const feed of data.feeds) feed.star = false
  assert.deepEqual(summary('reader', data), { kind: 'reader', unread: 0, sources: [] })
  assert.deepEqual(overview().sources, [])
  assert.equal(data.items.length, 27)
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
