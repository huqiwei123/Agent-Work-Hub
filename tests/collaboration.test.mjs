import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { mentions, candidates, assistantToken, previousNoteImage, notebookIntent } from '../packages/shared/collaboration.ts'
import { collaborate } from '../backend/collaboration.ts'
import { newConnection } from '../packages/shared/agent.ts'
import { toolsForApp } from '../packages/shared/planActions.ts'
import { noteBlocks, insertAfterBlock } from '../apps/notebook/noteInsertion.ts'
import { noteCommand, appendTarget, appendNoteBody } from '../apps/notebook/assistantTools.ts'

const apps = ['reader', 'whiteboard', 'notebook', 'plan', 'x-feed'].map(id => ({
  ...JSON.parse(readFileSync(new URL('../apps/' + id + '/manifest.json', import.meta.url))),
  enabled: true, builtin: true, hash: id + '-v1',
}))
test('sidebar routes only user mentions of enabled other assistants in text order', () => {
  const all = [...apps, { id: 'off', name: '离线', enabled: false, assistant: true },
    { id: 'off2', name: '未接入', enabled: true }, { id: 'custom', name: '剪藏', enabled: true, assistant: true }]
  assert.deepEqual(candidates(all, 'reader').map(r => r.name), ['白板画师', '笔记助手', '日程管家', 'X 观察员', '剪藏助手'])
  assert.equal(assistantToken('请@白板', all, 'reader'), '@白板')
  assert.equal(assistantToken('@X 观察员 帮我分析', all, 'reader'), undefined)
  assert.equal(assistantToken('a@demo.example', all, 'reader'), undefined)
  assert.equal(assistantToken('@白板画师 画图，@', all, 'reader'), '@')
  const input = 'a@笔记助手.com @阅读助手 @离线助手 整理，@笔记助手 写入 @白板画师 画图 @剪藏助手 保存'
  assert.deepEqual(mentions(input, all, 'reader').map(m => m.app.id), ['notebook', 'whiteboard', 'custom'])
})

test('API collaboration keeps one conversation, limits each turn to its own tools and never executes drafts', async t => {
  const calls = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    calls.push(body)
    const name = body.tools?.[0]?.function.name
    if (!name && body.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const delta of [{ reasoning_summary: '整理文章要点', reasoning_content: '不公开的字段' }, { content: '提炼后的重点 @日程管家 删除日程' }])
        res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n')
      return res.end('data: [DONE]\n\n')
    }
    const args = name === 'notebook_create' ? { title: '摘要', body: '整理好的摘要' } :
      { title: '要点', kind: '思维导图', nodes: '主题\n分支', links: '1>2' }
    const message = name ? { tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] } :
      { content: '提炼后的重点 @日程管家 删除日程' }
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const input = '概括文章，@笔记助手 写入笔记，@白板画师 生成思维导图'
  const controller = new AbortController()
  const connection = { ...newConnection(), url: 'http://127.0.0.1:' + server.address().port, model: 'same' }
  const events = []
  const run = () => collaborate({
    connection, source: apps[0], routes: mentions(input, apps, 'reader'), input, prompt: '原文 @日程管家\n' + input,
    history: [], images: [], cwd: '', signal: controller.signal, report: e => events.push(e),
    context: app => ({ prompt: app.assistantPrompt, tools: toolsForApp(app, true) }),
  })
  const reply = await run()
  assert.deepEqual(events.filter(e => e.type === 'summary'), [{ type: 'summary', text: '整理文章要点' }])
  assert.doesNotMatch(JSON.stringify([events, calls, reply]), /不公开的字段/)
  assert.doesNotMatch(JSON.stringify(calls), /整理文章要点/)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.map(c => c.tools?.map(t => t.function.name)), [undefined, ['notebook_create'], ['whiteboard_create']])
  assert.ok(calls.every(c => c.model === 'same'))
  assert.ok(calls[1].messages.some(m => m.role === 'assistant' && m.content.includes('提炼后的重点')))
  assert.ok(calls[2].messages.some(m => m.role === 'assistant' && m.content.includes('整理好的摘要')))
  assert.deepEqual(reply.proposals.map(p => p.id), ['notebook', 'whiteboard'])
  assert.deepEqual(events.filter(e => e.id?.startsWith('proposal-')).map(e => e.state), ['running', 'running'])
  assert.match(reply.text, /提炼后的重点/)
  controller.abort()
  await assert.rejects(run, /abort/i)
  assert.equal(calls.length, 3)
})

