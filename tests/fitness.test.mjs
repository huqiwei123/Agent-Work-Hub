import test from 'node:test'
import assert from 'node:assert/strict'
import { addToDay, changeTag, copyPrevious, filters, initialFitness, move, parts, removeEntry } from '../local-apps/fitness/fitness.ts'
import { week } from '../packages/shared/model.ts'

test('跨年复制训练周，保留顺序、独立训练组和休息日，同日不重复添加', () => {
  const data = initialFitness()
  const days = week('2027-01-06')
  addToDay(data, days[1], ['bench'])
  assert.equal(copyPrevious(data, days), false)
  assert.equal(data.plans[days[1]].length, 1)
  addToDay(data, '2026-12-28', ['squat', 'cross', 'squat'])
  const list = data.plans['2026-12-28']
  assert.equal(list.length, 2)
  move(list, list[1], list[0])
  list[1].sets[0].weight = 37.5
  assert.ok(copyPrevious(data, days))
  assert.equal(data.plans[days[1]], undefined)
  assert.deepEqual(data.plans[days[0]], list)
  data.plans[days[0]][1].sets[0].weight = 0
  assert.equal(list[1].sets[0].weight, 37.5)
  assert.equal(list[1].sets[1].weight, 0)
  removeEntry(data, 'stretch', data.entries.stretch[0])
  assert.deepEqual(Object.values(data.plans).flat().map(t => t.id), ['squat', 'squat'])
})

test('动作、拉伸和视频的标签相互独立，预设部位可排序且不可删除', () => {
  const data = initialFitness()
  const tags = data.tags.action
  move(tags, tags.at(-1), tags[0])
  assert.equal(filters(data, 'action')[0], parts.at(-1))
  assert.equal(changeTag(data, 'action', '肩部', ''), false)
  assert.equal(changeTag(data, 'stretch', '', '胸肌'), false)
  assert.equal(filters(data, 'stretch').includes('胸肌'), false)
  for (const kind of ['action', 'stretch', 'video']) assert.ok(changeTag(data, kind, '', '户外'))
  data.entries.action[0].labels.push('户外')
  assert.ok(changeTag(data, 'action', '户外', '器械'))
  assert.ok(data.entries.action[0].labels.includes('器械'))
  assert.ok(changeTag(data, 'action', '器械', ''))
  assert.equal(data.entries.action[0].labels.includes('器械'), false)
  assert.deepEqual(data.tags.video, ['户外'])
  assert.deepEqual(data.tags.stretch, ['髋部拉伸', '户外'])
})
