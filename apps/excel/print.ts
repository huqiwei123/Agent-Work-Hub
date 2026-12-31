import type { Worksheet } from 'exceljs'
import { pageSize, papers, type PageBox, type Paper } from '../../packages/office/paper.ts'
import { address, intersects, parse, rect, valid, type Rect, type Sheet } from './grid.ts'

export type PrintOptions = PageBox & {
  area?: Rect
  grid: boolean
  center: boolean
  repeat: number
  fit: 'width'|'page'
  numbers: boolean
}
const paperCodes:Record<Paper,number> = { Letter:1, Legal:5, A3:8, A4:9, A5:11, B5:13 }
export const printMargins = {
  '普通':{top:19.05,bottom:19.05,left:17.78,right:17.78},
  '窄':{top:12.7,bottom:12.7,left:6.35,right:6.35},
  '宽':{top:25.4,bottom:25.4,left:25.4,right:25.4},
}
export function printOptions(p?:Partial<PrintOptions>):PrintOptions {
  const setup:PrintOptions = {
    paper:p?.paper && papers.includes(p.paper) ? p.paper : 'A4',landscape:!!p?.landscape,
    grid:!!p?.grid, center:!!p?.center, numbers:!!p?.numbers,fit:p?.fit==='page'?'page':'width',
    repeat:Math.min(100,Math.max(0,Math.trunc(p?.repeat || 0))), ...printMargins['普通'],
  }
  if (p?.area) setup.area={...p.area}
  for (const side of ['left','top','right','bottom'] as const) {
    const value=p?.[side]
    if (value!=null && Number.isFinite(value) && value>=0 && value<=100) setup[side]=Math.round(value*100)/100
  }
  return setup
}
export function areaLabel(r:Rect) {
  return address({row:r.top,col:r.left})+':'+address({row:r.bottom,col:r.right})
}
export function parseArea(text:string) {
  const input=text.trim().replaceAll('$','').toUpperCase()
  if (!/^[A-Z]{1,3}[1-9]\d{0,4}(?::[A-Z]{1,3}[1-9]\d{0,4})?$/.test(input)) return
  const [first,last=first]=input.split(':').map(parse)
  if (valid(first) && valid(last)) return rect(first,last)
}
export function readPrint(tab:Worksheet) {
  const p=tab.pageSetup
  if (!p) return
  const area=p.printArea && parseArea(p.printArea) || undefined
  const titles=p.printTitlesRow?.replaceAll('$','').split(':').map(Number)
  const repeat=titles?.length===2 && titles[0]===(area?.top ?? 1) ? titles[1]-titles[0]+1 : 0
  const mm=(value?:number)=>value==null ? undefined : value*25.4
  const options=printOptions({
    area,repeat,landscape:p.orientation==='landscape',paper:papers.find(name=>paperCodes[name]===p.paperSize),
    top:mm(p.margins?.top),bottom:mm(p.margins?.bottom),left:mm(p.margins?.left),right:mm(p.margins?.right),
    grid:p.showGridLines,center:p.horizontalCentered,numbers:!!tab.headerFooter?.oddFooter?.includes('&P'),
    fit:p.fitToPage && p.fitToHeight===1 ? 'page':'width',
  })
  const size=pageSize(options)
  if (size.bodyWidth<100 || size.bodyHeight<100) Object.assign(options,printMargins['普通'])
  return options
}
export function writePrint(tab:Worksheet,p:PrintOptions) {
  const setup=tab.pageSetup
  setup.orientation=p.landscape?'landscape':'portrait'
  setup.paperSize=paperCodes[p.paper]
  setup.fitToPage=true
  setup.fitToWidth=1
  setup.fitToHeight=p.fit==='page'?1:0
  setup.showGridLines=p.grid
  setup.horizontalCentered=p.center
  setup.margins={left:p.left/25.4,right:p.right/25.4,top:p.top/25.4,bottom:p.bottom/25.4,
    header:Math.min(.3,p.top/50.8),footer:Math.min(.3,p.bottom/50.8)}
  if (p.area) setup.printArea=areaLabel(p.area)
  const first=p.area?.top ?? 1
  if (p.repeat) setup.printTitlesRow=first+':'+(first+p.repeat-1)
  if (p.numbers) tab.headerFooter.oddFooter='&C&P / &N'
}

