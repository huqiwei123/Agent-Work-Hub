import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8,strToU8,unzipSync,zipSync } from 'fflate'
import { defaultPage,normalizeDocument,pageLayout,pageSize,plainText,statistics } from '../apps/word/layout.ts'
import { toDocx } from '../apps/word/export.ts'
import { blank,openFile,xlsx } from '../apps/excel/files.ts'
import { changeStructure,parse,sheet,write } from '../apps/excel/grid.ts'
import { clipboardBlock,pasteBlock,externalRows } from '../apps/excel/clipboard.ts'
import { calculator } from '../apps/excel/formulas.ts'
import { completeFunction,formulaContext,functions } from '../apps/excel/functions.ts'
import { currentRegion,sortData,sortScope } from '../apps/excel/sort.ts'
import { moveSheet,referenceTarget } from '../apps/excel/sheets.ts'
import { paintFormats,sampleFormats } from '../apps/excel/brush.ts'
import { areaLabel,parseArea,planPrint,printOptions,printSelection } from '../apps/excel/print.ts'
import { accepts,itemList,ruleError,verifyEntries } from '../apps/excel/validation.ts'
import { clearConditions,conditionalStyles } from '../apps/excel/conditional.ts'
import { borderAttrs,changeDecimals,entryText } from '../apps/excel/format.ts'
import { autoSum,cycleReference,expandedArea,extension,fillSeries } from '../apps/excel/edit.ts'
import { automaticHeights,columnOffsets,defaults,fitColumns,header,indexAt,rowOffsets,setHidden,setSize,visibleIndices } from '../apps/excel/dimensions.ts'

test('只有换行、显式分行和大字号所在行自适应，手动行高优先，双击可还原', () => {
  const s = sheet('表格')
  s.cells = {
    A1:{raw:'1234567890'.repeat(3),wrap:true},
    A2:{raw:'甲\n乙\n丙'}, C3:{raw:'字号',size:24},
    B5:{raw:'abcde'}, A10:{raw:'1234567890'.repeat(2),wrap:true},
  }
  s.merges = [{top:10,bottom:10,left:1,right:2}]
  const display = id => s.cells[id].raw
  const measure = text => text.length*9
  const auto = () => automaticHeights(s,columnOffsets(s),display,measure)
  assert.deepEqual(auto(), {1:65,2:65,3:49})
  setSize(s,'row',1,2,44)
  assert.deepEqual(auto(), {3:49})
  setSize(s,'row',1,1)
  assert.equal(auto()[1],65)
  fitColumns(s,1,2,display,measure)
  assert.deepEqual(s.widths,{1:286,2:61})
  assert.equal(auto()[1],undefined)
  assert.equal(s.heights[2],44)
})

test('条件格式按新值计算，局部清除保留周围，插入行与 XLSX 往返保留规则',async()=>{
  const b=blank(),s=b.sheets[0]
  s.conditional=['greaterThan','between','duplicateValues','colorScale','dataBar','greaterThanOrEqual','lessThanOrEqual'].map((kind,i)=>({
    area:{top:1,bottom:3,left:i+1,right:i+1},kind,first:2,last:3,fill:'#ffe0a0',color:'#112233',
  }))
  for(let col=1;col<=5;col++) for(let row=1;row<=3;row++) write(s,{col,row},String(row))
  write(s,parse('C1'),'2')
  const style=conditionalStyles(s,calculator(b).value)
  assert.equal(style(parse('A2'),2),undefined)
  assert.equal(style(parse('A3'),3).backgroundColor,'#ffe0a0')
  assert.equal(style(parse('C2'),2).color,'#112233')
  assert.equal(style(parse('C3'),3),undefined)
  assert.equal(style(parse('D3'),3).backgroundColor,'#112233')
  assert.match(style(parse('E2'),2).backgroundImage,/linear-gradient/)
  changeStructure(b,'row',2,1)
  assert.equal(s.conditional[0].area.bottom,4)
  const again=(await openFile('条件格式.xlsx',await xlsx(b))).sheets[0]
  assert.deepEqual(again.conditional.map(v=>v.kind),s.conditional.map(v=>v.kind))
  assert.deepEqual(again.conditional.map(v=>v.area),s.conditional.map(v=>v.area))
  const around=clearConditions([{...s.conditional[0],area:{top:1,bottom:3,left:1,right:3}}],{top:2,bottom:2,left:2,right:2})
  assert.equal(around.length,4)
  assert.equal(around.reduce((n,{area:a})=>n+(a.bottom-a.top+1)*(a.right-a.left+1),0),8)
})

