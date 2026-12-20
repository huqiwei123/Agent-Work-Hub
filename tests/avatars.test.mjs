import test from 'node:test'
import assert from 'node:assert/strict'
import { avatarInitial, presets, validAvatar } from '../frontend/src/avatars.ts'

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

test('Only built-in presets and local PNG uploads restore as avatars', () => {
  assert.equal(presets.size, 16)
  assert.equal(new Set([...presets.values()].map((a) => a.position)).size, 16)
  for (const id of presets.keys()) assert.ok(validAvatar(id))
  assert.ok(validAvatar('data:image/png;base64,AAAA'))
  assert.equal(validAvatar('preset:missing-1'), false)
  assert.equal(validAvatar('https://example.org/icon.png'), false)
})
