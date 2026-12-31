import assert from 'node:assert/strict'
import test from 'node:test'
import { newConnection } from '../packages/shared/agent.ts'
import { featureConnection, featureKeys, needsImage, updateFeature } from '../packages/shared/featureModels.ts'
import { complete, custom, emojiAction, gifStickerAction, layoutModes, notebookFeature, stickerAction } from '../packages/shared/notebookAI.ts'
import { coverRequest } from '../apps/notebook/coverArt.ts'
import { coverGroups } from '../apps/notebook/coverStyles.ts'
import { tagRequest } from '../apps/notebook/tagGeneration.ts'
import { suggestionRequest } from '../apps/notebook/graphSuggestions.ts'

const main = { ...newConnection(), id: 'main', model: 'text' }
const extra = { ...main, id: 'extra', primary: false, model: 'fallback', additionalModels: 'draw, translate' }
const rows = [main, extra]
const choice = { connection: 'extra', model: 'draw' }

test('未指定功能跟随全局，固定后独立选择连接和其他模型，重置恢复跟随', () => {
  for (const key of featureKeys) assert.equal(featureConnection(rows, {}, key), main)
  const prefs = updateFeature(rows, {}, 'cover', { ...choice, key: 'secret', url: 'private' })
  assert.deepEqual(prefs, { cover: choice })
  assert.equal(featureConnection(rows, prefs, 'cover').id, extra.id)
  assert.equal(featureConnection(rows, prefs, 'cover').model, 'draw')
  assert.equal(featureConnection(rows, prefs, 'gifSticker'), main)
  assert.equal(extra.model, 'fallback')
  const changed = [{ ...main, primary: false }, { ...extra, primary: true }]
  assert.equal(featureConnection(changed, prefs, 'cover').model, 'draw')
  assert.equal(featureConnection(changed, updateFeature(changed, prefs, 'cover', null), 'cover').model, 'fallback')
})

test('失效连接或已移除的 API 模型不把内容改发给全局提供商', () => {
  const prefs = { gifSticker: choice }
  assert.equal(featureConnection([main], prefs, 'gifSticker'), undefined)
  assert.equal(featureConnection([main, { ...extra, additionalModels: '' }], prefs, 'gifSticker'), undefined)
  assert.throws(() => updateFeature(rows, {}, '__proto__', choice))
  assert.throws(() => updateFeature(rows, {}, 'cover', { ...choice, model: 'unknown' }))
  assert.throws(() => updateFeature(rows, {}, 'cover', { connection: 'extra' }))
  assert.throws(() => updateFeature(rows, {}, 'cover', undefined))
})

test('文字任务可用 Claude Code，生图可指定 Codex 或 API，CLI 允许自动选择', () => {
  const cli = [{ ...main, kind: 'claude' }, { ...extra, kind: 'codex' }]
  const auto = { connection: 'main', model: '' }
  assert.deepEqual(updateFeature(cli, {}, 'coverText', auto), { coverText: auto })
  for (const key of ['sticker', 'gifSticker', 'emoji', 'cover']) {
    assert.ok(needsImage(key))
    assert.throws(() => updateFeature(cli, {}, key, auto))
    assert.equal(updateFeature(cli, {}, key, choice)[key].model, 'draw')
    assert.throws(() => updateFeature(cli, {}, key, { ...choice, model: '--bad' }))
  }
})

test('按笔记操作区分封面、贴图、表情与各项文本功能，不从提示词猜测用途', () => {
  const note = { id: 'n', title: 'AI 贴图', body: '<p>测试</p>' }
  const style = coverGroups[0].styles[0]
  assert.equal(notebookFeature(coverRequest('测试', style)), 'cover')
  assert.equal(notebookFeature(coverRequest('测试', style, undefined, 'code')), 'coverText')
  assert.equal(notebookFeature(tagRequest(note, [])), 'tags')
  assert.equal(notebookFeature(suggestionRequest(note, [])), 'links')
  for (const [action, expected] of [
    [gifStickerAction, 'gifSticker'], [stickerAction, 'sticker'], [emojiAction, 'emoji'], [complete, 'complete'],
    [custom, 'writing'], ['优化写作', 'writing'], ['简体中文', 'translate'], ...layoutModes.map(mode => [mode, 'layout']),
  ]) assert.equal(notebookFeature({ action, purpose: 'feedTranslate' }), expected)
})