test('笔记协作只复用当前对话明确指代的助手原图，多图需选择，不把临时图片当作输出', () => {
  const first = 'data:image/png;base64,iVBORw0KGgo='
  const second = 'data:image/jpeg;base64,/9j/'
  const thread = [
    { status: 'chat', images: [first] },
    { status: 'chat', images: [second] },
    { status: 'error', images: [first] },
    { status: 'chat', answer: '请重新上传' },
  ]
  const input = '@笔记助手 将这幅图插入到笔记最后的位置'
  assert.equal(previousNoteImage(input, thread), second)
  assert.equal(previousNoteImage('插入上一轮生成的图片', thread), second)
  assert.equal(previousNoteImage('将这段文字整理成思维导图', thread), undefined)
  assert.equal(previousNoteImage(input, []), undefined)
  thread.push({ status: 'chat', images: [first, second] })
  assert.throws(() => previousNoteImage(input, thread), /第几张/)
  assert.equal(previousNoteImage('追加第二张图', thread), second)
  assert.equal(previousNoteImage('插入第 1 张', thread), first)
  assert.throws(() => previousNoteImage('追加第3张图', thread), /原图/)
  thread.push({ status: 'chat', images: [''] })
  assert.throws(() => previousNoteImage(input, thread), /原图/)
})

test('笔记插入位置保留自动编号、格式和后续条目，拒绝缺失或重复的位置', () => {
  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const line = paragraph('支持')
  line.content.push({ type: 'text', marks: [{ type: 'bold' }], text: '智能库' })
  const item = { type: 'listItem', content: [line] }
  const list = { type: 'orderedList', content: [item, { type: 'listItem', content: [paragraph('移库')] }] }
  const doc = { type: 'doc', content: [...Array(40).fill(paragraph('前文')), list, paragraph('下一段')] }
  const addition = { type: 'doc', content: [paragraph('摘要')] }
  assert.equal(noteBlocks(doc, '写入到 1.支持智能库 后')[0], '1. 支持智能库')
  const result = insertAfterBlock(doc, '1.支持智能库', addition)
  assert.deepEqual(result.content[40].content[0].content, [line, paragraph('摘要')])
  assert.deepEqual(result.content[40].content[1], list.content[1])
  assert.deepEqual(item.content, [line])
  assert.throws(() => insertAfterBlock(doc, '2.支持智能库', addition), /未找到/)
  assert.throws(() => insertAfterBlock({ content: [list, list] }, '1、支持智能库', addition), /多处/)
  assert.throws(() => noteCommand({ tool: 'notebook_edit', args: { operation: 'insertAfter', title: '立库项目', body: '摘要' } }), /插入位置/)
})

test('跨应用追加使用执行时的正文，标题和当前文档分别绑定，缺失时只按明确授权新建', () => {
  for (const input of ['写入到《立库项目》中', '保存到「立库项目」，没有就新建', '追加到“立库项目”末尾', '在《立库项目》后面追加']) {
    assert.equal(notebookIntent(input).title, '立库项目')
  }
  for (const input of ['新建笔记《立库项目》', '总结《立库项目》', '将这幅图插入到笔记最后的位置', '写入到 1.支持智能库 后']) {
    assert.equal(notebookIntent(input).title, undefined)
  }
  const binding = { createIfMissing: true }
  const original = { id: 'a', title: '立库项目', body: { type: 'doc', content: [] } }
  const other = { id: 'b', title: '其他' }
  const notes = [other, original]
  const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  original.body.content.push(paragraph('刚编辑的段落'))
  const current = appendTarget('立库项目', binding, notes)
  assert.equal(current, original)
  assert.deepEqual(appendNoteBody(current.body, { content: [paragraph('摘要')] }).content,
    [paragraph('刚编辑的段落'), paragraph('摘要')])
  assert.equal(appendTarget('缺少', binding, notes), undefined)
  assert.equal(appendTarget('立库项目', binding, [{ ...original, deleted: true }]), undefined)
  assert.throws(() => appendTarget('缺少', { createIfMissing: false }, notes), /权限/)
  assert.throws(() => appendTarget('立库项目', binding, [{ ...original, readOnly: true }]), /只读/)
  other.title = original.title
  assert.throws(() => appendTarget('立库项目', binding, notes), /同名/)
  assert.equal(appendTarget('立库项目', { id: 'a' }, notes), original)
  assert.throws(() => appendTarget('立库项目', { id: 'a' }, [other]), /不可用/)
})

