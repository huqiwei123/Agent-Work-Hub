import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../backend/workspace.ts'
import { widgetSummary } from '../backend/widgetSummary.ts'
import { publicAddress, sourceUrl, webUrl } from '../backend/publicSource.ts'
import { creativeApps, isCreativeApp, usesImages, mediaPrefix } from '../packages/shared/creative.ts'
import { runs, locateHighlights } from '../packages/sdk/article.ts'
import { renameTag, findIdeas, newIdea, linkKey, checkImport } from '../apps/ideas/library.ts'
import { parseFeed, feedUrl, mergeFeed, trimCache } from '../apps/reader/feeds.ts'
import { alignMove, newBoard, anchor, bounds, normalizePath, duplicate, resolved, readBoard, shape, box, end } from '../apps/whiteboard/scene.ts'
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
test('six official applications are enabled, isolated and ordered without assistant tools', t => {
  const { w } = temporary(t)
  const { apps, issues } = w.scan()
  assert.deepEqual(issues,[])
  assert.deepEqual(apps.map(a => a.id), creativeApps)
  for (const a of apps) {
    assert.ok(isCreativeApp(a) && !a.assistant && !a.assistantTools)
    assert.equal(isCreativeApp({ ...a, builtin:false }),false)
    assert.equal(isCreativeApp({ ...a, enabled:false }),false)
    assert.equal(usesImages(a), ['ideas','whiteboard'].includes(a.id))
    assert.equal(a.permissions.includes('source.read'), ['reader','ideas'].includes(a.id))
    assert.throws(() => w.enable(a.id,a.hash,false), /内置应用/)
    w.storage(a.id,true,{ sample:a.id })
  }
  for (const a of apps) assert.deepEqual(w.storage(a.id,false),{ sample:a.id })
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
  const one = newBoard('同名', '思维导图'), two = newBoard('同名', '流程图')
  const save = boards => w.storage('whiteboard', true, { version: 1, boards, current: two.id })
  save([one, two])
  const list = w.notebookBoards(null)
  assert.equal(list.length, 2)
  assert.ok(list.every(row => !('elements' in row)))
  assert.deepEqual(w.notebookBoards([one.id]), [{ id: one.id, name: one.name, count: one.elements.length, elements: one.elements }])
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
