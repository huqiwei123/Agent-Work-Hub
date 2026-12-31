import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { devTool, documentApp } from '../packages/shared/office.ts'
import { legacyDoc } from './legacy-word.mjs'
import { legacyText } from '../apps/word/legacy.ts'
import { toDocx } from '../apps/word/export.ts'
import { blank, openFile, xlsx, csv } from '../apps/excel/files.ts'
import { address, changeStructure, letters, parse, relocate, renameReferences, sheet, write } from '../apps/excel/grid.ts'
import { autoSum, pasteRows, sortRows, toggleMerge } from '../apps/excel/edit.ts'
import { calculator } from '../apps/excel/formulas.ts'

test('文件中心按扩展名区分办公应用和普通文件', () => {
  assert.equal(documentApp('A.DoCx'), 'word')
  assert.equal(documentApp('旧版.DoC'), 'word')
  for (const type of ['XLSX','csv','tsv']) assert.equal(documentApp('a.'+type),'excel')
  assert.equal(documentApp('A.pdf'),'pdf')
  assert.equal(documentApp('正文.TXT'),'word')
  assert.equal(documentApp('导图.xmind'),'xmind')
  assert.equal(documentApp('白板.excalidraw'),'whiteboard')
  for (const ext of ['PNG','jpg','jpeg','gif','webp','avif','bmp','svg'])
    assert.equal(documentApp('文件.'+ext),'image-editor')
  for (const ext of ['md','markdown','json','yml','yaml','toml','xml','html','sql','py','ts','log'])
    assert.equal(documentApp('文件.'+ext),'devtools')
  assert.equal(devTool('说明.MD'),'markdown')
  assert.equal(devTool('照片.JPEG'),'image')
  assert.equal(devTool('配置.YML'),'yaml')
  for (const name of ['.env','table.xls','draft.pptx','archive.zip','unknown','file.','json'])
    assert.equal(documentApp(name),undefined)
  assert.equal(documentApp('foo.xlsx.exe'),undefined)
  assert.equal(documentApp('archive.docm'),undefined)
})
test('DOC 读取两种表流的主文档，保留中英文段落，拒绝加密或损坏的内容', () => {
  for (const flags of [0, 0x200]) {
    assert.equal(legacyText(legacyDoc({flags})), 'AWH Legacy 97-2003\n旧版文档中文测试\n第三段 Office 12345。')
  }
  assert.throws(() => legacyText(legacyDoc({flags:0x100})), /密码/)
  assert.throws(() => legacyText(legacyDoc({corrupt:true})), /损坏/)
  assert.throws(() => legacyText(new Uint8Array(5)), /无法读取/)
})
test('Word 导出的 DOCX 保留正文、标题、标记、表格与链接', async () => {
  const bytes = await toDocx({ type:'doc', content:[
    { type:'heading',attrs:{level:1},content:[{type:'text',text:'概述'}] },
    { type:'paragraph',content:[{type:'text',text:'加粗文字',marks:[{type:'bold'},{type:'textStyle',attrs:{color:'#1177ee',fontSize:'14pt'}}]},
      {type:'text',text:'来源',marks:[{type:'link',attrs:{href:'https://example.org/'}}]}] },
    { type:'table',content:[{type:'tableRow',content:[{type:'tableCell',content:[
      {type:'paragraph',content:[{type:'text',text:'表中数据'}]},
    ]}]}] },
  ] })
  const archive = unzipSync(bytes)
  const body = strFromU8(archive['word/document.xml'])
  for (const pattern of [/Heading1/,/概述/,/加粗文字/,/w:b\b/,/1177ee/i,/w:tbl\b/,/表中数据/]) assert.match(body,pattern)
  assert.match(strFromU8(archive['word/_rels/document.xml.rels']),/example.org/)
})
test('Excel 公式支持跨表、范围、格式、循环引用与重命名', () => {
  const b = blank()
  b.sheets.push(sheet('资料'))
  b.sheets[1].cells.A1 = {raw:'8'}
  const s = b.sheets[0]
  s.cells.A1 = {raw:"='资料'!A1*2"}
  s.cells.A2 = {raw:'4'}
  s.cells.A3 = {raw:'=SUM(A1:A2)'}
  s.cells.A4 = {raw:'=IF(A3=20,"达标","待核对")'}
  s.cells.A5 = {raw:'=AVERAGE(A1:A2)/100',number:'0.00%'}
  s.cells.A6 = {raw:'=A6'}
  s.cells.A7 = {raw:'=1/0'}
  s.cells.A8 = {raw:'=A1', number:'@'}
  const calc = calculator(b)
  assert.equal(calc.value('A3'),20)
  assert.equal(calc.display('A4'),'达标')
  assert.equal(calc.display('A5'),'10.00%')
  assert.equal(calc.display('A6'),'#REF!')
  assert.equal(calc.display('A7'),'#DIV/0!')
  assert.equal(calc.display('A8'),'=A1')
  renameReferences(b,'资料','测试 一')
  b.sheets[1].name = '测试 一'
  b.sheets[1].cells.A1.raw = '12'
  assert.equal(calculator(b).value('A3'),28)
})
test('行列变更、区域粘贴和填充遵守固定与相对地址', () => {
  assert.equal(letters(27),'AA')
  assert.equal(address(parse('iv10000')),'IV10000')
  assert.equal(relocate('=SUM(A1:$C$4)+$B2+A$3+"D1"',2,1),'=SUM(B3:$C$4)+$B4+B$3+"D1"')
  const b = blank()
  const s = b.sheets[0]
  pasteRows(s,parse('A1'),[['名字','总计'],['甲','2'],['乙','10']])
  const area = {top:2,bottom:3,left:2,right:2}
  sortRows(s,area,2,calculator(b),-1)
  assert.equal(s.cells.A2.raw,'乙')
  autoSum(s,area)
  assert.equal(calculator(b).value('B4'),12)
  changeStructure(b,'row',3,1)
  assert.equal(s.cells.B5.raw,'=SUM(B2:B4)')
  changeStructure(b,'col',2,1)
  assert.equal(s.cells.C5.raw,'=SUM(C2:C4)')
  assert.throws(()=>toggleMerge(s,{top:1,bottom:2,left:1,right:2}),/丢失/)
  assert.throws(()=>write(s,{row:10001,col:1},'x'), /10,000/)
})
test('Excel 往返保存公式、工作表、合并与样式，CSV 内容不会自动作为公式执行', async () => {
  const b = blank()
  const s = b.sheets[0]
  s.cells.A1 = {raw:'预算',bold:true,fill:'#008866'}
  s.cells.A2 = {raw:'2'}
  s.cells.A3 = {raw:'=A2*5'}
  s.merges = [{top:1,bottom:1,left:1,right:2}]
  b.sheets.push(sheet('明细'))
  const again = await openFile('test.xlsx',await xlsx(b))
  assert.equal(again.sheets[1].name,'明细')
  assert.equal(again.sheets[0].cells.A1.bold,true)
  assert.equal(again.sheets[0].cells.A1.fill,'#008866')
  assert.deepEqual(again.sheets[0].merges,s.merges)
  assert.equal(again.sheets[0].cells.A3.raw,'=A2*5')
  assert.equal(calculator(again).display('A3'),'10')
  const imported = await openFile('data.csv',new TextEncoder().encode('编号,内容\n00123,=1+2'))
  assert.equal(calculator(imported).value('B2'),'=1+2')
  assert.match(csv(imported),/00123,'=1\+2/)
  await assert.rejects(openFile('bad.xlsx',new Uint8Array([42])),/文档/)
})