test('下拉列表、整数范围和空白单元格的数据验证随 XLSX 保存，校验在新数据落盘前进行',async()=>{
  const b=blank(),s=b.sheets[0]
  const items=itemList('已完成，进行中\n待确认,已完成')
  assert.deepEqual(items,['已完成','进行中','待确认'])
  const list={type:'list',items,allowBlank:true}
  const whole={type:'whole',min:1,max:10,allowBlank:false}
  s.cells.C3={raw:'',validation:list}
  s.cells.A1={raw:'已完成',validation:list}
  s.cells.B2={raw:'=4+1',validation:whole}
  assert.equal(ruleError(list),'')
  assert.ok(ruleError({...whole,min:11}))
  assert.ok(!accepts(whole,5.6))
  assert.ok(accepts({type:'textLength',min:2,max:3,allowBlank:false},'你好'))
  verifyEntries(b,[parse('A1'),parse('C3'),parse('B2')])
  const result=await openFile('检查.xlsx',await xlsx(b))
  assert.deepEqual(result.sheets[0].cells.C3.validation,list)
  assert.deepEqual(result.sheets[0].cells.A1.validation,list)
  assert.deepEqual(result.sheets[0].cells.B2.validation,whole)
  write(s,parse('B2'),'=10+1')
  assert.throws(()=>verifyEntries(b,[parse('B2')]),/B2/)
  write(s,parse('A1'),'无效')
  assert.throws(()=>verifyEntries(b,[parse('A1')]),/A1/)
})

test('手动隐藏的行列保留尺寸，复制跳过隐藏列，增删移动隐藏范围，XLSX 能恢复',async()=>{
  const b = blank(), s = b.sheets[0]
  write(s,parse('A1'),'1')
  write(s,parse('B1'),'保留')
  write(s,parse('C1'),'2')
  setSize(s,'row',2,2,56)
  setSize(s,'col',2,2,196)
  setHidden(s,'row',2,4,true)
  setHidden(s,'col',2,2,true)
  assert.equal(columnOffsets(s)[3],columnOffsets(s)[2])
  const area={top:1,bottom:1,left:1,right:3}
  assert.equal(clipboardBlock(s,area,calculator(b),false).text,'1\t2')
  assert.throws(()=>clipboardBlock(s,area,calculator(b),true),/隐藏/)
  assert.throws(()=>setHidden(s,'row',1,s.rows,true),/可见/)
  const reopened = await openFile('rows.xlsx',await xlsx(b))
  const t = reopened.sheets[0]
  assert.deepEqual(t.hiddenRows,[2,3,4])
  assert.deepEqual(t.hiddenCols,[2])
  assert.equal(t.cells.B1.raw,'保留')
  changeStructure(reopened,'row',1,2)
  changeStructure(reopened,'col',1,1)
  assert.deepEqual(t.hiddenRows,[4,5,6])
  assert.deepEqual(t.hiddenCols,[3])
  setHidden(t,'row',3,3,false)
  setHidden(t,'col',2,4,false)
  assert.ok(!t.hiddenCols && !t.hiddenRows)
  assert.equal(t.heights[4],56)
  assert.equal(t.widths[3],196)
})

