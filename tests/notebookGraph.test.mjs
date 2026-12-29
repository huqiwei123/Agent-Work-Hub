import test from 'node:test'
import assert from 'node:assert/strict'
import { newNote, references } from '../apps/notebook/book.ts'
import { arrange, noteGraph, placePreview } from '../apps/notebook/graph.ts'
import { graphSearchKeys, searchText } from '../apps/notebook/graphSearch.ts'
import { axon, camera, spatialLayout, traceAxon } from '../apps/notebook/neuralSpace.ts'
import { parseSuggestions, shortlist, suggestionRequest, withLink } from '../apps/notebook/graphSuggestions.ts'
import { generatedTags, tagRequest } from '../apps/notebook/tagGeneration.ts'
import { writingPrompt } from '../backend/notebookAI.ts'

const make = id => ({ ...newNote(), id, title: id })
const link = (type, id) => ({ type, attrs: { id } })

test('悬停预览按实际高度紧贴节点上方，只在画布边缘调整', () => {
  const stage = { width: 1400, height: 950 }
  const hub = { x: 610, y: 520 }
  for (const height of [195, 103]) {
    const card = { width: 290, height }
    assert.deepEqual(placePreview(hub, stage, card), { left: 465, top: 496 - height })
    assert.deepEqual(placePreview({ x: 10, y: 7 }, stage, card), { left: 8, top: 31 })
    assert.deepEqual(placePreview({ x: 1398, y: 939 }, stage, card), { left: 1102, top: 915 - height })
  }
  const short = { width: 900, height: 300 }, card = { width: 290, height: 190 }
  assert.deepEqual(placePreview({ x: 120, y: 150 }, short, card), { left: 144, top: 55 })
  assert.deepEqual(placePreview({ x: 780, y: 150 }, short, card), { left: 466, top: 55 })
})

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
    for (const [i, curve] of [path, ...branches].entries()) {
      const points = i ? fibre.branches[i - 1] : fibre.trunk
      // Each S continues the previous cubic with the same tangent at the joint.
      assert.equal(curve.match(/[A-Z]/g).join(''), 'MC' + 'S'.repeat(points.length - 2))
      const segments = curve.split(/ [CS]/)
      for (const [j, point] of points.entries()) {
        const { x, y } = project(point)
        assert.ok(segments[j].endsWith(x.toFixed(2) + ' ' + y.toFixed(2)))
      }
    }
    for (const branch of fibre.branches) {
      assert.ok(fibre.trunk.includes(branch.at(-1)))
    }
    assert.doesNotMatch(path, /NaN|Infinity/)
  }
})

test('节点在投影视角下重合时，曲线控制点仍然有效', () => {
  const point = { x: 0, y: 0, z: 0 }
  const fibre = axon(point, point, 'overlap')
  const { path, branches } = traceAxon(fibre, camera(800, 600, 1, 0, 0))
  for (const curve of [path, ...branches]) assert.doesNotMatch(curve, /NaN|Infinity/)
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
  assert.deepEqual([...graph.neighbors.get('a')], ['b', 'c'])
  assert.equal(arrange(graph).points.size, 5)
})

test('图谱按中文、首字母、全拼前缀逐步过滤文件、文件夹路径和标签', () => {
  const names = ['工作 / 杭州', '#会议记录', '红茶', 'AWH开发', '重庆旅行']
  const find = query => names.filter(name => graphSearchKeys(name).some(key => key.startsWith(searchText(query))))
  assert.deepEqual(find('h'), names.slice(0, 3))
  assert.deepEqual(find('HuI'), ['#会议记录'])
  assert.deepEqual(find('hyjl'), ['#会议记录'])
  assert.deepEqual(find('会议'), ['#会议记录'])
  assert.deepEqual(find('hz'), ['工作 / 杭州'])
  assert.deepEqual(find('awhkf'), ['AWH开发'])
  assert.deepEqual(find('chongq'), ['重庆旅行'])
  assert.deepEqual(find('zzz'), [])
})

