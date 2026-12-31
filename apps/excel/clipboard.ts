import Papa from 'papaparse'
import { address, contains, grow, intersects, moveReferences, relocate, write, type Book, type Cell, type Point, type Rect, type Sheet } from './grid.ts'
import type { calculator } from './formulas.ts'

export const clipType = 'application/x-awh-cell-range'
export type Clip = ReturnType<typeof clipboardBlock>
export function clipboardBlock(s:Sheet,area:Rect,calc:ReturnType<typeof calculator>,cut:boolean,visible?:Set<number>) {
  const height = area.bottom-area.top+1, width = area.right-area.left+1
  if (width*height>100000) throw Error('请一次复制不超过 10 万个单元格')
  const rows = Array.from({length:height},(_,i)=>area.top+i).filter(row=>!visible || visible.has(row))
  const hidden = new Set(s.hiddenCols)
  const cols = Array.from({length:width},(_,i)=>area.left+i).filter(col=>!hidden.has(col))
  if (!rows.length || !cols.length) throw Error('没有可复制的单元格')
  const partial = rows.length!==height || cols.length!==width
  if (cut && partial) throw Error('剪切区域中有隐藏或筛掉的行列，请先全部显示。')
  const merges = s.merges.filter(m=>intersects(m,area))
  if (merges.some(m=>!contains(area,{row:m.top,col:m.left}) || !contains(area,{row:m.bottom,col:m.right})) ||
      (merges.length && partial))
    throw Error('请选择完整、连续的合并区域')
  const cells = rows.map(row=>cols.map(col=>{
    const p = {row,col}
    const key = address(p)
    const cell:Cell|undefined = s.cells[key]
    return {p,cell,text:cell ? calc.display(key) : '',value:cell ? calc.value(key) : ''}
  }))
  const text = Papa.unparse(cells.map(line=>line.map(c=>c.text)),{delimiter:'\t'})
  if (text.length>4e6) throw Error('剪贴板内容过大，请缩小选区')
  return { id:crypto.randomUUID(), text, sheet:s.name, area:{...area},cells,cut,merges }
}
function literal(value:string|number|boolean) {
  if (typeof value!=='string') return String(value)
  return /^[=']/.test(value) || /^(true|false|[+-]?\d+[.0-9]*)$/i.test(value) ? "'"+value : value
}

// Source cells remain intact until an entire paste, including validation, succeeds.
export function pasteBlock(book:Book,clip:Clip,start:Point,selection:Rect,valuesOnly=false) {
  const s = book.sheets[book.active]
  const source = book.sheets.find(tab=>tab.name===clip.sheet)
  const moving = clip.cut && !valuesOnly
  if (moving && !source) throw Error('原工作表已更改，请重新剪切')
  const height = clip.cells.length, width = clip.cells[0].length
  const h = selection.bottom-selection.top+1, w = selection.right-selection.left+1
  const repeat = !moving && h%height===0 && w%width===0
  const top = repeat ? selection.top : start.row, left = repeat ? selection.left : start.col
  const bottom = top+(repeat ? h : height)-1, right = left+(repeat ? w : width)-1
  const target = {top,left,bottom,right}
  if ((bottom-top+1)*(right-left+1)>100000) throw Error('粘贴区域过大')
  if (s.merges.some(m=>intersects(m,target) && !(moving && s===source && intersects(m,clip.area))))
    throw Error('请先拆分粘贴区域内的合并单元格')
  grow(s,{row:bottom,col:right})
  if (moving && source) {
    for (const line of clip.cells) for (const {p} of line) delete source.cells[address(p)]
    source.merges = source.merges.filter(m=>!intersects(m,clip.area))
  }
  for (let row=top;row<=bottom;row++) for (let col=left;col<=right;col++) {
    const {cell,p,value} = clip.cells[(row-top)%height][(col-left)%width]
    const id = address({row,col})
    if (valuesOnly) {
      const raw = literal(value)
      if (!raw) write(s,{row,col},'')
      else {
        const next = s.cells[id] ??= {raw:''}
        next.raw = raw
        delete next.cached
      }
    } else if (!cell) delete s.cells[id]
    else if (!moving && cell.number!=='@' && cell.raw.startsWith('=')) {
      const {cached,...attrs} = cell
      s.cells[id] = {...attrs,raw:relocate(cell.raw,row-p.row,col-p.col)}
    } else s.cells[id] = {...cell}
  }
  if (!valuesOnly && clip.merges.length) {
    for (let row=top;row<=bottom;row+=height) for (let col=left;col<=right;col+=width) {
      const dr = row-clip.area.top, dc = col-clip.area.left
      for (const m of clip.merges) s.merges.push({top:m.top+dr,bottom:m.bottom+dr,left:m.left+dc,right:m.right+dc})
    }
  }
  if (moving && source) moveReferences(book,source,clip.area,s,target)
  return target
}

export function externalRows(text:string,valuesOnly:boolean) {
  if (!text || text.length>4e6) throw Error('剪贴板为空或内容过大。')
  const parsed = Papa.parse<string[]>(text.replace(/\r?\n$/,''),{delimiter:'\t'})
  const rows = parsed.data
  if (parsed.errors.length || !rows.length) throw Error('粘贴内容的格式无效')
  if (rows.reduce((sum,row)=>sum+row.length,0)>100000) throw Error('粘贴区域过大')
  if (valuesOnly) for (const row of rows) row.forEach((raw,i)=>{ if (raw.startsWith('=')) row[i] = "'"+raw })
  return rows
}
