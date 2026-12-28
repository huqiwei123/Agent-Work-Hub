import assert from 'node:assert/strict'
import test from 'node:test'
import { getSchema } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { writingPrompt } from '../backend/notebookAI.ts'
import { layoutModes } from '../packages/shared/notebookAI.ts'
import { layoutResult, layoutTarget, layoutTransaction } from '../apps/notebook/smartLayout.ts'
import { markdownLinkPlugin } from '../apps/notebook/markdownLink.ts'

const schema = getSchema([StarterKit, TableKit])
const p = text => schema.node('paragraph', null, text ? schema.text(text) : null)
const [strict, optimize, deep] = layoutModes
function setup(blocks, from = 1, to = from) {
  const doc = schema.node('doc', null, blocks)
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to), plugins: [markdownLinkPlugin] })
  const source = layoutTarget(state)
  const preview = plan => layoutResult(source, strict, JSON.stringify(plan))
  return { state, source, preview, apply: plan => state.apply(layoutTransaction(state, source, strict, preview(plan), true)).doc }
}

test('只有仅整理格式发送带行号的素材，三种模式均忽略额外指令', () => {
  for (const action of layoutModes) {
    const text = '项目\n\n金额  100'
    const { prompt, instructions } = writingPrompt({ action, id: 'layout', text, instruction: '额外指令' })
    assert.deepEqual(JSON.parse(prompt), { text: action === strict ? '1\t项目\n2\t\n3\t金额  100' : text })
    assert.ok(instructions.includes(action))
    assert.ok(!instructions.includes('额外指令'))
  }
})

test('整篇排版按原文顺序创建标题、列表和表格，保留空格、标点、数字和原有标记', () => {
  const link = schema.mark('link', { href: 'https://example.org/' })
  const first = schema.node('paragraph', null, [
    schema.text('📌  计划'), schema.node('hardBreak'), schema.text(' 价格', [link]), schema.text(' 1.00！ '),
  ])
  const { source, apply } = setup([first, p(''), p('另一项'), p('重复'), p('重复'), p('名称\t价格'), p('茶\t02')])
  assert.equal(source.scope, '全文')
  assert.equal(source.plain, '📌  计划\n 价格 1.00！ \n\n另一项\n重复\n重复\n名称\t价格\n茶\t02')
  const doc = apply([
    { line: 8, kind: 'row' }, { line: 7, kind: 'row' }, { line: 1, kind: 'h2' }, { line: 2, bold: '价格 1.00' },
    { line: 4, kind: 'bullet' }, { line: 5, kind: 'bullet' }, { line: 6, kind: 'bullet' },
  ])
  doc.check()
  assert.equal(doc.textContent, source.doc.textContent)
  assert.equal(doc.firstChild.type.name, 'heading')
  assert.equal(doc.firstChild.attrs.level, 2)
  assert.ok(link.isInSet(doc.child(1).child(1).marks))
  assert.ok(schema.marks.bold.isInSet(doc.child(1).child(1).marks))
  assert.equal(doc.child(2).type.name, 'bulletList')
  assert.equal(doc.child(2).childCount, 3)
  assert.equal(doc.lastChild.type.name, 'table')
  assert.equal(doc.lastChild.firstChild.firstChild.type.name, 'tableHeader')
  assert.equal(doc.lastChild.lastChild.lastChild.textContent, '02')
})

test('仅整理格式不接受改写、错误行号、重复指令、过期结果或插入副本', () => {
  const { state, source, preview, apply } = setup([p('甲乙丙丁')], 2, 4)
  assert.equal(source.plain, '乙丙')
  for (const invalid of [[{ line: 1, text: '伪造', kind: 'h1' }], [{ line: 2, kind: 'ordered' }],
    [{ line: 1, kind: 'h2' }, { line: 1, kind: 'bullet' }], [{ line: 1, kind: 'script' }]])
    assert.throws(() => preview(invalid))
  const doc = apply([{ line: 1, bold: '乙丙' }])
  assert.equal(doc.childCount, 1)
  assert.equal(doc.firstChild.child(1).text, '乙丙')
  assert.equal(doc.textContent, '甲乙丙丁')
  const changed = state.apply(state.tr.insertText('改'))
  assert.throws(() => layoutTransaction(changed, source, strict, preview([]), true))
  assert.throws(() => layoutTransaction(state, source, strict, preview([]), false))
  assert.throws(() => layoutTransaction(state, source, strict, changed.doc.content, true))
})

test('保留复杂块和原样 Markdown 字符，不允许改写覆盖嵌入块', () => {
  const code = schema.node('codeBlock', null, schema.text('保留代码'))
  const { state, source, apply } = setup([p('[资料](https://example.org)'), code, p('后文')])
  assert.ok(!source.plain.includes('保留代码'))
  const doc = apply([{ line: 1, kind: 'h2' }, { line: 2, kind: 'h1' }, { line: 3, kind: 'ordered' }])
  assert.ok(doc.child(1).eq(code))
  assert.equal(doc.textContent, state.doc.textContent)
  for (const mode of [optimize, deep]) {
    assert.throws(() => layoutTransaction(state, source, mode, doc.content, true))
    assert.equal(layoutTransaction(state, source, mode, doc.content, false).doc.childCount, 6)
  }
})