test('标签提示词逐篇区分直接引用、反向引用和互引，只附上相关正文', () => {
  const [a, b, c, d, e, f] = ['本文', '来源', '后续', '互引', '间接', '删除'].map(make)
  a.tags = ['已有']
  a.body.content = [{ type: 'text', text: '本文内容' }, link('wikiLink', b.id), link('card', b.id),
    link('card', d.id), link('card', f.id), link('card', a.id)]
  b.body.content = [link('card', e.id), { type: 'text', text: '参考材料' }]
  c.body.content = [link('syncBlock', a.id)]
  d.body.content = [link('wikiLink', a.id)]
  f.deleted = true
  const { prompt, instructions } = writingPrompt({ id: 'tags', ...tagRequest(a, [c, d, a, b, e, f]) })
  assert.match(instructions, /引用方向/)
  const { current, related } = JSON.parse(JSON.parse(prompt).text)
  assert.deepEqual(current, { title: '本文', body: '本文内容', tags: ['已有'] })
  assert.deepEqual(related.map(({ title, body, relation }) => ({ title, body, relation })), [
    { relation: '该文引用本文', title: '后续', body: '' },
    { relation: '本文与该文互相引用', title: '互引', body: '' },
    { relation: '本文引用该文', title: '来源', body: '参考材料' },
  ])
})

test('分支笔记保留主干引用所在小节，普通链接不自动认定为主干', () => {
  const branch = make('虚拟滚动')
  const overview = make('前端工程手册')
  overview.body.content = [
    { type: 'heading', content: [{ type: 'text', text: '列表性能优化' }] },
    link('card', branch.id),
  ]
  const refs = Array.from({ length: 12 }, (_, i) => ({
    ...make('参考' + i), body: { content: [link('wikiLink', branch.id)] },
  }))
  const { text, instruction } = tagRequest(branch, [branch, ...refs, overview])
  const { related } = JSON.parse(text)
  assert.equal(related[0].title, '前端工程手册')
  assert.deepEqual(related[0].incoming, { kind: '文档卡片', section: '列表性能优化' })
  assert.deepEqual(related[1].incoming, { kind: '正文链接' })
  assert.match(instruction, /关联文章仅供参考/)
  assert.match(instruction, /分支.*参考主干.*上位主题/)
  assert.match(instruction, /主从关系不明确.*仅依据本文/)
})

test('无关联文章时只取本文，长文和大量反向链接仍符合写作请求上限', () => {
  const note = make('本文')
  assert.deepEqual(JSON.parse(tagRequest(note, [note]).text).related, [])
  assert.throws(() => tagRequest(newNote(), []), /标题或正文/)
  note.body.content = [{ type: 'text', text: '"'.repeat(50000) }]
  const refs = Array.from({ length: 20 }, (_, i) => ({
    ...make(String(i)), body: { content: [link('card', note.id), ...note.body.content] },
  }))
  const request = tagRequest(note, [note, ...refs])
  assert.equal(JSON.parse(request.text).related.length, 12)
  assert.doesNotThrow(() => writingPrompt({ id: 'tags', ...request }))
})

test('生成标签保留已有拼写，忽略大小写和重复项，拒绝无效输出', () => {
  assert.deepEqual(generatedTags('["#awh", "AI", "ai", "  #旅行  "]', ['AWH'], ['Ai']), ['Ai', '旅行'])
  assert.deepEqual(generatedTags('[]', [], []), [])
  assert.equal(generatedTags('["1","2","3","4","5","6"]', [], []).length, 5)
  for (const bad of ['模型解释', '{}', '["#"]', '[1]', '["多行\\n标签"]', JSON.stringify(['长'.repeat(25)])])
    assert.throws(() => generatedTags(bad, [], []), /格式/)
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