test('打印区域随插入行列移动，预览按可见尺寸分页并重复标题，保存页面选项到 XLSX',async()=>{
  const b=blank(),s=b.sheets[0]
  const area=parseArea('$B$2:F72')
  assert.equal(areaLabel(area),'B2:F72')
  assert.equal(parseArea('A0:F99'),undefined)
  assert.equal(parseArea('A1:A10001'),undefined)
  write(s,parse('B2'),'标题')
  write(s,parse('F72'),'末列')
  write(s,parse('G2'),'区域外')
  s.cells.H99={raw:'',validation:{type:'list',items:['通过'],allowBlank:true}}
  assert.deepEqual(printSelection(s,parseArea('A1:Z100'),'all'),parseArea('A1:G72'))
  setSize(s,'col',2,6,222)
  setSize(s,'row',3,72,42)
  setHidden(s,'col',4,4,true)
  setHidden(s,'row',12,14,true)
  s.print=printOptions({area,landscape:true,repeat:1,grid:true,center:true,numbers:true,left:12.7})
  s.merges=[parseArea('C16:D19')]
  const offsets=columnOffsets(s),rows=Array.from({length:s.rows},(_,i)=>i+1).filter(r=>!s.hiddenRows.includes(r))
  const heights=rowOffsets(s,rows,{})
  const layout=planPrint(s,offsets,heights,s.print)
  assert.ok(layout.pages.length>2)
  assert.deepEqual(layout.cols,[2,3,5,6])
  assert.ok(layout.pages.every(page=>page[0]===2))
  assert.equal(layout.pages.flat().filter(r=>r===72).length,1)
  assert.ok(!layout.pages.flat().includes(13))
  assert.ok(layout.pages.some(page=>page.includes(16) && page.includes(19)))
  const fit=planPrint(s,offsets,heights,{...s.print,fit:'page'})
  assert.equal(fit.pages.length,1)
  assert.ok(fit.width*fit.scale<=fit.size.bodyWidth)
  assert.deepEqual(printSelection(s,parseArea('A1:Z3'),'row'),parseArea('A1:G3'))
  assert.throws(()=>planPrint(s,offsets,heights,{...s.print,area:parseArea('B17:F22')}),/合并/)
  changeStructure(b,'row',1,2)
  changeStructure(b,'col',4,1)
  const reloaded=(await openFile('print.xlsx',await xlsx(b))).sheets[0]
  assert.equal(areaLabel(reloaded.print.area),'B4:G74')
  assert.deepEqual(reloaded.print,s.print)
})

test('滚动、筛选、冻结与跨行合并使用同一份行偏移', () => {
  const s = sheet('尺寸')
  s.rows=10000
  s.merges=[{top:2,bottom:12,left:1,right:2}]
  setSize(s,'row',1,1,48)
  setSize(s,'row',4,4,120)
  const offsets=rowOffsets(s,[1,2,4,7,10,12,20,21,22,23,24,25,26,10000],{7:46})
  assert.equal(offsets[2],header+48)
  assert.equal(offsets[5]-offsets[2],defaults.row+120)
  assert.equal(indexAt(offsets,offsets[4]),4)
  assert.equal(indexAt(offsets,offsets[4]-0.1),2)
  assert.equal(indexAt(offsets,offsets[5]+40),7)
  const list=visibleIndices(offsets,offsets[10],52,1,s.merges,'row')
  assert.ok([1,2,10,12].every(n=>list.includes(n)))
  assert.ok(!list.includes(3))
  assert.equal(offsets[10001]-offsets[10000],30)
})

test('增删多行和多列同步调整尺寸、合并区域与跨表引用，删除端点收缩范围', () => {
  const b=blank(), s=b.sheets[0]
  delete s.heights
  setSize(s,'row',2,4,49)
  setSize(s,'col',1,4,150)
  s.merges=[{top:2,bottom:4,left:2,right:4}]
  s.cells.A6={raw:'=SUM($A$2:A5)+A4'}
  s.cells.D8={raw:'=A2',number:'@'}
  b.sheets.push(sheet('统计'))
  b.sheets[1].cells.A1={raw:"=SUM('Sheet1'!A2:A5)"}
  changeStructure(b,'row',2,-2)
  assert.deepEqual(s.heights,{2:49})
  assert.equal(s.cells.A4.raw,'=SUM($A$2:A3)+A2')
  assert.equal(b.sheets[1].cells.A1.raw,"=SUM('Sheet1'!A2:A3)")
  assert.equal(s.cells.D6.raw,'=A2')
  assert.deepEqual(s.merges,[{top:2,bottom:2,left:2,right:4}])
  changeStructure(b,'row',3,-1)
  assert.equal(s.cells.A3.raw,'=SUM($A$2:A2)+A2')
  changeStructure(b,'row',1,2)
  assert.deepEqual(s.heights,{4:49})
  changeStructure(b,'col',2,2)
  assert.deepEqual(s.widths,{1:150,4:150,5:150,6:150})
  assert.deepEqual(s.merges,[{top:4,bottom:4,left:4,right:6}])
})

