import assert from 'node:assert/strict'
import test from 'node:test'
import { chatEndpoint } from '../packages/shared/chatEndpoint.ts'

test('DeepSeek base addresses resolve to Chat Completions exactly once', () => {
  const base = 'https://api.deepseek.com'
  for (const path of ['', '/', '/v1', '/v1/']) {
    const expected = base + (path.startsWith('/v1') ? '/v1' : '') + '/chat/completions'
    assert.equal(chatEndpoint(' ' + base + path + ' '), expected)
    assert.equal(chatEndpoint(expected), expected)
  }
  assert.equal(chatEndpoint(base + '/?a=1'), base + '/chat/completions?a=1')
})

test('custom model URLs keep their paths and query parameters', () => {
  for (const url of [
    'https://api.deepseek.com/beta/chat/completions',
    'https://api.deepseek.com.example.org/v1',
    'https://example.org/custom?version=1',
    'http://127.0.0.1:8000/',
  ]) assert.equal(chatEndpoint(url), url)
  assert.throws(() => chatEndpoint('http://api.deepseek.com'), /HTTPS/)
  assert.throws(() => chatEndpoint('https://user@api.deepseek.com'), /API Key/)
  assert.throws(() => chatEndpoint(''), /请求地址/)
})
