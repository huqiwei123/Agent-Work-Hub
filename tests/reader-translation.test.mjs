import assert from 'node:assert/strict'
import test from 'node:test'
import { isEnglish, translatedArticle, translationPlan } from '../apps/reader/translation.ts'
import { mergeFeed } from '../apps/reader/feeds.ts'
import { translateArticle } from '../backend/readerTranslation.ts'
import { chat } from '../backend/assistant.ts'

const prose = text => ({ kind: 'p', text })
const title = 'How we build AI agents'
const input = texts => ({ id: 'reader', title, texts })
const run = (texts, ask, signal = new AbortController().signal) => translateArticle(input(texts), signal, ask)

test('reader detects English locally from prose, ignoring code, image captions and URL tokens', () => {
  assert.ok(isEnglish(title, [prose('This is an article about machine learning.')]))
  assert.ok(isEnglish(title, []))
  assert.ok(!isEnglish(title, [prose('本文讨论如何使用 Agent 开发新应用。')]))
  assert.ok(!isEnglish('实际操作', [{ kind: 'code', text: title }, { kind: 'image', text: title }]))
  assert.ok(!isEnglish('記事', [prose('https://the.new.model/for/you')]))
  assert.ok(!isEnglish('', [prose('Le développement de modèles linguistiques dans les universités françaises.')]))
})

test('translation keeps links local and preserves original blocks, code and pictures', () => {
  const blocks = [
    { ...prose('Read the guide.'), links: [{ start: 9, end: 14, href: 'https://example.org/private' }] },
    { kind: 'code', text: 'privateCode()' }, { kind: 'image', text: 'privatePhoto', src: 'https://example.org/image' },
    prose('中文段落'),
  ]
  const plan = translationPlan(title, blocks)
  assert.deepEqual(plan.texts, [title, 'Read the ⟦0⟧guide⟦/0⟧.'])
  const result = translatedArticle(title, blocks, plan, ['我们如何构建智能体', '请阅读⟦0⟧指南⟦/0⟧。'])
  assert.equal(result.title, '我们如何构建智能体')
  assert.equal(result.blocks[0].text, '请阅读指南。')
  assert.deepEqual(result.blocks[0].links, [{ start: 3, end: 5, href: 'https://example.org/private' }])
  assert.deepEqual(result.blocks.slice(1), blocks.slice(1))
  assert.equal(blocks[0].text, 'Read the guide.')
})

test('one request contains the whole article, including long paragraphs and more than 50 blocks', async () => {
  const long = 'The article discusses reliable agents. '.repeat(800)
  const blocks = [prose(long.trim()), ...Array.from({ length: 60 }, () => prose('This is a follow-up.'))]
  const plan = translationPlan(title, blocks)
  assert.deepEqual(plan.texts, [title, ...blocks.map(b => b.text)])
  let calls = 0
  const rows = await run(plan.texts, async prompt => {
    calls++
    assert.deepEqual(JSON.parse(prompt), { title, texts: plan.texts })
    return JSON.stringify(['标题', '长文正文', ...Array(60).fill('后续内容')])
  })
  assert.equal(calls, 1)
  const article = translatedArticle(title, blocks, plan, rows)
  assert.equal(article.title, '标题')
  assert.equal(article.blocks[0].text, '长文正文')
  assert.equal(article.blocks.at(-1).text, '后续内容')
  await assert.rejects(run(['a'.repeat(100001)], assert.fail), /过长/)
})

test('earlier long paragraph caches still align with the next paragraph', () => {
  const blocks = [prose('The article. '.repeat(300)), prose('The last paragraph.')]
  const result = translatedArticle(title, blocks, translationPlan(title, blocks), ['标题', '开头', '结尾', '末段'])
  assert.deepEqual(result.blocks.map(b => b.text), ['开头结尾', '末段'])
})

test('incomplete, altered and untranslated results are rejected without more requests', async () => {
  const texts = ['The ⟦0⟧change⟦/0⟧ was -3.5%.']
  const good = '⟦0⟧变动⟦/0⟧为 -3.5%。'
  assert.deepEqual(await run(texts, async () => JSON.stringify([good])), [good])
  for (const bad of [[], ['⟦0⟧变动⟦/0⟧为 3.5%。'], ['变动为 -3.5%。'], texts]) {
    let calls = 0
    await assert.rejects(run(texts, async () => { calls++; return JSON.stringify(bad) }), /检查/)
    assert.equal(calls, 1)
  }
  const controller = new AbortController()
  await assert.rejects(run(texts, async () => { controller.abort(); return JSON.stringify([good]) }, controller.signal), /abort/i)
  await assert.rejects(run(texts, assert.fail, controller.signal), /abort/i)
})

test('full-article requests preserve chat limits and reject model output truncation', async t => {
  const config = { url: 'https://example.org/chat/completions', key: '', model: 'test' }
  const text = 'a'.repeat(30000)
  for (const stream of [false, true]) {
    const result = { choices: [{ finish_reason: 'length', [stream ? 'delta' : 'message']: { content: '["标题"]' } }] }
    const request = t.mock.method(globalThis, 'fetch', async () => stream
      ? new Response('data: ' + JSON.stringify(result) + '\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
      : Response.json(result))
    await assert.rejects(chat(config, text), /上下文过长/)
    await assert.rejects(chat({ ...config, fullArticle: true }, text), /输出上限/)
    assert.equal(request.mock.callCount(), 1)
    request.mock.restore()
  }
})

test('translation cache survives refresh until the underlying article changes', () => {
  const item = { key: 'a', feed: 'f', title, blocks: [prose('Original')], chinese: ['标题', '原文'] }
  const update = text => mergeFeed({ items: [item] }, { id: 'f' }, { items: [{ key: 'a', title, blocks: [prose(text)] }] })
  update('Original')
  assert.equal(item.chinese[1], '原文')
  update('Changed')
  assert.equal(item.chinese, undefined)
})
