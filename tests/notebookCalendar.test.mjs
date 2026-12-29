import test from 'node:test'
import assert from 'node:assert/strict'
import { dayKey } from '../packages/shared/model.ts'
import { newNote } from '../apps/notebook/book.ts'
import { activityByDay, monthDays, recordEdit, shiftDate, yearGrid } from '../apps/notebook/calendar.ts'
import { fromTemplate, makeTemplate } from '../apps/notebook/templates.ts'

const local = (date, time = '12:00') => new Date(date + 'T' + time + ':00')

test('月历按周一至周日整周展示，跨年、闰月和月末切换不跳过月份', () => {
  const days = monthDays('2024-02-29')
  assert.equal(days[0], '2024-01-29')
  assert.equal(days.at(-1), '2024-03-03')
  assert.equal(days.length, 35)
  assert.equal(monthDays('2021-02-01').length, 28)
  assert.equal(monthDays('2023-01-01').length, 42)
  assert.equal(shiftDate('2024-01-31', 'month', 1), '2024-02-29')
  assert.equal(shiftDate('2024-02-29', 'year', 1), '2025-02-28')
  assert.equal(shiftDate('2026-12-28', 'week', 1), '2027-01-04')
  assert.equal(shiftDate('2024-03-31', 'month', -1), '2024-02-29')
})

test('年度热力图完整覆盖全年，每天位于正确的星期行', () => {
  for (const [year, length] of [[2024, 366], [2025, 365], [2012, 366]]) {
    const { days, months, columns } = yearGrid(year)
    assert.equal(days.length, length)
    assert.equal(months.length, 12)
    assert.equal(days[0].date, year + '-01-01')
    assert.equal(days.at(-1).date, year + '-12-31')
    assert.equal(new Set(days.map(d => d.column + '-' + d.row)).size, length)
    for (const d of days) assert.equal(d.row, local(d.date).getDay() || 7)
    if (year === 2012) assert.equal(columns, 54)
    const split = yearGrid(year, true)
    assert.ok(split.columns <= 28)
    assert.equal(new Set(split.days.map(d => d.column + '-' + d.row)).size, length)
    assert.equal(split.days.find(d => d.date.endsWith('-07-01')).column, 1)
    assert.deepEqual(split.days.map(d => d.date), days.map(d => d.date))
  }
})

test('22 日创建的笔记在 24 日修改多次，重新打开后仍只计入 22 日', () => {
  const note = { ...newNote(), createdDay: '2026-12-22' }
  recordEdit(note, local('2026-12-24', '10:00'))
  recordEdit(note, local('2026-12-24', '18:00'))
  const saved = JSON.parse(JSON.stringify(note))
  assert.deepEqual(saved.editDays, ['2026-12-24'])
  const index = activityByDay([saved])
  assert.deepEqual([...index.keys()], ['2026-12-22'])
  assert.deepEqual(index.get('2026-12-22').entries, [saved])
})

test('模板笔记只按创建日统计，跨月修改不增加篇数，每日笔记入口独立', () => {
  const source = newNote()
  assert.equal(source.createdDay, dayKey(new Date(source.changed)))
  const template = makeTemplate(source, '读书笔记', '', 16, [])
  const note = fromTemplate(template, '', local('2024-02-28', '23:59'))
  note.day = '2024-02-20'
  for (const day of ['2024-02-28','2024-02-29','2024-02-29','2024-03-01']) recordEdit(note, local(day))
  const other = { ...newNote(), createdDay: '2024-02-29' }
  const index = activityByDay([note, other, { ...other, deleted: true }])
  assert.deepEqual(note.editDays, ['2024-02-29', '2024-03-01'])
  assert.equal(index.get(note.day).daily, note)
  assert.equal(index.get(note.day).entries.length, 0)
  assert.deepEqual(index.get('2024-02-28').entries, [note])
  assert.deepEqual(index.get('2024-02-29').entries, [other])
  assert.equal(index.has('2024-03-01'), false)
})

test('缺少创建日的旧笔记不按最后修改时间或历史编辑日计入日历', () => {
  const note = { id: 'old', changed: local('2024-12-31', '23:59').getTime() }
  assert.equal(activityByDay([note]).size, 0)
  recordEdit(note, local('2025-01-01', '00:01'))
  recordEdit(note, local('2025-05-31'))
  const saved = JSON.parse(JSON.stringify(note))
  assert.equal(saved.createdDay, undefined)
  assert.equal(activityByDay([saved]).size, 0)
})