test('XLSX 往返保留空白行高、列宽、冻结窗格、活动工作表和仅有样式的单元格', async () => {
  const b=blank()
  b.sheets.push(sheet('尺寸'))
  b.active=1
  const s=b.sheets[1]
  s.cells.A1={raw:'12',font:'宋体',vertical:'top',strike:true}
  s.cells.C3={raw:'',fill:'#eeff00'}
  s.freezeRows=2
  s.freezeCols=1
  setSize(s,'row',1,1,48)
  setSize(s,'row',152,152,57)
  setSize(s,'col',31,31,152.25)
  const again=await openFile('表格.xlsx',await xlsx(b))
  const tab=again.sheets[again.active]
  assert.equal(again.active,1)
  assert.deepEqual(tab.heights,s.heights)
  assert.equal(tab.rows,152)
  assert.equal(tab.cols,31)
  assert.equal(tab.freezeRows,2)
  assert.equal(tab.freezeCols,1)
  assert.equal(tab.widths[31],152.25)
  assert.equal(tab.cells.A1.font,'宋体')
  assert.equal(tab.cells.A1.strike,true)
  assert.equal(tab.cells.A1.vertical,'top')
  assert.equal(tab.cells.C3.fill.toLowerCase(),'#eeff00')
})

test('拖动填充相对引用、等差数列和反向范围，跳过筛掉的行，不破坏合并单元格', () => {
  const s=sheet('填充')
  s.cells={A2:{raw:'1'},A3:{raw:'3'},B2:{raw:'=A2*$D$1',bold:true},B3:{raw:'=A3*$D$1',bold:true}}
  const source={top:2,bottom:3,left:1,right:2}
  const target=extension(source,parse('B7'))
  fillSeries(s,source,target,true,new Set([2,3,4,6,7]))
  assert.equal(s.cells.A5,undefined)
  assert.equal(s.cells.A6.raw,'7')
  assert.deepEqual(s.cells.B7,{raw:'=A7*$D$1',bold:true})
  fillSeries(s,source,extension(source,parse('B1')))
  assert.equal(s.cells.A1.raw,'-1')
  const single={top:2,bottom:2,left:2,right:2}
  fillSeries(s,single,extension(single,parse('E2')))
  assert.equal(s.cells.E2.raw,'=D2*$D$1')
  s.merges=[{top:3,left:2,bottom:4,right:3},{top:4,left:4,bottom:6,right:6}]
  assert.throws(()=>fillSeries(s,source,target),/合并/)
  assert.deepEqual(expandedArea(s,parse('B3'),parse('D3')),{top:3,left:2,bottom:6,right:6})
})

test('智能填充保留编号位数、日期和原验证规则，按复制方式填充时不递增',()=>{
  const b=blank(),s=b.sheets[0]
  const src={top:1,bottom:1,left:1,right:4}
  write(s,parse('A1'),'2028-02-28')
  write(s,parse('B1'),'Z-009号')
  write(s,parse('C1'),'3')
  write(s,parse('D1'),'08:30')
  s.cells.C3={raw:'',validation:{type:'whole',min:0,max:2,allowBlank:true}}
  const targets=fillSeries(s,src,{...src,bottom:3})
  const calc=calculator(b)
  assert.equal(calc.display('A2'),'2028-02-29')
  assert.equal(calc.display('A3'),'2028-03-01')
  assert.equal(calc.display('B3'),'Z-011号')
  assert.equal(calc.display('C3'),'3')
  assert.equal(calc.display('D2'),'09:30')
  write(s,parse('E1'),'123456789012345678')
  assert.equal(calc.value('E1'),'123456789012345678')
  assert.throws(()=>verifyEntries(b,targets),/C3/)
  fillSeries(s,src,{...src,bottom:2},false)
  assert.equal(calc.display('B2'),'Z-009号')
  s.cells.A5={raw:'001'}
  s.cells.A6={raw:'003'}
  fillSeries(s,{left:1,right:1,top:5,bottom:6},{left:1,right:1,top:5,bottom:8})
  assert.equal(s.cells.A8.raw,'007')
})

test('自动求和识别标题和预留的行列，整组写入前检查是否覆盖原内容',()=>{
  const b=blank(),s=b.sheets[0]
  const box={top:1,bottom:3,left:1,right:3}
  for(const [id,raw] of Object.entries({A1:'产品',B1:'数量',C1:'费用',A2:'甲',B2:'4',C2:'5',A3:'乙',B3:'6',C3:'7'})) write(s,parse(id),raw)
  s.cells.C4={raw:'保留'}
  assert.throws(()=>autoSum(s,box),/C4/)
  assert.equal(s.cells.B4,undefined)
  delete s.cells.C4
  const written=autoSum(s,box)
  assert.deepEqual(written,[parse('B4'),parse('C4')])
  assert.equal(s.cells.B4.raw,'=SUM(B2:B3)')
  assert.equal(calculator(b).value('C4'),12)
  delete s.cells.B4
  delete s.cells.C4
  autoSum(s,{...box,bottom:4,right:4})
  assert.equal(calculator(b).value('D4'),22)
  assert.equal(calculator(b).value('D2'),9)
  delete s.cells.D2
  autoSum(s,{top:2,bottom:2,left:4,right:4})
  assert.equal(s.cells.D2.raw,'=SUM(B2:C2)')
})

