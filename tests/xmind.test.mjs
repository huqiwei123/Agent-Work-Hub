import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { createMapTool, exampleSheet, moveTopic, rowsOf } from '../local-apps/xmind/map.ts'
import { mapFromArgs, structures } from '../packages/mindmap/map.ts'
import { layout } from '../packages/mindmap/layout.ts'
import { exportXmind, importXmind } from '../local-apps/xmind/file.ts'
import { readCliProposal, validateAppCall } from '../backend/appTools.ts'

const args = { title: '摄影', outline: '器材\n  相机\n    无反\n  镜头\n构图\n\t光影' }
test('XMind CLI and API accept the same scoped draft and reject invalid nesting and tools', () => {
  const { assistantTools } = JSON.parse(readFileSync('local-apps/xmind/manifest.json'))
  const reply = JSON.stringify({ [createMapTool]: args })
  const proposal = readCliProposal(reply, assistantTools)
  assert.deepEqual(proposal, validateAppCall(assistantTools, createMapTool, args))
  assert.equal(readCliProposal(reply, []), undefined)
  assert.throws(() => validateAppCall(assistantTools, createMapTool, { ...args, sheetId: 'existing' }))
  const sheet = mapFromArgs(proposal.args)
  assert.deepEqual(rowsOf(sheet.root).map(r => r.depth), [0,1,2,3,2,1,2])
  assert.notEqual(sheet.id, mapFromArgs(args).id)
  for (const patch of [{ title: ' ' }, { structure: 'invalid' }, { theme: 'constructor' }, { outline: '' },
    { outline: 'A\n B' }, { outline: 'A\n    B' }, { outline: 'A\n'.repeat(151) }, { outline: 'A'.repeat(81) }])
    assert.throws(() => mapFromArgs({ ...args, ...patch }))
})

test('all layouts reserve space for long labels, nested branches, boundaries and summaries', () => {
  const sheet = exampleSheet(0)
  const child = sheet.root.children[0]
  child.text = '这是一个带有多行内容的分支，排版时需要预留足够的空间'
  child.boundary = true
  child.summary = '小结'
  const count = rowsOf(sheet.root).length
  for (const structure of structures) {
    sheet.structure = structure
    const { boxes, lines, w, h } = layout(sheet)
    assert.equal(boxes.length, count)
    assert.ok(lines.every(l => !/NaN|Infinity/.test(l.d)))
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= h)
      for (const b of boxes.slice(i+1))
        assert.ok(a.x+a.w <= b.x || b.x+b.w <= a.x || a.y+a.h <= b.y || b.y+b.h <= a.y, structure)
    }
  }
  child.folded = true
  assert.equal(layout(sheet).boxes.length, count - child.children.length)
  assert.equal(rowsOf(sheet.root).length, count)
})

test('moving a branch prevents cycles, keeps children and expands its new parent', () => {
  const sheet = mapFromArgs(args)
  const [a,b] = sheet.root.children
  b.folded = true
  assert.equal(moveTopic(sheet, a, a.children[0]), false)
  assert.equal(moveTopic(sheet, sheet.root, b), false)
  assert.equal(moveTopic(sheet, a, b, b.children[0]), true)
  assert.equal(b.folded, false)
  assert.equal(b.children[0].children[0].text, '相机')
  assert.deepEqual(rowsOf(sheet.root).map(r => r.depth), [0,1,2,3,4,3,2])
})

test('modern XMind exchange keeps hierarchy, notes, folding and remapped relationships', () => {
  const sheet = mapFromArgs({ ...args, structure: '时间轴' })
  const [a, b] = sheet.root.children
  a.note = '分两次拍摄'
  b.folded = true
  sheet.relations.push({ from: a.id, to: b.id, label: '影响' })
  const [restored] = importXmind(exportXmind(sheet))
  assert.notEqual(restored.id, sheet.id)
  assert.equal(restored.structure, sheet.structure)
  const outline = s => rowsOf(s.root).map(({ item, depth }) => [item.text, depth, item.note, item.folded])
  assert.deepEqual(outline(restored), outline(sheet))
  const [first, second] = restored.root.children
  assert.deepEqual(restored.relations, [{ from: first.id, to: second.id, label: '影响' }])
  assert.throws(() => importXmind(zipSync({ 'content.xml': strToU8('') })), /新版/)
  assert.throws(() => importXmind(zipSync({ 'content.json': strToU8('[]') })), /工作表/)
})
