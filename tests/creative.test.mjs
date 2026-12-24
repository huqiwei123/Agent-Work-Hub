import test from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../backend/workspace.ts'
import { readingInput } from '../backend/readerContext.ts'
import { widgetSummary } from '../backend/widgetSummary.ts'
import { publicAddress, readSource, sourceUrl, webUrl } from '../backend/publicSource.ts'
import { creativeApps, isCreativeApp, usesImages, mediaPrefix } from '../packages/shared/creative.ts'
import { runs, locateHighlights } from '../packages/sdk/article.ts'
import { renameTag, findIdeas, newIdea, linkKey, checkImport, inlineTags, tagCounts, memoContent } from '../apps/ideas/library.ts'
import { cacheBytes, clearCache, parseFeed, feedUrl, mergeFeed, notesMarkdown, recommendations, relocateAnnotations, trimCache } from '../apps/reader/feeds.ts'
import { alignMove, newBoard, anchor, bounds, normalizePath, duplicate, resolved, readBoard, shape, box, end } from '../apps/whiteboard/scene.ts'
import { outlineMap } from '../apps/whiteboard/maps.ts'
import { boardFromArgs, createBoardTool } from '../apps/whiteboard/draft.ts'
import { readCliProposal } from '../backend/appTools.ts'
import { projectBackup, readProject, newProject, draft, saveTask, shiftDate, moveBatch, removeTask, blocked } from '../apps/projects/project.ts'
import { transform, presets } from '../apps/devtools/transforms.ts'
import { reconcile, isChecked, initialBook, cents, decimal, balance, checkBackup, categorySum, newEntry, saveEntry, volume, nextDate, processSchedule } from '../apps/ledger/book.ts'
import { ledgerSample } from './ledger-sample.mjs'
import { decodeCsv, readTables, parseSheet, preview, sheet } from '../apps/ledger/csv.ts'