// Validation lists and number formats often extend all the way down a column.
// They should not turn into empty printed pages.
function printedEnd(s:Sheet) {
  let row=1,col=1
  for (const [id,c] of Object.entries(s.cells)) {
    if (!c.raw && !c.fill && !c.border && !c.borders) continue
    const point=parse(id)
    row=Math.max(row,point.row)
    col=Math.max(col,point.col)
  }
  for (const m of s.merges) {
    row=Math.max(row,m.bottom)
    col=Math.max(col,m.right)
  }
  return {row,col}
}
export function printSelection(s:Sheet,selection:Rect,mode:'row'|'col'|'cell'|'all') {
  const {row,col}=printedEnd(s)
  const area={...selection}
  if (mode==='all' || mode==='row') area.right=col
  if (mode==='all' || mode==='col') area.bottom=row
  return area
}

// Use visible offsets from the grid so merged cells, wraps and hidden rows occupy
// exactly the same space in preview, print and PDF.
export function planPrint(s:Sheet, widths:number[], heights:number[], p:PrintOptions) {
  const area = p.area ?? printSelection(s,{top:1,left:1,bottom:1,right:1},'all')
  if (area.right>s.cols || area.bottom>s.rows) throw Error('打印区域超出了工作表范围。')
  const size = pageSize(p)
  if (size.bodyWidth<100 || size.bodyHeight<100) throw Error('页边距过大，请为表格留出更多空间。')
  const shown = (start:number,last:number,offsets:number[]) =>
    Array.from({length:last-start+1},(_,i)=>start+i).filter(i=>offsets[i+1]>offsets[i])
  const rows=shown(area.top,area.bottom,heights), cols=shown(area.left,area.right,widths)
  const total=rows.length*cols.length
  if (!total) throw Error('打印区域中没有可见的单元格。')
  if (total>30000) throw Error('打印区域超过 3 万个单元格，请缩小范围。')
  const merges=s.merges.filter(m=>intersects(m,area))
  if (merges.some(m=>m.left<area.left || m.right>area.right || m.top<area.top || m.bottom>area.bottom))
    throw Error('打印区域需要包含完整的合并单元格。')
  const repeat=rows.filter(row=>row<area.top+p.repeat)
  const height = (row:number)=>heights[row+1]-heights[row]
  const titlesHeight=repeat.reduce((a,n)=>a+height(n),0)
  const width=widths[area.right+1]-widths[area.left]
  const fullHeight=heights[area.bottom+1]-heights[area.top]
  const joined=new Set<number>()
  const byRow=new Map<number,Rect[]>()
  for (const m of merges) {
    if (m.top<area.top+p.repeat && m.bottom>=area.top+p.repeat) throw Error('重复标题行不能拆开合并单元格。')
    for (let i=m.top;i<=m.bottom;i++) {
      if (i>m.top) joined.add(i)
      const line=byRow.get(i) ?? []
      line.push(m)
      byRow.set(i,line)
    }
  }
  const groups:{rows:number[];height:number}[]=[]
  for (const row of rows.slice(repeat.length)) {
    if (!joined.has(row) || !groups.length) groups.push({rows:[],height:0})
    const group=groups.at(-1)!
    group.rows.push(row)
    group.height+=height(row)
  }
  const tallest=groups.reduce((n,g)=>Math.max(n,g.height),0)
  const scale=Math.min(1,(size.bodyWidth-1)/width,(size.bodyHeight-1)/(p.fit==='page' ? fullHeight : titlesHeight+tallest))
  const pages:number[][]=[[...repeat]]
  let y=titlesHeight
  for (const group of groups) {
    if ((y+group.height)*scale>size.bodyHeight-.5 && y>titlesHeight) {
      pages.push([...repeat])
      y=titlesHeight
    }
    pages.at(-1)!.push(...group.rows)
    y+=group.height
  }
  if ((rows.length+(pages.length-1)*repeat.length)*cols.length>60000) throw Error('重复内容过多，请减少标题行或缩小打印区域。')
  return {p,area,size,width,scale,pages,cols,byRow,widths,heights}
}
export type PrintPlan = ReturnType<typeof planPrint>
