import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { readCliProposal, validateAppCall } from '../backend/appTools.ts'
import { createHabitTool, habitArgs, habitFromArgs } from '../packages/shared/routineDraft.ts'
import { week, offset } from '../packages/shared/model.ts'
import { complete, due, elapsed, record, report, revise, scheduled, templates, total } from '../packages/shared/routine.ts'
import { addWidget, checkWidgets, moveWidget } from '../packages/shared/widgets.ts'

const days = week('2026-12-19')
const [mon, tue, wed, , fri, sat, sun] = days
const [water, reading, , running] = templates(mon)
const log = (h, d, value) => record(h, d, { time: '09:00', value })

const [tool] = JSON.parse(readFileSync(new URL('../apps/routine/manifest.json', import.meta.url))).assistantTools
const guitar = {
  title: '练吉他', mode: '计时', goal: 20, period: '晚上', from: mon, reminder: '20:30',
  repeat: '指定日', days: '1, 3, 5', icon: '🎸', color: '#7363D8', scene: '旋律',
}
test('habit proposals use the manifest contract and preserve the approved schedule and artwork', () => {
  const h = habitFromArgs(validateAppCall([tool], createHabitTool, guitar).args)
  assert.equal(h.unit, '分钟')
  assert.deepEqual(days.filter(date => scheduled(h, date)), [mon, wed, fri])
  assert.equal(h.reminder, '20:30')
  assert.equal(h.icon, '🎸')
  assert.equal(h.scene, '旋律')
  assert.deepEqual(habitFromArgs(habitArgs(h)), h)
  const swim = habitFromArgs({ ...guitar, icon: '🏊‍♀️', mode: '计数', unit: '米', repeat: '每周几次', quota: 2 })
  assert.equal(swim.quota, 2)
  assert.equal(swim.unit, '米')
  const daily = habitFromArgs({ ...guitar, mode: '打卡', goal: 1, repeat: '每天' })
  assert.equal(daily.unit, '次')
  assert.deepEqual(daily.logs, {})
  assert.equal(daily.id, '')
})
test('invalid artwork, schedules and goal combinations cannot become habits', () => {
  for (const patch of [
    { title: ' ' }, { title: '字'.repeat(41) }, { goal: 1441 }, { goal: 0 }, { goal: 1.5 },
    { mode: '计数' }, { mode: '打卡' }, { mode: '任意' }, { unit: '小时' }, { days: '0,1' },
    { repeat: '每周几次', quota: 8 }, { repeat: '指定日', days: '' }, { reminder: '24:00' },
    { period: '清早' }, { from: '2026-02-29' }, { scene: '<svg>' }, { color: 'url(abc)' },
    { icon: '🎤🎼' }, { icon: '<img>' },
  ]) assert.throws(() => habitFromArgs({ ...guitar, ...patch }))
  assert.throws(() => validateAppCall([tool], createHabitTool, { ...guitar, id: 'existing' }))
})
test('CLI recognizes only an entire habit envelope and checks the same parameter schema', () => {
  const raw = JSON.stringify({ [createHabitTool]: guitar })
  assert.deepEqual(readCliProposal(raw, tool), { tool: createHabitTool, args: guitar })
  for (const text of ['已创建', '例如 ' + raw, '~~~' + raw + '~~~', raw + raw, '{"add_note":{}}'])
    assert.equal(readCliProposal(text, tool), undefined)
  assert.throws(() => readCliProposal(JSON.stringify({ [createHabitTool]: { ...guitar, logs: {} } }), tool))
})

test('history edits preserve other entries, apply to daily and overall progress, and can be undone', () => {
  let h = log(log(water, mon, 5), mon, 3)
  assert.equal(total(water, mon), 0)
  assert.ok(complete(h, mon))
  h = record(h, mon, { time: '08:00', value: 2, note: '早饭' }, 1)
  assert.equal(total(h, mon), 7)
  assert.equal(h.logs[mon][0].note, '早饭')
  assert.equal(report([h], days).done, 0)
  assert.equal(total(record(h, mon, undefined, 0), mon), 5)
})
test('start, weekdays, pauses and target edits do not rewrite the past', () => {
  const h = log({ ...water, repeat: '指定日' }, mon, 8)
  assert.ok(!scheduled(h, offset(mon, -1)))
  assert.deepEqual(days.filter(d => scheduled(h, d)), [mon, wed, fri])
  const changed = revise(h, { goal: 10 }, tue)
  const paused = revise(changed, { state: '已暂停' }, wed)
  const resumed = revise(paused, { state: '进行中' }, fri)
  assert.ok(complete(resumed, mon))
  assert.equal(due([resumed], wed).length, 0)
  assert.equal(report([resumed], days).planned, 2)
  assert.equal(report([resumed], days).done, 1)
})
test('flexible weekly quota counts distinct days, skips unused days and resets on Monday', () => {
  const h = log(log(log(running, mon, 3), mon, 1), wed, 3)
  assert.ok(scheduled(h, fri))
  assert.equal(report([h], days).planned, 3)
  const done = log(h, fri, 3)
  assert.deepEqual(days.filter(d => scheduled(done, d)), [mon, wed, fri])
  assert.ok(scheduled(done, offset(sun, 1)))
  assert.equal(report([done], days).rows[0].percent, 100)
  assert.equal(report([running], days).planned, 3)
  assert.equal(report([log(running, sun, 3)], days).planned, 3)
})
test('timers do not count paused or next-day time', () => {
  const timer = { since: Date.parse(sat + 'T23:59:30'), date: sat, seconds: 20 }
  assert.equal(elapsed({ ...reading, timer }, Date.parse(sun + 'T00:05:00')), 50)
  assert.equal(elapsed({ ...reading, timer: { ...timer, since: 0 } }, Date.now()), 20)
})
test('all three habit widgets coexist, small aligns and large reserves the second row', () => {
  const layout = ['routine:week', 'routine:progress', 'routine:today'].reduce(addWidget, [])
  assert.deepEqual(layout.map(x => x.slot), [0,1,3])
  assert.equal(moveWidget(layout, 'routine:progress', 1, 'end')[1].align, 'end')
  assert.throws(() => checkWidgets([...layout, { id: 'plan:today', slot: 2 }]))
  assert.throws(() => checkWidgets([{ id: 'routine:today', slot: 1, align: 'center' }]))
})