test('多级排序限定在相邻的数据区，保留标题、不可见行与文本格式公式',()=>{
  const b = blank(),s=b.sheets[0]
  const rows = [['组别','分数','记录'],['A','3','=B2'],['B','6','=B3'],['A','9','=B4'],['A','8','=B5']]
  for (const [i,row] of rows.entries()) row.forEach((v,j)=>write(s,{row:i+1,col:j+1},v))
  s.cells.C2.number='@'
  write(s,parse('E4'),'旁边的表格')
  write(s,parse('A7'),'下面的表格')
  const region = currentRegion(s,parse('B3'))
  assert.deepEqual(region,{top:1,left:1,bottom:5,right:3})
  assert.deepEqual(sortScope(s,{top:3,left:2,bottom:3,right:2},2,calculator(b)),{region,header:true})
  sortData(s,region,[{col:1,direction:1},{col:2,direction:-1}],calculator(b),true,new Set([1,2,3,4]))
  assert.deepEqual([1,2,3,4,5].map(n=>s.cells['B'+n].raw),['分数','9','3','6','8'])
  assert.equal(s.cells.C2.raw,'=B2')
  assert.equal(s.cells.C3.raw,'=B2')
  assert.equal(s.cells.C3.number,'@')
  assert.equal(s.cells.E4.raw,'旁边的表格')
  assert.equal(s.cells.A7.raw,'下面的表格')
})

test('名称框识别工作表、绝对引用和整行整列，拖动标签不改变活动表或跨表公式',()=>{
  const b=blank()
  b.sheets.push(sheet("甲's 预算"),sheet('归档'))
  b.sheets[1].cells.B4={raw:'42'}
  b.sheets[0].cells.A1={raw:"='甲''s 预算'!B4+1"}
  assert.deepEqual(referenceTarget(b,"'甲''s 预算'!$B$4 : D10"),
    {index:1,first:parse('B4'),last:parse('D10'),axis:undefined})
  assert.equal(referenceTarget(b,'3:9').axis,'row')
  assert.equal(referenceTarget(b,'C:E').axis,'col')
  assert.throws(()=>referenceTarget(b,'未知!A1'),/找不到/)
  assert.throws(()=>referenceTarget(b,'A10001'),/范围/)
  b.sheets[1].hiddenRows=[3]
  assert.throws(()=>referenceTarget(b,"甲's 预算!A3"),/隐藏/)
  const active=b.sheets[0]
  moveSheet(b,1,0)
  assert.equal(b.sheets[b.active],active)
  assert.equal(calculator(b).value('A1'),43)
  moveSheet(b,1,2)
  assert.equal(b.sheets[b.active],active)
  assert.equal(calculator(b).value('A1'),43)
})

test('格式刷可连续平铺多格，跳过不可见行并保留内容、批注和数据验证',()=>{
  const s=sheet('源'),d=sheet('目标')
  s.cells.A1={raw:'99',fill:'#ffff00',bold:true,note:'原备注'}
  s.cells.B1={raw:'88',italic:true}
  d.cells.C2={raw:'=A1+1',cached:4,note:'目标备注',italic:true,validation:{type:'whole',min:0,max:10,allowBlank:true}}
  d.hiddenRows=[3]
  const sample=sampleFormats(s,parseArea('A1:B1'))
  paintFormats(d,parseArea('C2:D4'),sample)
  assert.deepEqual(d.cells.C2,{raw:'=A1+1',cached:4,note:'目标备注',validation:{type:'whole',min:0,max:10,allowBlank:true},fill:'#ffff00',bold:true})
  assert.equal(d.cells.C3,undefined)
  assert.deepEqual(d.cells.D4,{raw:'',italic:true})
})

