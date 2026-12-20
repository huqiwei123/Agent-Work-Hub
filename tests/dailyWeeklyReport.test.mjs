import test from 'node:test'
import assert from 'node:assert/strict'
import { annual, archive, monday, report, reportText, weekNumber } from '../local-apps/daily-weekly-report/report.ts'

function sample() {
  return {
    version: 1,
    entries: [
      { id: 'a', date: '2026-12-31', text: '发布新版', project: '订单', star: true },
      { id: 'b', date: '2027-01-01', text: '回访门店', project: '调研', star: false },
    ],
    notes: { '2026-12-28': { issue: '需要测试账号', plan: '继续回访' } },
    archive: [],
  }
}

test('跨年周完整归档，工作按完成日期归年', () => {
  const data = sample()
  const start = monday('2027-01-01')
  assert.equal(start, '2026-12-28')
  assert.equal(weekNumber(start), 53)
  assert.equal(weekNumber('2027-01-04'), 1)
  assert.deepEqual(report(data, start).lines, ['回访门店', '发布新版'])
  assert.equal(annual(data.entries, '2026').months[11], 1)
  assert.equal(annual(data.entries, '2027').months[0], 1)
  assert.equal(annual(data.entries, '2025').rows.length, 0)
})

test('标星和改项目不改变周报正文，改写和补记保留旧版且不重复统计', () => {
  const data = sample()
  const start = '2026-12-28'
  assert.equal(archive(data, '2026-12-21'), false)
  assert.equal(archive(data, start), true)
  const original = data.archive[0]
  data.entries[0].star = false
  data.entries[0].project = '新项目'
  assert.equal(archive(data, start), false)
  data.entries[0].text = '正式发布'
  data.notes[start].issue = ''
  data.entries.push({ id: 'c', date: '2026-12-31', text: '交接', project: '', star: true })
  assert.equal(archive(data, start), true)
  assert.deepEqual(data.archive.map(a => a.version), [2, 1])
  assert.deepEqual(original.lines, ['回访门店', '发布新版'])
  assert.equal(original.issue, '需要测试账号')
  assert.match(reportText(data.archive[0]), /问题与支持\n无\n\n下周计划\n继续回访/)
  assert.doesNotMatch(reportText(data.archive[0]), /新项目/)
  const year = annual(data.entries, '2026')
  assert.equal(year.rows.length, 2)
  assert.equal(year.weeks, 1)
  assert.equal(year.rows.filter(x => x.star).length, 1)
})
