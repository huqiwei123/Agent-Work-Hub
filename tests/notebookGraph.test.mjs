import test from 'node:test'
import assert from 'node:assert/strict'
import { newNote, references } from '../apps/notebook/book.ts'
import { arrange, localGraph, noteGraph } from '../apps/notebook/graph.ts'
import { axon, camera, spatialLayout, traceAxon } from '../apps/notebook/neuralSpace.ts'
import { parseSuggestions, shortlist, suggestionRequest, withLink } from '../apps/notebook/graphSuggestions.ts'

const make = id => ({ ...newNote(), id, title: id })
const link = (type, id) => ({ type, attrs: { id } })

test('三维图谱旋转、缩放后光流仍连接原笔记', () => {
  const points = spatialLayout(new Map([['a', { x: 0, y: 0 }], ['b', { x: 1, y: 1 }]]))
  const a = points.get('a'), b = points.get('b')
  const fibre = axon(a, b, 'a/b')
  assert.deepEqual(fibre, axon(a, b, 'a/b'))
  assert.notDeepEqual(fibre, axon(a, b, 'a/c'))
  for (const project of [camera(900, 600, 1, 0, 0), camera(900, 600, 3, 1.3, -.6)]) {
    const { path, branches } = traceAxon(fibre, project)
    assert.ok(path.startsWith('M' + project(a).x.toFixed(2) + ' ' + project(a).y.toFixed(2) + ' '))
    assert.ok(path.endsWith(' ' + project(b).x.toFixed(2) + ' ' + project(b).y.toFixed(2)))
    assert.ok(branches.length > 2)
    for (const branch of fibre.branches) {
      assert.ok(fibre.trunk.includes(branch.at(-1)))
    }
    assert.doesNotMatch(path, /NaN|Infinity/)
  }
})

test('知识图谱按笔记合并双向引用，保留孤立节点，过滤已删除、跨范围及自身链接', () => {
  const [a, b, c, d, e, f] = 'abcdef'.split('').map(make)
  a.body.content = [{ type: 'paragraph', content: [link('wikiLink', 'b'), link('wikiLink', 'b')] },
    link('card', 'a'), link('card', 'outside'), link('card', 'f')]
  b.body.content = [link('card', 'a'), link('card', 'd')]
  c.body.content = [link('syncBlock', 'a')]
  f.deleted = true
  const graph = noteGraph([a, b, c, d, e, f])
  assert.equal(graph.notes.length, 5)
  assert.equal(graph.edges.length, 3)
  assert.equal(graph.edges[0].mutual, true)
  assert.equal(graph.neighbors.get('e').size, 0)
  const local = localGraph(graph, 'a')
  assert.deepEqual(local.notes.map(n => n.id), ['a', 'b', 'c'])
  assert.equal(local.edges.length, 2)
  assert.deepEqual(arrange(local, 'a').points.get('a'), { x: 0, y: 0 })
  assert.equal(arrange(localGraph(graph, 'e'), 'e').points.size, 1)
})

test('图谱布局稳定，覆盖空库与大批未关联文档', () => {
  assert.equal(arrange(noteGraph([])).points.size, 0)
  const graph = noteGraph(Array.from({ length: 800 }, (_, i) => make('note-' + i)))
  const layout = arrange(graph)
  assert.deepEqual(layout, arrange(graph))
  assert.equal(layout.points.size, graph.notes.length)
  for (const p of layout.points.values()) {
    assert.ok(Math.abs(p.x) <= layout.width / 2 && Math.abs(p.y) <= layout.height / 2)
  }
})

test('AI 只能建议本次发送的候选，确认后才追加正文链接并生成反向引用', () => {
  const [a, b, c, d, e] = ['来源','已有','候选','已删除','反向引用'].map(make)
  a.body.content = [link('card', b.id)]
  c.body.content = [{ type: 'text', text: '字'.repeat(120) + '正文后半部分' }]
  d.deleted = true
  e.body.content = [link('syncBlock', a.id)]
  const notes = [a, b, c, d, e]
  const candidates = shortlist(noteGraph(notes), a)
  assert.deepEqual(candidates.map(c => c.note.id), ['候选'])
  assert.doesNotMatch(suggestionRequest(a, candidates).text, /已删除|正文后半部分|已有|反向引用/)
  const results = parseSuggestions('[{"index":1,"reason":"相关"},{"index":1,"reason":"重复"},{"index":30,"reason":"越界"}]', candidates)
  assert.deepEqual(results, [{ note: c, reason: '相关' }])
  assert.throws(() => parseSuggestions('非 JSON', candidates))
  assert.throws(() => parseSuggestions('[{"index":-1,"reason":"越界"}]', candidates))
  assert.equal(references(a.body, c.id), false)
  assert.equal(withLink(a, e), undefined)
  assert.equal(withLink(a, d), undefined)
  a.readOnly = true
  assert.equal(withLink(a, c), undefined)
  a.readOnly = false
  a.body = withLink(a, c)
  assert.ok(references(a.body, c.id))
  assert.ok(references(a.body, b.id))
  assert.equal(withLink(a, c), undefined)
  assert.ok(noteGraph(notes).neighbors.get(c.id).has(a.id))
})
