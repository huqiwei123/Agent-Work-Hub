import { address, contains, grow, intersects, parse, points, rect, relocate, used, write, type Cell, type Point, type Rect, type Sheet } from './grid.ts'
import type { calculator } from './formulas.ts'

export function toggleMerge(s:Sheet, area:Rect) {
  const hits = s.merges.filter(m => intersects(m,area))
  if (hits.length) {
    s.merges = s.merges.filter(m => !hits.includes(m))
    return
  }
  const range = points(area)
  if (range.length < 2) throw Error('请选择多个单元格')
  if (range.slice(1).some(p => s.cells[address(p)]?.raw)) throw Error('请先移走左上角以外的内容，避免合并时丢失。')
  s.merges.push(area)
}
export function sortRows(s:Sheet, range:Rect, column:number, calc:ReturnType<typeof calculator>, direction:number) {
  const single = range.top === range.bottom && range.left === range.right
  if (single) {
    const header = typeof calc.value(address({row:1,col:column})) === 'string'
    range = { top:header ? 2 : 1, bottom:used(s).row, left:1, right:used(s).col }
  } else if (range.left === range.right) range = { ...range, left:1, right:used(s).col }
  if (s.merges.some(m => intersects(m,range))) throw Error('请先拆分排序范围内的合并单元格')
  if (range.bottom <= range.top) throw Error('请至少选择两行数据')
  const compare = new Intl.Collator('zh-CN',{ numeric:true })
  const rows = Array.from({length:range.bottom-range.top+1}, (_,i) => {
    const row = range.top + i
    return {row, v:calc.value(address({row,col:column}))}
  })
  rows.sort((a,b) => {
    if (a.v === '' || b.v === '') return Number(a.v === '') - Number(b.v === '')
    return direction * (typeof a.v === 'number' && typeof b.v === 'number' ? a.v-b.v : compare.compare(String(a.v),String(b.v)))
  })
  const positions = new Map(rows.map((r,i) => [r.row,i + range.top]))
  const cells: Record<string, Cell> = {}
  for (const [key,c] of Object.entries(s.cells)) {
    const p = parse(key)
    if (!contains(range,p)) cells[key] = c
    else {
      const row = positions.get(p.row)!
      cells[address({row,col:p.col})] = { ...c, raw:relocate(c.raw,row-p.row,0) }
    }
  }
  s.cells = cells
}
export function autoSum(s:Sheet, area:Rect) {
  const a = {row:area.top,col:area.left}
  const b = {row:area.bottom,col:area.right}
  const out = {row:b.row+1,col:b.col}
  if (a.row === b.row && a.col === b.col && !s.cells[address(a)]?.raw) {
    out.row = b.row
    if (a.row > 1 && s.cells[address({row:a.row-1,col:a.col})]?.raw) {
      b.row--
      while (a.row > 1 && s.cells[address({row:a.row-1,col:a.col})]?.raw) a.row--
    } else {
      b.col--
      while (a.col > 1 && s.cells[address({row:a.row,col:a.col-1})]?.raw) a.col--
      if (a.col === out.col) throw Error('请选择数值范围，或在相邻空白单元格求和')
    }
  }
  if (s.cells[address(out)]?.raw || s.merges.some(m => contains(m,out))) throw Error('求和位置已有内容，请先留空结果单元格')
  write(s,out,'=SUM(' + address(a) + ':' + address(b) + ')')
  return out
}
export function pasteRows(s:Sheet, start:Point, rows:string[][], local?:{ origin:Point; cells:(Cell | undefined)[][] }) {
  const end = {row:start.row+rows.length-1,col:start.col+Math.max(...rows.map(r => r.length))-1}
  grow(s,end)
  if (s.merges.some(m => intersects(m,rect(start,end)))) throw Error('请先拆分粘贴区域内的合并单元格')
  rows.forEach((row,i) => row.forEach((raw,j) => {
    const point = {row:start.row+i,col:start.col+j}
    const from = local?.cells[i]?.[j]
    if (local && from)
      s.cells[address(point)] = { ...from, raw:relocate(from.raw,start.row-local.origin.row,start.col-local.origin.col) }
    else write(s,point,raw)
  }))
  return end
}