test('公式补全区分函数、地址、引号、嵌套与当前参数',()=>{
  const context = text=>formulaContext(text,text.length)
  assert.equal(context('=su').suggestions[0].name,'SUM')
  assert.equal(context('="su').suggestions.length,0)
  assert.equal(context("='Su").suggestions.length,0)
  assert.equal(context('=SU3').suggestions.length,0)
  const formula = '=IF(A1>0,"a,b",SUM(A1:B1,'
  assert.equal(context(formula).current.name,'SUM')
  assert.equal(context(formula).index,1)
  assert.equal(context(formula+'1)').current.name,'IF')
  assert.equal(context(formula+'1)').index,2)
  assert.deepEqual(completeFunction('=2+su',5,5,functions.get('SUM')),{text:'=2+SUM()',caret:7})
  assert.deepEqual(completeFunction('',0,0,functions.get('NOW')),{text:'=NOW()',caret:6})
  assert.equal(functions.has('WEBSERVICE'),false)
})

test('F4 只切换插入位置的引用，文本格式不转换为百分数', () => {
  let raw='=SUM(A1:B2)'
  for (const expected of ['$B$2','B$2','$B2','B2']) {
    raw=cycleReference(raw,raw.length-1,raw.length-1).value
    assert.equal(raw,'=SUM(A1:'+expected+')')
  }
  assert.equal(cycleReference('="A1"',3,3),undefined)
  const s=sheet('文本')
  s.cells.A1={raw:'',number:'@'}
  write(s,parse('A1'),'9%')
  assert.equal(s.cells.A1.raw,'9%')
})

test('旧版 Word 行距提升到段落，保留文字其他标记，统计中英文并正确输出纯文本',()=>{
  const legacy={type:'doc',content:[
    {type:'paragraph',content:[{type:'text',text:'项目 2027',marks:[{type:'textStyle',attrs:{color:'#123456',lineHeight:'2'}}]}]},
    {type:'paragraph',content:[{type:'text',text:'下周计划'},{type:'hardBreak'},{type:'text',text:'Next week'}]},
  ]}
  const current=normalizeDocument(legacy)
  assert.equal(current.content[0].attrs.lineSpacing,2)
  assert.deepEqual(current.content[0].content[0].marks,[{type:'textStyle',attrs:{color:'#123456'}}])
  assert.equal(legacy.content[0].content[0].marks[0].attrs.lineHeight,'2')
  assert.equal(plainText(current),'项目 2027\n下周计划\nNext week')
  assert.equal(statistics(plainText(current)).words,9)
  assert.equal(statistics('你好 A-W-H 👋').chars,8)
  assert.equal(pageLayout({top:-1}).top,defaultPage.top)
  assert.equal(pageLayout({left:100,right:100}).right,defaultPage.right)
  assert.equal(pageSize({...defaultPage,landscape:true}).width,297)
})

test('剪切成功前保留源数据，重叠粘贴移动整块，跨表移动保留内外引用',()=>{
  const b=blank(), s=b.sheets[0]
  s.cells={A1:{raw:'5'},A2:{raw:'6'},B1:{raw:'=A1+A2'},C1:{raw:'=SUM($A$1:A2)'},D1:{raw:'=A1'}}
  const area={top:1,bottom:2,left:1,right:1}
  const clip=clipboardBlock(s,area,calculator(b),true)
  assert.equal(s.cells.A1.raw,'5')
  assert.throws(()=>pasteBlock(b,clip,parse('B10000'),{top:10000,bottom:10000,left:2,right:2}),/10,000/)
  assert.equal(s.cells.A1.raw,'5')
  pasteBlock(b,clip,parse('A2'),{top:2,bottom:2,left:1,right:1})
  assert.equal(s.cells.A1,undefined)
  assert.equal(s.cells.A2.raw,'5')
  assert.equal(s.cells.A3.raw,'6')
  assert.equal(s.cells.B1.raw,'=A2+A3')
  assert.equal(s.cells.C1.raw,'=SUM($A$2:A3)')
  const to=sheet('第二张表')
  b.sheets.push(to)
  const range={top:1,bottom:2,left:1,right:2}
  const moved=clipboardBlock(s,range,calculator(b),true)
  b.active=1
  pasteBlock(b,moved,parse('C3'),{top:3,bottom:3,left:3,right:3})
  assert.equal(to.cells.D3.raw,"=C4+'Sheet1'!A3")
  assert.equal(s.cells.D1.raw,"='第二张表'!C4")
  assert.equal(calculator(b).value('D3'),11)
})