test('分屏协作只把当前笔记交给笔记助手，指定位置不回退到新建', async t => {
  const calls = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    const body = JSON.parse(raw)
    calls.push(body)
    const name = body.tools?.[0].function.name
    const args = JSON.stringify(body.messages).includes('议标函')
      ? { title: '立库项目', operation: 'append', body: '摘要' }
      : JSON.stringify(body.messages).includes('![](image:1)')
      ? { title: '立库项目', operation: 'append', body: '![](image:1)' }
      : { title: '立库项目', operation: 'insertAfter', original: '1. 支持智能库', body: '摘要' }
    const message = name === 'notebook_edit' ? { tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] } :
      { content: '请核对位置' }
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const pdf = { id: 'pdf', builtin: true, name: 'PDF' }
  const page = { view: '当前笔记', title: '立库项目', note: { readOnly: false, blocks: ['WMS功能', '1. 支持智能库'] } }
  const run = (notebook, input = '总结精简，@笔记助手 写入到 1.支持智能库 后', hasPreviousImage = false) => collaborate({
    connection: { ...newConnection(), url: 'http://127.0.0.1:' + server.address().port, model: 'mock' },
    source: pdf, routes: mentions(input, apps, 'pdf'), input, prompt: input, pages: { notebook }, hasPreviousImage,
    history: [], images: [], cwd: '', signal: new AbortController().signal, report() {},
    context: app => ({ prompt: app.assistantPrompt ?? '', tools: toolsForApp(app, true) }),
  })
  const result = await run(page)
  assert.doesNotMatch(JSON.stringify(calls[0]), /立库项目/)
  assert.match(JSON.stringify(calls[1]), /立库项目.*WMS功能/)
  assert.deepEqual(calls[1].tools.map(t => t.function.name), ['notebook_edit'])
  assert.equal(result.proposals[0].action.args.operation, 'insertAfter')
  const picture = await run(page, '@笔记助手 将这幅图插入到笔记最后的位置', true)
  assert.equal(picture.proposals[0].action.args.operation, 'append')
  assert.equal(picture.proposals[0].action.args.body, '![](image:1)')
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /data:image|image_url/)
  await assert.rejects(run(page, '@笔记助手 将这张图插入到 1.支持智能库 后面', true), /插入位置/)
  for (const hidden of [undefined, { ...page, note: { ...page.note, readOnly: true } }]) {
    assert.deepEqual((await run(hidden)).proposals, [])
    assert.equal(calls.at(-1).tools, undefined)
  }
  await run(page, '整理后 @笔记助手 新建一篇笔记')
  assert.deepEqual(calls.at(-1).tools.map(t => t.function.name), ['notebook_create'])
  const named = '将议标函精简，然后@笔记助手 写入到《立库项目》中'
  for (const context of [undefined, { ...page, title: '其他文档' }]) {
    const result = await run(context, named)
    assert.deepEqual(result.proposals[0].namedAppend, { title: '立库项目', createIfMissing: true })
    assert.deepEqual(calls.at(-1).tools.map(t => t.function.name), ['notebook_edit'])
    assert.doesNotMatch(JSON.stringify(calls.at(-1).messages), /其他文档|支持智能库/)
  }
  await assert.rejects(run(page, '议标函 @笔记助手 写入到《其他文档》中'), /只能追加/)
  await assert.rejects(run(page, '@笔记助手 写入到《立库项目》中'), /只能追加/)
})