const temporary = t => {
  const root = mkdtempSync(join(tmpdir(),'awh-creative-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const builtin = join(root,'builtin')
  mkdirSync(builtin)
  for (const id of creativeApps) {
    const dir = join(builtin,id)
    mkdirSync(dir)
    writeFileSync(join(dir,'manifest.json'),readFileSync(new URL('../apps/' + id + '/manifest.json', import.meta.url)))
    writeFileSync(join(dir,'main.js'),'throw Error("must not run")')
  }
  const w = new Workspace(root, builtin,root)
  return { w, builtin, root }
}
test('reading context only accepts article text and inline pictures for the reader', () => {
  const reading = { title: '文章', body: '全文', selection: '选文', images: ['data:image/jpeg;base64,YQ=='] }
  const turn = { active: 'reader', reading, input: '我的问题', tools: false, files: [] }
  const { text, images } = readingInput(turn)
  assert.match(text, /文章.*全文.*选文[\s\S]*我的问题/)
  assert.deepEqual(images, reading.images)
  for (const change of [{ active: 'bot' }, { files: [{}] }, { tools: true }, { reading: undefined },
    { reading: { ...reading, images: ['https://example.org/private.png'] } }])
    assert.throws(() => readingInput({ ...turn, ...change }), /文章/)
})
test('six official applications are isolated and only whiteboard declares a writable assistant tool', t => {
  const { w } = temporary(t)
  const { apps, issues } = w.scan()
  assert.deepEqual(issues,[])
  assert.deepEqual(apps.map(a => a.id), creativeApps)
  for (const a of apps) {
    assert.ok(isCreativeApp(a))
    assert.equal(!!a.assistant, ['reader', 'whiteboard'].includes(a.id))
    assert.deepEqual(a.assistantTools?.map(t => t.name) ?? [], a.id === 'whiteboard' ? [createBoardTool] : [])
    assert.equal(isCreativeApp({ ...a, builtin:false }),false)
    assert.equal(isCreativeApp({ ...a, enabled:false }),false)
    assert.equal(usesImages(a), ['ideas','whiteboard'].includes(a.id))
    assert.equal(a.permissions.includes('source.read'), ['reader','ideas'].includes(a.id))
    assert.throws(() => w.enable(a.id,a.hash,false), /内置应用/)
    w.storage(a.id,true,{ sample:a.id })
  }
  for (const a of apps) assert.deepEqual(w.storage(a.id,false),{ sample:a.id })
})
test('whiteboard drafts use the current app tool and generate independent editable sticky notes', t => {
  const { w } = temporary(t)
  w.scan()
  const { hash } = w.app('whiteboard').info
  const tools = w.assistantTools('whiteboard', hash)
  const args = { title: '项目复盘', kind: '白板', nodes: '保留每周演示\n简化反馈流程\n跟踪使用情况' }
  const reply = JSON.stringify({ [createBoardTool]: args })
  const call = readCliProposal(reply, tools)
  assert.deepEqual(w.confirmAppTool('whiteboard', hash, call).args, args)
  assert.throws(() => w.confirmAppTool('whiteboard', 'changed', call))
  assert.throws(() => w.confirmAppTool('whiteboard', hash, { ...call, args: { ...args, id: 'existing' } }))
  assert.equal(readCliProposal(reply, w.assistantTools('bot')), undefined)
  const a = boardFromArgs(args), b = boardFromArgs(args)
  assert.notEqual(a.id, b.id)
  assert.ok(a.elements.every((el, i) => el.kind === 'sticky' && el.id !== b.elements[i].id))
  assert.deepEqual(a.elements.map(e => e.text), args.nodes.split('\n'))
  assert.equal(boardFromArgs({ ...args, nodes: '' }).elements.length, 0)
  assert.deepEqual(w.widgetData('whiteboard'), [])
})
test('flowcharts keep labeled branches, joins and return arrows when moved or exported', () => {
  const args = { title: '审核', kind: '流程图', nodes: '提交\n审核通过？\n发布\n修改', links: '1>2\n2>3 是\n2>4 否\n4>2' }
  const board = boardFromArgs(args)
  const restored = readBoard(JSON.stringify({ format: 'awh-board-1', board }))
  const [start, yes, no, back, first, choice, accepted, rejected] = restored.elements
  assert.equal(choice.kind, 'diamond')
  assert.equal(first.kind, 'ellipse')
  assert.equal(yes.text, '是')
  assert.equal(no.text, '否')
  assert.ok(accepted.y === rejected.y && accepted.x + accepted.w < rejected.x)
  assert.ok(back.bend > 0 && back.to === choice.id && back.from === rejected.id)
  assert.ok(start.h > 0 && back.h < 0)
  choice.x += 50
  assert.equal(end(resolved(restored.elements)[3]).x, end(back).x + 50)
  const join = boardFromArgs({ ...args, links: '1>2\n1>3\n2>4\n3>4' })
  assert.ok(join.elements.at(-1).y > join.elements.at(-2).y)
  assert.equal(boardFromArgs({ ...args, links: '' }).elements.length, 7)
  for (const links of ['1>5', '1>1', '1>2\n1>2', '1>2', '1>2 文字文字文字文字文字文字文字文字文字', '1>2\n2>3\n3>4\n无效'])
    assert.throws(() => boardFromArgs({ ...args, links }))
  for (const patch of [{ title: ' ' }, { nodes: 'x\n'.repeat(81) }, { nodes: 'x'.repeat(37) }, { kind: '白板' }])
    assert.throws(() => boardFromArgs({ ...args, ...patch }))
})
test('complex diagram drafts support branches, repeated messages, directions and both mind map sides', () => {
  const args = { title: '下单', kind: '架构图', nodes: '客户端\n网关\n缓存\n订单服务\n数据库',
    links: '1>2\n2>3\n2>4\n4>5\n5>2 更新缓存', direction: 'LR', style: '简洁' }
  const diagram = boardFromArgs(args)
  const nodes = diagram.elements.filter(e => e.kind === 'rect')
  assert.equal(nodes.length, 5)
  assert.ok(nodes[0].x < nodes[1].x && nodes[1].x < nodes[4].x)
  assert.ok(diagram.elements.find(e => e.text === '更新缓存').via.length > 1)
  assert.ok(!diagram.elements.some(e => e.sketch))
  const map = outlineMap('上新', '用户\n  问卷\n  访谈\n发布\n  内测\n  上线')
  const [root, user, form, interview, release] = map.elements.filter(e => e.kind === 'rect')
  assert.ok(user.x > root.x && release.x < root.x && form.x > user.x)
  assert.equal(user.stroke, form.stroke)
  assert.notEqual(user.stroke, release.stroke)
  assert.ok(form.y + form.h <= interview.y)
  assert.throws(() => outlineMap('主题', '    跳级'))
  assert.throws(() => boardFromArgs({ ...args, kind: '思维导图' }))
  const seq = boardFromArgs({ ...args, kind: '时序图', nodes: '用户\n网关', links: '1>2 登录\n2>1 返回\n1>2 刷新' })
  assert.deepEqual(seq.elements.filter(e => e.kind === 'arrow').map(e => e.text), ['登录','返回','刷新'])
  const org = boardFromArgs({ ...args, kind: '组织架构图', nodes: '总经理\n运营\n研发', links: '', direction: 'TB' })
  assert.equal(org.elements.filter(e => e.kind === 'line').length, 2)
  const timeline = boardFromArgs({ ...args, kind: '时间线', nodes: Array.from({ length: 50 }, (_, i) => '阶段' + i).join('\n'), links: '' })
  assert.equal(timeline.elements.length, 99)
  const auto = boardFromArgs({ ...args, kind: '流程图', direction: '', nodes: Array.from({ length: 80 }, (_, i) => '步骤' + i).join('\n'), links: '' })
  assert.ok(bounds(auto.elements).h < 3000 && bounds(auto.elements).w < 4000)
  assert.equal(auto.elements.filter(e => e.from && e.to).length, 79)
  assert.equal(new Set(timeline.elements.filter(e => e.kind === 'rect').map(e => e.y)).size, 1)
})
test('private image stores do not cross app boundaries and reopen reclaims unused images', t => {
  const { w, root, builtin } = temporary(t)
  w.scan()
  const hash = w.app('ideas').info.hash
  assert.equal(widgetSummary(w, 'ideas', hash).total, 0)
  assert.equal(existsSync(join(w.data, 'ideas', 'data.db')), false)
  w.storage('ideas',false)
  w.storage('whiteboard',false)
  const bytes = Buffer.from('RIFF0000WEBPVP8 test')
  const path = w.addImage('ideas',bytes)
  const key = path.slice(mediaPrefix.length)
  assert.ok(path.startsWith(mediaPrefix))
  assert.equal(widgetSummary(w, 'ideas', hash).total, 0)
  assert.deepEqual(Buffer.from(w.getImage('ideas',key)),bytes)
  assert.equal(w.getImage('whiteboard',key),undefined)
  assert.throws(() => w.getImage('ideas','../reader'))
  assert.throws(() => w.addImage('ledger',bytes))
  assert.throws(() => w.addImage('ideas',Buffer.from('not an image')))
  w.storage('ideas',true,{src:path})
  const copy = new Workspace(root,builtin,root)
  copy.scan()
  assert.deepEqual(copy.storage('ideas',false),{src:path})
  assert.ok(copy.getImage('ideas',key))
  copy.storage('ideas',true,{})
  copy.storage('ideas',false)
  assert.equal(copy.getImage('ideas',key),undefined)
})
test('笔记只读取选中的白板，列出白板不创建数据库或清理可撤销的图片', t => {
  const { w, builtin } = temporary(t)
  const dir = join(builtin, 'notebook')
  mkdirSync(dir)
  writeFileSync(join(dir, 'manifest.json'), readFileSync(new URL('../apps/notebook/manifest.json', import.meta.url)))
  writeFileSync(join(dir, 'main.js'), 'throw Error("must not run")')
  w.scan()
  assert.deepEqual(w.notebookBoards(null), [])
  assert.equal(existsSync(join(w.data, 'whiteboard', 'data.db')), false)
  w.storage('whiteboard', false)
  const unused = w.addImage('whiteboard', Buffer.from('RIFF0000WEBPVP8 test'))
  const one = newBoard('同名', '思维导图')
  const two = boardFromArgs({ title: '同名', kind: '流程图', nodes: '提交\n审批\n通过\n修改', links: '1>2\n2>3 是\n2>4 否\n4>2' })
  const save = boards => w.storage('whiteboard', true, { version: 1, boards, current: two.id })
  save([one, two])
  const list = w.notebookBoards(null)
  assert.equal(list.length, 2)
  assert.ok(list.every(row => !('elements' in row)))
  assert.deepEqual(w.notebookBoards([one.id]), [{ id: one.id, name: one.name, count: one.elements.length, elements: one.elements }])
  assert.deepEqual(w.notebookBoards([two.id])[0].elements, two.elements)
  const widget = widgetSummary(w, 'whiteboard', w.app('whiteboard').info.hash)
  assert.deepEqual(widget.box, bounds(two.elements))
  assert.match(widget.shapes[3].path, / H.* V/)
  assert.ok(w.getImage('whiteboard', unused.slice(mediaPrefix.length)))
  save([two])
  assert.deepEqual(w.notebookBoards([one.id]), [])
  assert.throws(() => w.notebookBoards(['../ideas']))
  w.app('whiteboard').info.builtin = false
  assert.throws(() => w.notebookBoards(null))
})
test('local applications cannot acquire the source permission by declaring another ID', t => {
  const { w } = temporary(t)
  w.scan()
  for (const id of ['reader', 'ideas', 'third-party']) {
    const dir = join(w.appsDir,id)
    mkdirSync(dir)
    writeFileSync(join(dir,'manifest.json'),JSON.stringify({
      id, name:id, entry:'main.js', version:'1.0.0', apiVersion:1, permissions:['source.read'],
    }))
    writeFileSync(join(dir,'main.js'),'throw 1')
  }
  assert.equal(w.scan().issues.filter(i => i.includes('网页读取权限')).length,3)
})
test('source and browser addresses are independently constrained', () => {
  assert.equal(webUrl('http://example.org/article').protocol, 'http:')
  assert.equal(sourceUrl('https://example.org/rss?q=a').hostname, 'example.org')
  for (const url of ['file:///private','data:text/html,x','javascript:void(0)','https://user:pass@example.org','x'])
    assert.throws(() => webUrl(url))
  for (const url of ['https://localhost/','https://example.local/','https://a.example:8443/x','http://example.com',
    'https://127.1/','https://[::1]/','https://0x7f000001/']) assert.throws(() => sourceUrl(url))
  for (const address of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','100.64.0.1','::1','::','fe80::1','fc00::1','::ffff:127.0.0.1','198.18.0.8'])
    assert.equal(publicAddress(address),false,address)
  for (const address of ['1.1.1.1','2606:4700:4700::1111']) assert.ok(publicAddress(address))
})
test('reader requests SVG pictures and validates the response type and size', async t => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"/>')
  let mime = 'image/svg+xml; charset=utf-8', body = svg
  t.mock.method(dns, 'lookup', async () => [{ address: '1.1.1.1', family: 4 }])
  const get = t.mock.method(https, 'get', (_, options, done) => {
    const res = Readable.from([body])
    res.headers = { 'content-type': mime }
    res.statusCode = 200
    done(res)
    return res
  })
  syncBuiltinESMExports()
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports() })
  const read = kind => readSource('https://example.org/image.svg', new AbortController().signal, undefined, kind)
  assert.equal(await read('reader'), 'data:image/svg+xml;base64,' + svg.toString('base64'))
  assert.match(get.mock.calls[0].arguments[1].headers.Accept, /image\/svg\+xml/)
  await assert.rejects(read('ideas'), /不支持此图片类型/)
  body = Buffer.alloc(5 * 1024 * 1024 + 1)
  await assert.rejects(read('reader'), /超过 5 MB/)
  mime = 'text/html'
  await assert.rejects(read('reader'), /不支持此图片类型/)
})
test('collection searches title, body, URL and tags and isolates trash and archive', () => {
  const first = { ...newIdea('文字','one','#8172df'), favorite:true, title:'日程', body:'AWH 桌面', tags:['工作'] }
  const second = { ...first, archived:true }
  const third = { ...first, deleted:true }
  for (const [section,item] of [['全部灵感',first],['我的收藏',first],['#工作',first],['one',first],['已归档',second],['最近删除',third]]) {
    assert.deepEqual(findIdeas([first,second,third],section,'工作 awh','文字','最近修改'),[item])
  }
  assert.equal(linkKey('https://EXAMPLE.org/?utm_campaign=1&a=two'), 'https://example.org/?a=two')
  assert.equal(linkKey('data:text/html,x'),'')
  assert.throws(() => checkImport({ format:'awh-ideas-1', folders:[], items:[{...first,url:'javascript:void 0'}] }))
})
test('inline tags preserve text, skip code and URL fragments, and group descendants once', () => {
  const body = '看看 #项目/设计，#项目/配色 #项目/设计 #C++。 https://example.org/#top `#literal` C#'
  assert.deepEqual(inlineTags(body), ['项目/设计', '项目/配色', 'C++'])
  assert.deepEqual(inlineTags('## 标题\n```css\n#header { }\n```\n#旅行'), ['旅行'])
  const item = { ...newIdea('文字','','#8172df'), body, tags:inlineTags(body) }
  const old = { ...item, body:'已有文字', tags:['项目'] }
  const items = [item,old,{...item,deleted:true},{...item,archived:true}]
  assert.equal(tagCounts(items).get('项目'), 2)
  assert.deepEqual(findIdeas(items, '#项目', '#项目/设计 看看', '', '最近收集'), [item])
  assert.deepEqual(findIdeas(items, '#项', '', '', '最近收集'), [])
  renameTag(items,'项目','工作')
  assert.equal(item.body, body.replaceAll('#项目','#工作'))
  assert.equal(old.body, '已有文字')
  assert.equal(tagCounts(items).get('工作/设计'), 1)
  renameTag(items,'工作/设计','')
  assert.ok(!item.body.includes('#工作/设计') && item.body.includes('#工作/配色'))
  assert.deepEqual(item.tags, ['工作/配色','C++'])
})
test('quick capture keeps web links separate from annotations and ignores anchors', () => {
  assert.deepEqual(memoContent('https://example.org/#top #项目/阅读'), {
    url:'https://example.org/#top', body:'#项目/阅读', tags:['项目/阅读'],
  })
  assert.deepEqual(memoContent('参照 https://example.org/#top #配色'), {
    url:'', body:'参照 https://example.org/#top #配色', tags:['配色'],
  })
})
test('idea backups and search keep web descriptions separate from personal notes', () => {
  const item = { ...newIdea('链接','','#8172df'), url:'https://example.org', body:'我的备注', description:'网页摘要', created:10 }
  const imported = checkImport({format:'awh-ideas-1',items:[item],folders:[]})
  assert.deepEqual(findIdeas(imported.items,'全部灵感','摘要 备注','','最近收集'),[item])
  assert.throws(() => checkImport({format:'awh-ideas-1',items:[{...item,description:2}],folders:[]}))
})
test('merging two tags is idempotent and keeps archived and deleted content intact', () => {
  const items = Array.from({length:3}, (_, n) => ({ ...newIdea('文字','','#8172df'), archived:n===1, deleted:n===2, tags:['开发','工作'] }))
  renameTag(items,'工作','开发')
  renameTag(items,'工作','开发')
  assert.ok(items.every(i => i.tags.length === 1 && i.tags[0] === '开发'))
  renameTag(items,'开发','')
  assert.equal(items[1].archived,true)
  assert.equal(items[2].deleted,true)
  assert.ok(items.every(i => !i.tags.length))
})
test('reader recommendations have distinct public HTTPS addresses and fit the subscription form', () => {
  const urls = new Set()
  for (const { name, hint, group, url, tile } of recommendations) {
    assert.ok(name.trim() && name.length <= 80 && hint.trim() && group.trim() && group.length <= 36, name)
    assert.ok(Number.isInteger(tile) && tile >= 0 && tile < 18 * 18 + 8 * 8, name)
    assert.equal(sourceUrl(url).href, url)
    assert.equal(feedUrl(url), url)
    assert.ok(!urls.has(url), url)
    urls.add(url)
  }
})
test('reader accepts HTTPS feed icons, keeps the cache until the URL changes and leaves local files offline', () => {
  const parse = (icon, base = 'https://example.org/feed') =>
    parseFeed(JSON.stringify({ title: '示例', items: [], icon, favicon: '/fallback.png' }), base)
  assert.equal(parse('javascript:void(0)').iconUrl, 'https://example.org/fallback.png')
  assert.equal(parse('https://example.org/icon.png', '').iconUrl, undefined)
  const feed = { iconUrl: 'https://example.org/logo.png', icon: 'cached' }
  mergeFeed({ items: [] }, feed, parse('/logo.png'))
  assert.equal(feed.icon, 'cached')
  mergeFeed({ items: [] }, feed, parse('/new.png'))
  assert.equal(feed.iconUrl, 'https://example.org/new.png')
  assert.equal(feed.icon, undefined)
})
test('reader cache only counts downloaded originals and translations, preserving feed data and marks', t => {
  const { w } = temporary(t)
  w.scan()
  const feed = { id:'f', name:'周刊', icon:'icon' }
  const base = { id:'one', key:'1', feed:'f', title:'文章', url:'https://example.org/a', read:true,
    favorite:true, later:true, note:'想法', highlights:[{ index:0, start:0, text:'摘录' }] }
  const blocks = [{ kind:'p', text:'摘录' + '原文'.repeat(10000) }]
  const chinese = ['中文译文']
  const item = { ...base, full:true, blocks, feedBlocks:[{ kind:'p', text:'旧摘要' }] }
  const local = { id:'local', blocks:[{ kind:'p', text:'本地内容' }], full:'feed' }
  const data = { feeds:[feed], items:[item, { ...local, chinese }] }
  const summary = [{ kind:'p', text:'新摘要中的摘录' }]
  mergeFeed(data,feed,{ items:[{ ...base, blocks:summary }] })
  assert.equal(cacheBytes(data.items), Buffer.byteLength(JSON.stringify(blocks)) + Buffer.byteLength(JSON.stringify(chinese)))
  const path = join(w.data,'reader','data.db')
  w.storage('reader',true,data)
  const before = statSync(path).size
  clearCache(data.items)
  assert.equal(cacheBytes(data.items),0)
  w.storage('reader',true,data)
  assert.ok(statSync(path).size < before)
  const restored = w.storage('reader',false)
  assert.equal(restored.feeds[0].icon,'icon')
  assert.deepEqual(restored.items,[{ ...base, blocks:summary, highlights:[{ index:0, start:5, text:'摘录' }] },local])
})
test('legacy reader downloads without a saved summary keep their title, URL and excerpts', () => {
  const item = { full:true, title:'标题', url:'https://example.org/post', blocks:[{kind:'p',text:'原文'}],
    highlights:[{index:0,start:0,text:'原文'}], chinese:['译文'] }
  clearCache([item])
  assert.deepEqual(item,{title:'标题',url:'https://example.org/post',blocks:[],highlights:[{index:-1,start:0,text:'原文'}]})
})
test('multi-paragraph annotations keep their notes across cache cleanup, relocation and export', () => {
  const blocks = [{ text:'前言' }, { text:'第一段' }, { text:'第二段' }]
  const mark = { id:'a', index:1, start:0, text:'第一段', rest:[{ index:2, start:0, text:'第二段' }], note:'一起读' }
  const translated = { id:'b', index:2, start:1, text:'译文', translated:true, note:'再核对' }
  const story = { title:'文章', full:true, blocks, chinese:['译文'], highlights:[mark, { ...translated }], note:'总评' }
  clearCache([story])
  assert.deepEqual([mark.index, mark.rest[0].index], [-1,-1])
  assert.deepEqual(story.highlights[1], translated)
  assert.match(notesMarkdown([story], new Map()), /> 第一段\n> \n> 第二段\n\n一起读\n\n> 译文\n\n再核对\n\n总评/)
  story.blocks = blocks.slice(1)
  relocateAnnotations(story)
  assert.deepEqual([mark.index, mark.rest[0].index, mark.note], [0,1,'一起读'])
})
test('reader restores excerpt locations when the full article replaces a summary', () => {
  const blocks = [{kind:'h',text:'标题'}, {kind:'p',text:'全文摘录在这里',links:[{ start:3, end:6, href:'https://example.org' }]}]
  const marks = locateHighlights(blocks,[{text:'摘录',index:0,start:0},{text:'消失的段落',index:1,start:0}])
  assert.deepEqual(marks.map(i => i.index),[1,-1])
  assert.equal(marks[1].text,'消失的段落')
  const parts = runs(blocks[1],marks)
  assert.equal(parts.filter(i => i.marked).map(i => i.text).join(''),'摘录')
  assert.equal(parts.filter(i => i.href).map(i => i.text).join(''),'录在这')
})
test('JSON Feed sync de-duplicates, updates articles and preserves reader state and protected items', () => {
  const make = text => parseFeed(JSON.stringify({ title:'技术周刊', items:[
    { id:'a', title:'第一期',content_text:text, url:'/1' },{ id:'a',content_text:'repeated' },
  ] }), 'https://example.org/feed')
  assert.equal(feedUrl('javascript:void(0)'),'')
  const feed = { id:'f',name:'A' }
  const data = { items:[] }
  assert.equal(mergeFeed(data,feed,make('旧文')),1)
  const first = data.items[0]
  first.read = first.favorite = true
  first.note = '批注'
  assert.equal(mergeFeed(data,feed,make('更新')),0)
  assert.equal(first.url,'https://example.org/1')
  assert.ok(first.read && first.favorite && first.note === '批注')
  assert.equal(first.blocks[0].text,'更新')
  const extra = Array.from({length:205},(_,i) => ({...first,time:i+1, favorite:false,note:'',key:String(i)}))
  const kept = trimCache([...extra,{...first,time:0}])
  assert.equal(kept.length,181)
  assert.equal(kept.at(-1).note,'批注')
})
test('board edges follow shapes and duplicates link only to their new endpoints', () => {
  const a = shape('rect',{x:0,y:0})
  const b = shape('ellipse',{x:300,y:0})
  const line = { ...shape('arrow',a), from:a.id, to:b.id }
  const original = resolved([a,b,line])[2]
  assert.deepEqual(anchor(a,{x:900,y:54}),{x:200,y:54})
  assert.equal(original.w,100)
  assert.equal(resolved([a,{...b,x:500},line])[2].w,300)
  const [c,d,e] = duplicate([a,b,line],10,10)
  assert.equal(e.from,c.id)
  assert.equal(e.to,d.id)
  assert.deepEqual(end(resolved([c,d,e])[2]),{x:310,y:64})
  assert.deepEqual(bounds([box({x:-20,y:50},{x:20,y:0}),{x:100,y:2,w:-60,h:5}]),{x:-20,y:0,w:120,h:50})
  const path = shape('pen',{x:0,y:0})
  normalizePath(path,[{x:4,y:1},{x:4,y:9}])
  assert.ok(path.points.every(p => Number.isFinite(p.x)))
  const board = newBoard('流程','流程图')
  const read = () => readBoard(JSON.stringify({format:'awh-board-1', board}))
  assert.equal(read().elements.length,9)
  board.elements[0].fill = 'url(https://example.org/image)'
  assert.throws(read)
})
test('board snapping honours world coordinates and aligns matching edges at any zoom', () => {
  const moving = { x: 15, y: -5, w: 150, h: 100 }
  const target = { x: 67, y: 70, w: 100, h: 100 }
  assert.deepEqual(alignMove(moving, { x: 52, y: 74 }, [target], 2).delta, { x: 52, y: 75 })
  assert.deepEqual(alignMove(moving, { x: 52, y: 68 }, [target], 2).delta, { x: 52, y: 77 })
  assert.equal(alignMove(moving, { x: 53, y: 75 }, [target], 1).guides.length, 2)
  assert.deepEqual(alignMove(moving, { x: 40, y: 2 }, [], 1).delta, { x: 33, y: 5 })
  const board = newBoard('非法图片')
  const invalid = shape('image', { x: 0, y: 0 })
  board.elements.push(invalid)
  assert.throws(() => readBoard(JSON.stringify({format:'awh-board-1', board})))
})
test('kanban enforces WIP and dependencies on moves and batch updates, with no partial changes', () => {
  const p = newProject('开发','P','通用看板')
  p.columns[1].limit = 1
  const a = {...draft(p),title:'设计'}
  const b = {...draft(p),title:'实现',depends:[a.id]}
  saveTask(p,a)
  saveTask(p,b)
  assert.deepEqual(p.tasks.map(i => i.number),[1,2])
  assert.throws(() => moveBatch(p,[a.id,b.id],p.columns[1].id),/上限/)
  assert.equal(p.tasks[0].column,a.column)
  assert.throws(() => saveTask(p,{...a, depends:[b.id]}),/循环/)
  assert.throws(() => saveTask(p,{...p.tasks[1],column:p.columns[3].id}),/前置/)
  assert.equal(blocked(p,b),true)
  saveTask(p,{...a, column:p.columns[3].id})
  assert.equal(blocked(p,b),false)
  removeTask(p,a.id)
  assert.deepEqual(p.tasks[0].depends,[])
  const task = {...b,start:'2024-02-28',due:'2024-03-01'}
  assert.equal(shiftDate(task,'move',1).start,'2024-02-29')
  assert.equal(shiftDate(task,'start',99).start,task.due)
})
test('project backups preserve linked records, issue unique keys and reject broken imports', () => {
  const p = newProject('桌面助手','AWH','产品研发')
  const t = { ...draft(p), title:'设计', column: p.columns.at(-1).id }
  saveTask(p, t)
  const follow = { ...draft(p),title:'开发',column:t.column,depends:[t.id] }
  follow.comments.push({id:'record',content:'带上备份',time:Date.now()})
  saveTask(p,follow)
  const a = readProject(projectBackup(p), [p])
  assert.equal(a.prefix, 'AWH-2')
  assert.notEqual(p.id,a.id)
  assert.deepEqual(a.tasks,p.tasks)
  assert.throws(() => saveTask(p,{...t,column:p.columns[0].id}),/前置/)
  moveBatch(p,[t.id,follow.id],p.columns[0].id)
  p.tasks[0].depends = [follow.id]
  assert.throws(() => readProject(projectBackup(p),[]),/循环/)
  p.tasks[0].depends = ['missing']
  assert.throws(() => readProject(projectBackup(p),[]),/前置/)
  p.tasks[0].due = '2025-02-29'
  assert.throws(() => readProject(projectBackup(p),[]),/备份/)
})
test('text tools round-trip Unicode and structured data, reject bad input and preserve large integers', () => {
  const run = (id, input, mode = 0) => transform(id,input,{mode,indent:2,find:'a',replacement:'$&',amount:2})
  const text = 'AWH 🎈\\u0041 漢字\n\u0000'
  for (const id of ['base64','hex','escape','unicode','url'])
    assert.equal(run(id,run(id,text),1),text)
  for (const id of ['yaml','toml','csv']) {
    const obj = id === 'csv' ? [{a:'b,c',n:'中文'}] : {name:'AWH', list:[1,2]}
    assert.deepEqual(JSON.parse(run(id,run(id,JSON.stringify(obj)),1)),obj)
  }
  assert.throws(() => run('hex','00 xx',1))
  assert.match(run('radix','18446744073709551615'),/FFFFFFFFFFFFFFFF/)
  assert.deepEqual(JSON.parse(run('query','tag=一&tag=二&__proto__=x',1)).tag,['一','二'])
  assert.equal(run('replace','a'), '$&')
  assert.equal(new Set(run('uuid','').split('\n')).size,2)
})
test('developer examples are executable and JSON preserves raw numeric tokens', () => {
  const options = {mode:0,indent:2,find:'AWH',replacement:'A',amount:1}
  const raw = '{"z":-0,"a":[123456789012345678901234567890,1.234567890123456789,1e400]}'
  for (const mode of [0,1,2,3]) {
    const out = transform('json', raw, {...options,mode})
    for (const token of ['-0','123456789012345678901234567890','1.234567890123456789','1e400']) assert.ok(out.includes(token))
  }
  for (const [id, info] of Object.entries(presets)) {
    if (id === 'xml') continue // DOM parser is covered by the Electron suite.
    assert.ok(transform(id,info.sample,options),id)
  }
  assert.throws(() => transform('cron','1 2 3',options))
  assert.equal(transform('cron','*/15 * * * *',options).split('\n').length,12)
  for (const [mode] of presets.sql.modes.entries()) assert.match(transform('sql',presets.sql.sample,{...options,mode}),/SELECT/)
  assert.throws(() => transform('count','x'.repeat(1500001),options),/150 万/)
})
test('balances conserve transfers, validate split sums and reverse correctly on edit', () => {
  const b = initialBook()
  const cash = b.accounts[0]
  cash.initial = 10000
  const bank = { ...cash,initial:0,id:'bank',name:'银行卡' }
  b.accounts.push(bank)
  assert.equal(cents('1,234.05'),123405)
  assert.equal(cents('0.29'),29)
  assert.equal(decimal(-5),'-0.05')
  for (const bad of ['1e5','2.001','1,2','-1','Infinity','0.1.2']) assert.throws(() => cents(bad))
  const t = {...newEntry(b,cash.id,'2024-02-29','转账'), to:bank.id, cents:1234}
  saveEntry(b,t)
  assert.equal(balance(b,cash),8766)
  assert.equal(balance(b,bank),1234)
  assert.equal(volume(b.entries,'支出'),0)
  assert.throws(() => saveEntry(b,{...t,to:cash.id}))
  const x = {...newEntry(b,cash.id,'2025-01-01'),cents:405,splits:[
    {category:b.categories[0].id,cents:205},{category:b.categories[1].id,cents:200}]}
  assert.throws(() => saveEntry(b,{...x,cents:404}))
  saveEntry(b,x)
  assert.equal(categorySum(b.entries,b.categories[0].id),205)
  saveEntry(b,{...x,account:bank.id})
  assert.equal(balance(b,cash) + balance(b,bank),9595)
  assert.equal(balance(b,bank),829)
  const valid = { format:'awh-ledger-1', book:b }
  assert.deepEqual(checkBackup(valid),b)
  assert.throws(() => checkBackup({ ...valid, book:{...b,accounts:[cash]} }))
})
test('reconciling one side of a transfer neither adjusts balances nor clears the other account', () => {
  const b = initialBook()
  const cash = b.accounts[0]
  const bank = {...cash, id:'bank', name:'银行', initial:567}
  b.accounts.push(bank)
  const t = {...newEntry(b,cash.id,'2024-02-29','转账'), to:bank.id, cents:1234}
  saveEntry(b,t)
  const selected = new Set([t.id])
  assert.throws(() => reconcile(b,cash,t.date,-1233,selected), /余额/)
  assert.equal(isChecked(t,cash.id),false)
  reconcile(b,cash,t.date,-1234,selected)
  assert.equal(isChecked(t,cash.id),true)
  assert.equal(isChecked(t,bank.id),false)
  assert.equal(isChecked(t),false)
  const parsed = parseSheet(sheet(b,b.entries))
  const [item] = preview(b,parsed.rows,parsed.mapping,cash.id)
  assert.equal(item.row.toChecked,false)
  assert.equal(item.row.checked,true)
  reconcile(b,bank,t.date,1801,selected)
  assert.equal(isChecked(t),true)
  assert.equal(balance(b,bank),1801)
  saveEntry(b,{...t,cents:1235})
  assert.equal(isChecked(b.entries[0],cash.id),false)
  assert.equal(isChecked(b.entries[0],bank.id),false)
})
test('monthly end dates recover the original day, scheduled bills require explicit posting', () => {
  assert.equal(nextDate('每年','2024-02-29'),'2025-02-28')
  const b = initialBook()
  const row = newEntry(b,undefined,'2024-01-31')
  row.cents = row.splits[0].cents = 29
  saveEntry(b,row,'每月')
  assert.equal(b.entries.length,1)
  const rule = b.schedules[0]
  assert.equal(rule.next,'2024-02-29')
  processSchedule(b,rule,false)
  assert.equal(rule.next,'2024-03-31')
  processSchedule(b,rule,true)
  assert.equal(rule.next,'2024-04-30')
  assert.equal(volume(b.entries,'支出'),58)
})
test('Chinese spreadsheets map multiple sheets, ignore cancelled transactions, and preserve cents', async () => {
  const [summary,transactions] = await readTables(new File([ledgerSample('2026-05-18')], '交易明细.xlsx'))
  assert.equal(summary.name,'汇总')
  assert.equal(transactions.name,'交易明细')
  const book = initialBook()
  const rows = preview(book,transactions.rows,transactions.mapping,book.accounts[0].id)
  assert.equal(rows[0].row.cents,998)
  assert.match(rows[1].error,/交易关闭/)
  assert.equal(rows[2].row.cents,1530)
  assert.equal(decodeCsv(Uint8Array.of(0xd6,0xa7,0xb3,0xf6)),'支出')
  assert.equal(decodeCsv(Uint8Array.of(255,254,97,0)), 'a')
  assert.equal(decodeCsv(Uint8Array.of(254,255,0,98)), 'b')
  assert.equal(decodeCsv(new TextEncoder().encode('交易时间')), '交易时间')
})
test('CSV mapping previews duplicates and malformed rows and round-trips split transactions', () => {
  const book = initialBook()
  const input = parseSheet('账单导出\n交易时间,收/支,金额(元),交易对方\n2025/1/1,支出,0.29,AWH\n2025/1/1,支出,0.29,AWH\n2025/2/30,支出,0.29,X')
  const rows = preview(book,input.rows,input.mapping,book.accounts[0].id)
  assert.equal(rows[0].row.cents,29)
  assert.equal(rows[1].duplicate,true)
  assert.ok(rows[2].error)
  const entry = {...rows[0].row,splits:[{category:book.categories[0].id,cents:10},{category:book.categories[1].id,cents:19}]}
  const csv = parseSheet(sheet(book,[entry]))
  const original = preview(book,csv.rows,csv.mapping,book.accounts[0].id)[0].row
  assert.deepEqual(original.splits,entry.splits)
})
