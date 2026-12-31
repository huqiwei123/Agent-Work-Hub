import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { codexOutput, generateNotebookImage, imageRequest } from '../backend/coverImage.ts'

const base64 = readFileSync('apps/notebook/cover-samples/sampleblueprint.webp').toString('base64')
const original = 'data:image/webp;base64,' + base64
const excerpt = JSON.stringify({ text: '笔记摘录' })

test('封面使用用户指定的模型，OpenAI 对话模型要求生图工具，图像模型走图片接口', () => {
  const config = { model: 'gpt-5', url: 'https://api.openai.com/v1', full: false }
  const request = imageRequest(config, excerpt, '画一张图')
  assert.equal(request.url.href, 'https://api.openai.com/v1/responses')
  assert.equal(request.body.input, excerpt)
  assert.equal(request.body.model, 'gpt-5')
  assert.equal(request.body.tool_choice, 'required')
  assert.equal(request.body.tools[0].type, 'image_generation')
  assert.equal(request.body.store, false)
  const direct = imageRequest({ ...config, model: 'gpt-image-2' }, excerpt, '画一张图')
  assert.equal(direct.url.href, 'https://api.openai.com/v1/images/generations')
  assert.equal(direct.body.model, 'gpt-image-2')
  assert.equal(direct.body.n, 1)
  assert.ok(direct.body.prompt.includes(excerpt))
  const square = imageRequest(config, excerpt, '画一张贴图', true)
  assert.equal(square.body.tools[0].size, '1024x1024')
  const sheet = imageRequest({ ...config, model: 'gpt-image-2' }, excerpt, '绘制九帧分镜', true)
  assert.equal(sheet.body.size, '1024x1024')
  assert.match(sheet.body.prompt, /绘制九帧分镜/)
})

test('只使用生图结果的原始图片，不执行代码或接受任意路径', async () => {
  assert.equal(await codexOutput({ thread: 'one', image: { result: base64 } }), original)
  await assert.rejects(codexOutput({ thread: 'one', image: { savedPath: '/tmp/other.jpg' } }), /无效/)
  await assert.rejects(codexOutput({ thread: 'one', image: { result: Buffer.from('<svg/>').toString('base64') } }), /无效/)
  await assert.rejects(generateNotebookImage({ kind: 'claude' }, excerpt, '', '', new AbortController().signal), /模型没有生图能力/)
})

test('不同生图协议返回原图，纯文本、伪图片、权限和额度错误不会被当作封面', async t => {
  let status = 200, output, calls = 0
  const server = createServer((req, res) => {
    calls++
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(output))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const base = 'http://127.0.0.1:' + server.address().port
  const generate = (path = '/chat/completions') => generateNotebookImage({
    kind: 'api', url: base + path, model: 'test', full: true,
  }, excerpt, '画一张图', '', AbortSignal.timeout(5000))
  output = { output: [{ type: 'image_generation_call', status: 'completed', result: base64 }] }
  assert.equal(await generate('/responses'), original)
  output = { data: [{ b64_json: base64 }] }
  assert.equal(await generate('/images/generations'), original)
  output = { choices: [{ message: { images: [{ image_url: { url: original } }] } }] }
  assert.equal(await generate(), original)
  output = { choices: [{ message: { content: '{"layers":[{"path":"M0 1"}]}' } }] }
  await assert.rejects(generate(), /模型没有生图能力/)
  output = { data: [{ url: base + '/unauthorized' }] }
  await assert.rejects(generate(), /图片链接/)
  output = { error: { message: 'image modality is not supported' } }
  status = 400
  await assert.rejects(generate(), /模型没有生图能力/)
  status = 401
  await assert.rejects(generate(), /未获授权/)
  status = 429
  await assert.rejects(generate(), /额度/)
  assert.equal(calls, 8)
})
