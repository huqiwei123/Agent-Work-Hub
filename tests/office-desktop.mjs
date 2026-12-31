import { _electron as electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join,resolve } from 'node:path'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { extractText } from 'unpdf'
import { toDocx } from '../apps/word/export.ts'
import { blank, xlsx, openFile } from '../apps/excel/files.ts'
import { excelEditing,wordEditing } from './office-interactions.mjs'

mkdirSync('test-results',{recursive:true})
const root = mkdtempSync(resolve('test-results/office-'))
const device = join(root,'device')
mkdirSync(device)
const word = join(root,'周报.docx')
const excel = join(root,'预算.xlsx')
const original = await toDocx({type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:'项目进展'}]},
  {type:'paragraph',content:[{type:'text',text:'本周进展',marks:[{type:'bold'}]}]},
]})
writeFileSync(word,original)
const book = blank()
book.sheets[0].cells = {
  A1:{raw:'单价',bold:true}, B1:{raw:'数量',bold:true}, C1:{raw:'总计',bold:true},
  A2:{raw:'25',color:'#000000'},B2:{raw:'4',fill:'#ffefd0'},C2:{raw:'=A2*B2',number:'#,##0.00'},
}
writeFileSync(excel,await xlsx(book))
const errors = []
let app, host, view
try {
  app = await electron.launch({
    executablePath:process.env.AWH_EXE || createRequire(import.meta.url)('electron'),
    args:process.env.AWH_EXE ? ['--user-data-dir='+device] : ['.'],
    env:{...process.env,AWH_TEST_ROOT:device,AWH_TEST_VISIBLE:'0'},
    timeout:20000,
  })
  host = await app.firstWindow()
  host.setDefaultTimeout(10000)
  await host.locator('.hero').waitFor()
  await app.evaluate(({dialog,BrowserWindow,app},{word,excel,root}) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setSize(1460,940)
    win.webContents.setBackgroundThrottling(false)
    app.on('web-contents-created',(_,web) => web.setBackgroundThrottling(false))
    dialog.showOpenDialog = async () => ({canceled:false,filePaths:[word,excel]})
    dialog.showSaveDialog = async (_,options) => ({canceled:false,filePath:root+'/edited.'+options.defaultPath.split('.').pop()})
  },{word,excel,root})
  const library = () => host.locator('.sidebar .nav').getByText('文件中心',{exact:true}).click()
  const tool = title => view.getByTitle(title,{exact:true})
  const click = name => view.getByRole('button',{name,exact:true}).first().click()
  const theme = (dark,reduce) => host.evaluate(({dark,reduce}) =>
    window.desktop.call('theme',dark ? 'dark' : 'light',dark,reduce),{dark,reduce})
  async function checkLight() {
    const colors = await view.evaluate(() => {
      const root = document.documentElement
      const bg = selector => getComputedStyle(document.querySelector(selector)).backgroundColor
      return [root.dataset.awhTheme,getComputedStyle(root).colorScheme,bg('.office-head'),bg('.manuscript, .cell-grid')]
    })
    assert.deepEqual(colors,['light','light','rgb(255, 255, 255)','rgb(255, 255, 255)'])
  }
  async function open(name) {
    await theme(true,false)
    const pending = app.context().waitForEvent('page',{timeout:12000})
    await host.getByTitle(name,{exact:true}).click()
    view = await pending
    view.setDefaultTimeout(10000)
    view.on('pageerror',err => { errors.push(err.message); console.error(err) })
    view.on('console',msg => { if (msg.type() === 'error') console.error(msg.text()) })
    await view.locator('.office-head').waitFor()
    await checkLight()
    await theme(false,true)
    await view.locator('html[data-awh-reduce]').waitFor()
    await theme(true,false)
    await view.locator('html:not([data-awh-reduce])').waitFor()
    await checkLight()
  }
  async function save(option,ext) {
    await click('另存为')
    await click(option)
    await view.getByText('已导出 '+ext.toUpperCase(),{exact:true}).waitFor()
    return readFileSync(join(root,'edited.'+ext))
  }
  async function pdf(option,expected) {
    const text = (await extractText(new Uint8Array(await save(option,'pdf')))).text.join('').replace(/\s+/g,'')
    assert.ok(text.includes(expected),text.slice(0,100))
    assert.doesNotMatch(text,/正在处理文件|已保存到工作空间|另存为/)
  }
  async function capture(name) {
    if (!process.env.AWH_OFFICE_CAPTURE) return
    await view.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished))
    })
    const web = await app.browserWindow(host)
    const bytes = await web.evaluate(async win => {
      const active = win.contentView.children.find(v => v.getVisible() && v.webContents)
      if (!active) return
      const image = await active.webContents.capturePage(undefined,{stayHidden:true})
      if (!image.isEmpty()) return image.resize({width:1000}).toPNG().toString('base64')
    })
    await web.dispose()
    if (bytes) writeFileSync('test-results/office-'+name+'.png',Buffer.from(bytes,'base64'))
  }
  await library()
  await host.getByRole('button',{name:'上传文件',exact:true}).click()
  await open('周报.docx')
  const body = view.getByLabel('文档正文')
  await body.locator('h1').getByText('项目进展').waitFor()
  await body.locator('strong').getByText('本周进展').waitFor()
  await body.click()
  await view.keyboard.press('Control+End')
  await view.keyboard.press('Enter')
  await view.keyboard.insertText('需要')
  await view.keyboard.press('ControlOrMeta+b')
  await view.keyboard.insertText('替换的内容')
  await tool('查找和替换').click()
  await view.getByPlaceholder('查找文字').fill('需要替换')
  await view.getByPlaceholder('替换为').fill('已修改')
  await click('全部替换')
  await tool('关闭查找').click()
  await tool('插入表格').click()
  await click('确定')
  await body.locator('table').waitFor()
  assert.match(await body.innerText(),/已修改的内容/)
  await capture('word')
  await pdf('PDF 文档','已修改的内容')
  const doc = await save('Word 文档 (.docx)','docx')
  const xml = strFromU8(unzipSync(doc)['word/document.xml'])
  assert.match(xml.replace(/<[^>]+>/g,''),/已修改的内容/)
  assert.match(xml,/w:tbl/)
  assert.deepEqual(new Uint8Array(readFileSync(word)),original)
  await tool('返回首页').click()
  await view.locator('.office-entry').getByText('周报',{exact:true}).click()
  await body.locator('table').waitFor()
  await tool('返回首页').click()
  await click('新建文档')
  await body.waitFor()
  assert.equal((await body.innerText()).trim(),'')
  await wordEditing({view,save,capture})
  console.log('Word import, editing, replacement, table, saving and new document passed')
  await library()
  await open('预算.xlsx')
  const cell = label => view.locator('[data-cell="'+label+'"]')
  await cell('C2').getByText('100.00',{exact:true}).waitFor()
  assert.equal(await cell('A2').evaluate(el => getComputedStyle(el).color),'rgb(0, 0, 0)')
  assert.equal(await cell('B2').evaluate(el => getComputedStyle(el).backgroundColor),'rgb(255, 239, 208)')
  await cell('B2').dblclick()
  const input = view.getByLabel('单元格输入')
  await input.fill('8')
  await input.press('Enter')
  await cell('C2').getByText('200.00',{exact:true}).waitFor()
  await tool('撤销').click()
  await cell('C2').getByText('100.00',{exact:true}).waitFor()
  await tool('重做').click()
  await cell('C2').getByText('200.00',{exact:true}).waitFor()
  await cell('A3').click()
  await view.getByLabel('编辑栏').fill('=SUM(A2:B2)')
  await view.getByLabel('编辑栏').press('Enter')
  await cell('A3').getByText('33',{exact:true}).waitFor()
  await tool('添加工作表').click()
  await tool('重命名工作表').click()
  await view.getByLabel('工作表名称').fill('明细')
  await click('确定')
  await cell('A1').click()
  await view.keyboard.type('42')
  await view.keyboard.press('Enter')
  await cell('A1').getByText('42',{exact:true}).waitFor()
  await cell('B2').click()
  await view.keyboard.insertText('本月收入')
  await input.press('Enter')
  await cell('B2').getByText('本月收入',{exact:true}).waitFor()
  await click('Sheet1')
  await cell('C2').getByText('200.00',{exact:true}).waitFor()
  await tool('筛选当前列').click()
  await view.getByPlaceholder('筛选包含的内容').fill('25')
  assert.equal(await cell('A3').count(),0)
  await tool('关闭筛选').click()
  await capture('excel')
  await pdf('当前表格 PDF','200.00')
  const out = await openFile('edited.xlsx',new Uint8Array(await save('Excel 工作簿 (.xlsx)','xlsx')))
  assert.equal(out.sheets[0].cells.C2.raw,'=A2*B2')
  assert.equal(out.sheets[0].cells.C2.cached,200)
  assert.equal(out.sheets[1].name,'明细')
  assert.equal(out.sheets[1].cells.A1.raw,'42')
  assert.equal(out.sheets[1].cells.B2.raw,'本月收入')
  await tool('返回首页').click()
  await view.locator('.office-entry').getByText('预算',{exact:true}).click()
  await cell('C2').getByText('200.00',{exact:true}).waitFor()
  await tool('返回首页').click()
  await click('新建工作簿')
  await cell('A1').waitFor()
  assert.equal(await cell('A1').innerText(),'')
  await library()
  await host.getByTitle('预算.xlsx',{exact:true}).click()
  await cell('C2').getByText('200.00',{exact:true}).waitFor()
  await excelEditing({view,save,capture})
  assert.deepEqual(errors,[])
  console.log('Excel routing, formula recalculation, undo, sheets, filter, persistence and XLSX export passed')
} catch (e) {
  console.error(await host?.locator('body').innerText().then(t=>t.slice(-300)))
  console.error(await view?.locator('body').innerText().then(t=>t.slice(0,550)))
  throw e
} finally { await app?.close() }