test('复制时保留样式和相对地址，选择性粘贴只复制数值，外部文本保留引用外换行',()=>{
  const b=blank(), s=b.sheets[0]
  s.cells.A1={raw:'2'}
  s.cells.B1={raw:'=A1*2',bold:true}
  s.cells.D6={raw:'',fill:'#eeeeee'}
  const clip=clipboardBlock(s,{top:1,bottom:1,left:1,right:2},calculator(b),false)
  pasteBlock(b,clip,parse('B2'),{top:2,bottom:3,left:2,right:5})
  assert.equal(s.cells.C2.raw,'=B2*2')
  assert.equal(s.cells.E3.raw,'=D3*2')
  assert.equal(s.cells.E3.bold,true)
  pasteBlock(b,clip,parse('C6'),{top:6,bottom:6,left:3,right:3},true)
  assert.deepEqual(s.cells.D6,{raw:'4',fill:'#eeeeee'})
  assert.deepEqual(externalRows('甲\t"乙\n丙"\r\n=42\t60\r\n',true),[['甲','乙\n丙'],["'=42",'60']])
})

test('富文本和超链接的显示内容保留文本类型，真实错误与同名文本按原类型输出',async()=>{
  const {default:ExcelJS}=await import('exceljs')
  const source=new ExcelJS.Workbook()
  const tab=source.addWorksheet('导入')
  tab.getCell('A1').value={richText:[{text:'=SUM('},{text:'1,2)',font:{bold:true}}]}
  tab.getCell('A2').value={text:'=1+2',hyperlink:'https://example.org/'}
  tab.getCell('A3').value={richText:[{text:'FALSE'}]}
  tab.getCell('A4').value={text:'1234',hyperlink:'https://example.org/'}
  tab.getCell('A5').value={richText:[{text:"'编号"}]}
  tab.getCell('A6').value='#N/A'
  tab.getCell('A7').value={error:'#N/A'}
  tab.getCell('B1').value=5
  tab.getCell('C1').value={formula:'50/B1',result:10}
  tab.getCell('C2').value={formula:'"#待处理"',result:'#待处理'}
  const b=await openFile('text.xlsx',new Uint8Array(await source.xlsx.writeBuffer()))
  write(b.sheets[0],parse('B1'),'0')
  const result=new ExcelJS.Workbook()
  await result.xlsx.load(await xlsx(b))
  const value=id=>result.worksheets[0].getCell(id).value
  assert.deepEqual([1,2,3,4,5,6].map(i=>value('A'+i)),['=SUM(1,2)','=1+2','FALSE','1234',"'编号",'#N/A'])
  assert.deepEqual(value('A7'),{error:'#N/A'})
  assert.deepEqual(value('C1'),{formula:'50/B1',result:{error:'#DIV/0!'}})
  assert.equal(value('C2').result,'#待处理')
})

test('其他写入程序生成的绝对路径和纯文本批注可导入，原始字节保持不变',async()=>{
  const b=blank()
  b.sheets[0].cells.B3={raw:'42',note:'复核数量'}
  const zip=unzipSync(await xlsx(b))
  const rels='xl/worksheets/_rels/sheet1.xml.rels'
  zip[rels]=strToU8(strFromU8(zip[rels]).replace('../comments1.xml','/xl/comments/comment1.xml')
    .replace('../drawings/vmlDrawing1.vml','/xl/drawings/commentsDrawing1.vml'))
  zip['xl/comments/comment1.xml']=strToU8(strFromU8(zip['xl/comments1.xml']).replaceAll('<r>','').replaceAll('</r>',''))
  zip['xl/drawings/commentsDrawing1.vml']=zip['xl/drawings/vmlDrawing1.vml']
  delete zip['xl/comments1.xml']
  delete zip['xl/drawings/vmlDrawing1.vml']
  const data=zipSync(zip),before=data.slice()
  const loaded=await openFile('other.xlsx',data)
  assert.equal(loaded.sheets[0].cells.B3.note,'复核数量')
  assert.deepEqual(data,before)
})

