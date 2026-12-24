import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { complete, custom, writingGroups } from '../packages/shared/notebookAI.ts'
import { noteCanvas, writingPrompt } from '../backend/notebookAI.ts'
import { writingTarget, writingTransaction } from '../apps/notebook/writing.ts'

test('笔记 AI 每项指令均有任务，限定上下文，不允许伪造指令或附带额外数据', () => {
  const request = { id: 'test', text: '待编辑', instruction: '自定义要求', suffix: '后文', secret: '其他资料' }
  for (const action of [complete, custom, ...Object.values(writingGroups).flat()]) {
    const { prompt, instructions } = writingPrompt({ ...request, action })
    assert.deepEqual(JSON.parse(prompt), action === complete ? { text: '待编辑', suffix: '后文' } : { text: '待编辑' })
    assert.equal(instructions.includes(request.instruction), action === custom)
  }
  assert.throws(() => writingPrompt({ ...request, action: '伪造' }))
  assert.throws(() => writingPrompt({ ...request, action: custom, instruction: '' }))
  assert.throws(() => writingPrompt({ ...request, action: complete, text: '长'.repeat(40001) }))
})

test('导出 Canvas 按行生成纯文字节点和连线，拒绝空画布', () => {
  const { nodes, edges } = JSON.parse(noteCanvas('旅行计划\n住宿\n路线'))
  assert.deepEqual(nodes.map(n => n.text), ['旅行计划', '住宿', '路线'])
  assert.ok(nodes.every(n => n.type === 'text'))
  assert.ok(edges.every((e, i) => e.fromNode === nodes[0].id && e.toNode === nodes[i+1].id))
  assert.throws(() => noteCanvas('只有标题'))
})

const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, paragraph: { content: 'text*', group: 'block' },
  photo: { group: 'block', atom: true }, text: {},
} })
const p = s => schema.node('paragraph', null, schema.text(s))
const doc = schema.node('doc', null, [p('原文示例'), schema.node('photo'), p('下文')])
const select = (from, to) => EditorState.create({ doc, selection: TextSelection.create(doc, from, to) })
test('笔记 AI 优先处理选区，单段改写保留两侧文字，回复只能作为文本，拒绝过期结果', () => {
  const state = select(2, 4)
  const target = writingTarget(state, '缩短内容')
  assert.equal(target.text, '文示')
  assert.equal(writingTarget(select(3), '优化写作').text, '原文示例')
  assert.equal(writingTarget(select(3), '继续写作').text, '原文')
  const tr = writingTransaction(state, target, '缩短内容', '<b>字</b>', true)
  assert.equal(tr.doc.firstChild.textContent, '原<b>字</b>例')
  assert.throws(() => writingTransaction(state.apply(tr), target, '缩短内容', '字', true))
})

test('笔记 AI 跨图片选区只能插入结果，不覆盖原有块', () => {
  const state = select(1, 10)
  const target = writingTarget(state, '总结')
  assert.equal(target.replace, false)
  assert.throws(() => writingTransaction(state, target, '总结', '结果', true))
  const tr = writingTransaction(state, target, '总结', '结果', false)
  assert.equal(tr.doc.child(1).type.name, 'photo')
  assert.equal(tr.doc.lastChild.textContent, '结果')
})

test('跨段改写保留选区两侧的文字和结果分段', () => {
  const doc = schema.node('doc', null, [p('先去看山'), p('再去看海')])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 3, 9) })
  const target = writingTarget(state, '优化写作')
  const tr = writingTransaction(state, target, '优化写作', '登山\n然后', true)
  assert.equal(tr.doc.childCount, 2)
  assert.equal(tr.doc.firstChild.textContent, '先去登山')
  assert.equal(tr.doc.lastChild.textContent, '然后看海')
})
