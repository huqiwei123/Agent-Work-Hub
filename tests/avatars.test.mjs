import test from 'node:test'
import assert from 'node:assert/strict'
import { avatarGroups, avatarInitial, presets, validAvatar } from '../frontend/src/avatars.ts'

test('Default avatar uses an uppercase initial for Chinese and Latin names', () => {
  for (const [name, letter] of [
    ['胡琪炜', 'H'],
    ['  lucy ', 'L'],
    ['小胡', 'X'],
    ['张三', 'Z'],
    ['欧阳', 'O'],
    ['曾文', 'Z'],
    ['  ', '?'],
  ]) {
    assert.equal(avatarInitial(name), letter)
  }
})

test('The four avatar styles each offer twelve distinct portraits', () => {
  assert.deepEqual(avatarGroups.map((g) => g.name), ['黑白素描', '油画肖像', '赛博科技', '可爱动物'])
  for (const group of avatarGroups) assert.equal(group.items.length, 12)
  assert.equal(presets.size, 48)
  assert.equal(new Set([...presets.values()].map((a) => JSON.stringify([a.src, a.position]))).size, 48)
})

test('Only built-in presets and local PNG uploads restore as avatars', () => {
  for (const id of presets.keys()) assert.ok(validAvatar(id))
  for (let i = 1; i <= 4; i++) {
    assert.ok(validAvatar('preset:anime-' + i))
    assert.equal(presets.has('preset:anime-' + i), false)
  }
  assert.equal(validAvatar('preset:anime-5'), false)
  assert.equal(validAvatar('preset:cyber-13'), false)
  assert.ok(validAvatar('data:image/png;base64,AAAA'))
  assert.equal(validAvatar('preset:missing-1'), false)
  assert.equal(validAvatar('https://example.org/icon.png'), false)
})