test('日期、百分比、外侧边框和批注经 XLSX 导入导出保留',async()=>{
  const b=blank(),s=b.sheets[0]
  write(s,parse('A1'),'2028-02-29')
  write(s,parse('A2'),'2027-02-29')
  write(s,parse('A3'),'16:30')
  write(s,parse('A4'),'5.25%')
  assert.equal(calculator(b).display('A1'),'2028-02-29')
  assert.equal(s.cells.A2.raw,'2027-02-29')
  assert.equal(calculator(b).display('A3'),'16:30')
  assert.equal(entryText(s.cells.A4),'5.25%')
  assert.equal(changeDecimals('0.00%',-1),'0.0%')
  assert.equal(changeDecimals('#,##0.00',1),'#,##0.000')
  const edge={style:'double',color:'#123456'}
  Object.assign(s.cells.A4,borderAttrs({mode:'outside',stroke:edge},parse('A4'),{top:3,bottom:4,left:1,right:2}))
  s.cells.A4.note='税率待确认'
  const back=await openFile('格式.xlsx',await xlsx(b))
  const c=back.sheets[0].cells.A4
  assert.deepEqual(c.borders,{bottom:edge,left:edge})
  assert.equal(c.note,'税率待确认')
  assert.equal(calculator(back).display('A1'),'2028-02-29')
})

test('Word 导出保留页面方向、页边距、页眉页脚、分页符、段落格式、上下标和表格尺寸',async()=>{
  const page={...defaultPage,landscape:true,top:12.7,header:'阶段总结',footer:'内部',pageNumbers:true}
  const p={type:'paragraph',attrs:{lineSpacing:1.5,indent:24,firstLine:-2,after:6,before:3},
    content:[{type:'text',text:'m'},{type:'text',text:'2',marks:[{type:'superscript'}]},{type:'text',text:'x',marks:[{type:'subscript'}]}]}
  const cell=(width,span=1)=>({type:'tableCell',attrs:{rowspan:span,colspan:1,colwidth:[width],fill:'#ffdd22',vertical:'bottom'},content:[p]})
  const table={type:'table',content:[
    {type:'tableRow',attrs:{rowHeight:64},content:[cell(108,2),cell(160)]},
    {type:'tableRow',content:[cell(160)]},
  ]}
  const output=unzipSync(await toDocx({type:'doc',attrs:{page},content:[p,{type:'pageBreak'},table]}))
  const xml=strFromU8(output['word/document.xml'])
  for (const re of [/w:orient="landscape"/,/w:top="720"/,/w:line="360"/,/w:hanging="480"/,/w:before="60"/,
    /w:after="120"/,/w:type="page"/,/w:val="superscript"/,/w:val="subscript"/,/w:trHeight [^>]*w:val="960"/,
    /w:gridCol w:w="1620"/,/w:gridCol w:w="2400"/,/w:fill="ffdd22"/i,/w:vMerge w:val="continue"/,/w:vAlign w:val="bottom"/])
    assert.match(xml,re)
  assert.match(strFromU8(output['word/header1.xml']),/阶段总结/)
  assert.match(strFromU8(output['word/footer1.xml']),/内部.*PAGE/)
})

test('Word 纵向合并后的下一行仍使用正确列宽',async()=>{
  const cell=(text,w,rowspan=1)=>({type:'tableCell',attrs:{colwidth:[w],rowspan},content:[{type:'paragraph',content:[{type:'text',text}]}]})
  const doc=await toDocx({type:'doc',content:[{type:'table',content:[
    {type:'tableRow',content:[cell('类别',120,2),cell('说明',320)]},
    {type:'tableRow',content:[cell('下一行',320)]},
  ]}]})
  const xml=strFromU8(unzipSync(doc)['word/document.xml'])
  assert.deepEqual([...xml.matchAll(/<w:tcW [^>]*w:w="(\d+)"/g)].map(m=>Number(m[1])),[1800,4800,1800,4800])
})

test('跨多个文字样式的批注在 DOCX 中只有一个范围，批注内容与正文分离',async()=>{
  const mark={type:'wordComment',attrs:{id:'1',text:'新的批注\n请复核',author:'审阅人'}}
  const body={type:'doc',content:[{type:'paragraph',content:[
    {type:'text',text:'核对',marks:[mark,{type:'bold'}]},
    {type:'text',text:'这部分',marks:[mark]},
  ]}]}
  const doc=unzipSync(await toDocx(body))
  const xml=strFromU8(doc['word/document.xml'])
  assert.equal(xml.match(/w:commentRangeStart/g).length,1)
  assert.equal(xml.match(/w:commentRangeEnd/g).length,1)
  assert.match(strFromU8(doc['word/comments.xml']),/审阅人.*新的批注.*请复核/)
  assert.doesNotMatch(xml,/请复核/)
  assert.equal(plainText(body),'核对这部分')
})
