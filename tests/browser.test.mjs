import assert from 'node:assert/strict'
import test from 'node:test'
import { browserPreferences, destination, homepage, webAddress } from '../packages/shared/browser.ts'
import { generatePassword, readVault, seal, unlock } from '../apps/vault/vault.ts'

test('browser separates typed addresses, searches and unsupported protocols', () => {
  assert.equal(destination('  example.com/a '), 'https://example.com/a')
  assert.equal(destination('http://localhost:8080/test'), 'http://localhost:8080/test')
  assert.equal(destination('猫 和 狗'), 'https://www.bing.com/search?q=' + encodeURIComponent('猫 和 狗'))
  for (const url of ['awh://app/', 'file:///tmp/test', 'javascript:alert(1)', 'data:text/html,hi',
    'https://name:pass@example.com/', 'https://', 'about:blank', 'mailto:hello@example.com']) {
    assert.equal(destination(url), undefined)
    assert.equal(webAddress(url), undefined)
  }
})

test('browser homepage accepts web addresses, never turns invalid entries into searches', () => {
  assert.equal(homepage('   '), '')
  assert.equal(homepage(' example.com:8443/path?q=a#top '), 'https://example.com:8443/path?q=a#top')
  assert.equal(homepage('http://localhost:5000'), 'http://localhost:5000/')
  for (const value of ['search words', 'about:blank', 'https://', 'file:///tmp/file', 'javascript:alert(1)',
    'https://user:pass@example.org/', 'data:text/html,test']) assert.equal(homepage(value), undefined)
  assert.deepEqual(browserPreferences({ homepage: 1, restore: 'true' }), { homepage: '', restore: false })
  assert.deepEqual(browserPreferences({ homepage: 'example.org', restore: true }),
    { homepage: 'https://example.org/', restore: true })
})

test('only authenticated vault data opens, including after a fresh unlock', async () => {
  assert.equal(readVault([]), undefined)
  assert.throws(() => readVault({ version: 2 }), /格式异常/)
  await assert.rejects(unlock('short'), /12/)
  const master = 'sample master password'
  const vault = await unlock(master)
  assert.equal(vault.key.extractable, false)
  vault.accounts.push({ title: 'Example site', origin: 'https://example.org', username: 'sample account',
    password: generatePassword(), id: '1', favorite: false, changed: 5, note: '示例备注' })
  assert.equal(vault.accounts[0].password.length, 24)
  const first = await seal(vault), second = await seal(vault)
  assert.notEqual(first.iv, second.iv)
  assert.notEqual(first.ciphertext, second.ciphertext)
  const stored = JSON.stringify(first)
  for (const field of [master, ...Object.values(vault.accounts[0]).filter(v => typeof v === 'string' && v.length > 1)])
    assert.ok(!stored.includes(field))
  assert.deepEqual((await unlock(master, readVault(JSON.parse(stored)))).accounts, vault.accounts)
  await assert.rejects(unlock('wrong password', first), /不正确/)
  await assert.rejects(unlock(master, { ...first, iv: second.iv }), /损坏/)
})
