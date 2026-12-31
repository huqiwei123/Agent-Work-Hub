import { address, contains, intersects, parse, relocate, used, type Cell, type Point, type Rect, type Sheet } from './grid.ts'
import type { calculator } from './formulas.ts'

export type SortKey = {col:number;direction:number}
type Calculator = ReturnType<typeof calculator>

// Expand through directly adjacent data. A blank row or column separates tables.
export function currentRegion(sheet:Sheet,p:Point):Rect {
  const r = {top:p.row,bottom:p.row,left:p.col,right:p.col}
  const horizontal = (row:number)=>{
    for (let col=r.left; col<=r.right; col++) if (sheet.cells[address({row,col})]?.raw) return true
    return false
  }
  const vertical = (col:number)=>{
    for (let row=r.top;row<=r.bottom;row++) if (sheet.cells[address({row,col})]?.raw) return true
    return false
  }
  let changed = true
  while (changed) {
    changed = false
    while (r.left>1 && vertical(r.left-1)) {r.left--; changed = true}
    while (r.right<sheet.cols && vertical(r.right+1)) {r.right++; changed = true}
    while (r.top>1 && horizontal(r.top-1)) {r.top--; changed = true}
    while (r.bottom<sheet.rows && horizontal(r.bottom+1)) {r.bottom++; changed = true}
  }
  return r
}

export function sortScope(sheet:Sheet,area:Rect,col:number,calc:Calculator) {
  const end = used(sheet)
  const single = area.top===area.bottom && area.left===area.right
  const full = area.top===1 && area.bottom===sheet.rows
  const region = single ? currentRegion(sheet,{row:area.top,col:area.left}) : {
    ...area,bottom:Math.min(area.bottom,end.row),right:Math.min(area.right,end.col),
  }
  if (region.left===region.right && !single) {
    const adjacent = (col:number)=>{
      for (let row=region.top;row<=region.bottom;row++) if (sheet.cells[address({row,col})]?.raw) return true
      return false
    }
    while (region.left>1 && adjacent(region.left-1)) region.left--
    while (region.right<end.col && adjacent(region.right+1)) region.right++
  }
  const first = calc.value(address({row:region.top,col}))
  const header = (single || full || area.top===1) && typeof first==='string' && first!==''
  return { region,header }
}

export function sortData(s:Sheet,area:Rect,keys:SortKey[],calc:Calculator,header:boolean,visible?:Set<number>) {
  if (!keys.length || keys.some(k=>k.col<area.left || k.col>area.right || Math.abs(k.direction)!==1))
    throw Error('请选择排序区域中的列')
  if (new Set(keys.map(k=>k.col)).size!==keys.length) throw Error('每列只能选择一次')
  const region = {...area,top:area.top+Number(header)}
  if (s.merges.some(m=>intersects(m,region))) throw Error('请先拆分排序范围内的合并单元格')
  const positions:number[] = []
  for (let row=region.top;row<=region.bottom;row++) if (!visible || visible.has(row)) positions.push(row)
  if (positions.length<2) throw Error('请至少选择两行可排序的数据')
  const compare = new Intl.Collator('zh-CN',{ numeric:true,sensitivity:'base' })
  const rows = positions.map(row=>({row,values:keys.map(({col})=>calc.value(address({row,col})))}))
  rows.sort((a,b)=>{
    for (const [i,{direction}] of keys.entries()) {
      const left = a.values[i], right = b.values[i]
      if (left===right) continue
      if (left==='' || right==='') return left==='' ? 1 : -1
      const diff = typeof left==='number' && typeof right==='number' ? left-right : compare.compare(String(left),String(right))
      if (diff) return direction * diff
    }
    return 0
  })
  const destinations = new Map(rows.map(({row},i)=>[row,positions[i]]))
  const cells:Record<string,Cell> = {}
  for (const [key,cell] of Object.entries(s.cells)) {
    const p = parse(key)
    const row = destinations.get(p.row)
    if (row==null || row===p.row || !contains(region,p)) { cells[key]=cell; continue }
    const next = { ...cell }
    if (cell.raw.startsWith('=') && cell.number!=='@') {
      next.raw = relocate(cell.raw,row-p.row,0)
      delete next.cached
    }
    cells[address({row,col:p.col})] = next
  }
  s.cells = cells
}

export function sortRows(sheet:Sheet,area:Rect,col:number,calc:Calculator,direction:number,visible?:Set<number>) {
  const {region,header} = sortScope(sheet,area,col,calc)
  sortData(sheet,region,[{col,direction}],calc,header,visible)
}
