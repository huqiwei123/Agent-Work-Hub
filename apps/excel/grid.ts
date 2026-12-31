import type { BorderStyle } from 'exceljs'
import type { Rule } from './validation.ts'
import type { StyleRule } from './conditional.ts'
import type { PrintOptions } from './print.ts'

export type Point = { row: number; col: number }
export type Rect = { top: number; left: number; bottom: number; right: number }
export type Edge = 'top'|'right'|'bottom'|'left'
export type Stroke = { style:BorderStyle; color?:string }
export type Format = {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; font?:string; size?: number; color?: string; fill?: string
  vertical?: 'top' | 'middle' | 'bottom'
  align?: 'left' | 'center' | 'right'; border?: boolean; borders?:Partial<Record<Edge,Stroke>>; number?: string; wrap?: boolean
}
export type Value = string | number | boolean
export type Cell = Format & { raw: string; cached?: Value; note?:string; validation?:Rule }
export type Sheet = {
  name: string; cells: Record<string, Cell>; widths: Record<number,number>
  heights?: Record<number,number>
  hiddenRows?: number[]; hiddenCols?: number[]
  conditional?:StyleRule[]
  print?:PrintOptions
  merges: Rect[]; rows: number; cols: number; freeze?: boolean; freezeCols?: number; freezeRows?: number
}
export type Book = { sheets: Sheet[]; active: number }
export const maxRows = 10000
export const maxCols = 256
export function sheet(name: string): Sheet {
  return { name, cells:{}, widths:{}, heights:{}, merges:[], rows:100, cols:26 }
}
export function letters(col: number): string {
  return (col > 26 ? letters(Math.floor((col - 1) / 26)) : '') + String.fromCharCode(65 + (col - 1) % 26)
}
export function address(p: Point) { return letters(p.col) + p.row }
export function parse(label: string) {
  const m = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(label.toUpperCase())
  if (!m) throw Error('单元格地址无效')
  let col = 0
  for (const c of m[1]) col = col * 26 + c.charCodeAt(0) - 64
  return { col, row:Number(m[2]) }
}
export function valid(p: Point) {
  return p.row > 0 && p.row <= maxRows && p.col > 0 && p.col <= maxCols
}
export function rect(a: Point, b: Point): Rect {
  return { top:Math.min(a.row,b.row), bottom:Math.max(a.row,b.row), left:Math.min(a.col,b.col), right:Math.max(a.col,b.col) }
}
export function contains(r: Rect, p: Point) {
  return p.row >= r.top && p.row <= r.bottom && p.col >= r.left && p.col <= r.right
}
export function intersects(a: Rect, b: Rect) {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
}
export function points(area: Rect) {
  if ((area.bottom - area.top + 1) * (area.right - area.left + 1) > 100000)
    throw Error('请一次处理不超过 10 万个单元格')
  const out: Point[] = []
  for (let row = area.top; row <= area.bottom; row++)
    for (let col = area.left; col <= area.right; col++) out.push({ row, col })
  return out
}
export function used(s: Sheet) {
  let row = 1, col = 1
  for (const key of Object.keys(s.cells)) {
    const p = parse(key)
    row = Math.max(row,p.row)
    col = Math.max(col,p.col)
  }
  for (const m of s.merges) { row = Math.max(row,m.bottom); col = Math.max(col,m.right) }
  return { row, col }
}
export function grow(s: Sheet, p: Point) {
  if (!valid(p)) throw Error('单张表格支持 10,000 行、256 列。')
  s.rows = Math.max(s.rows,p.row)
  s.cols = Math.max(s.cols,p.col)
}
export function literal(raw: string): Value {
  if (raw.startsWith("'")) return raw.slice(1)
  if (/^(true|false)$/i.test(raw)) return raw.toLowerCase() === 'true'
  // Long integer identifiers must stay exact. A time or percentage can legitimately
  // need more than 15 decimal places in its stored, unformatted numeric value.
  if (/^[+-]?(?:0|[1-9]\d*|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(raw) &&
      !/^[+-]?\d{16,}$/.test(raw) && Number.isFinite(Number(raw))) return Number(raw)
  return raw
}
export function write(s: Sheet, p: Point, raw: string) {
  grow(s,p)
  const key = address(p)
  const cell = s.cells[key] ?? { raw:'' }
  cell.raw = raw
  delete cell.cached
  const list = cell.validation?.type==='list'
  if (list && /^['=]/.test(raw) && cell.validation?.type==='list' && cell.validation.items.includes(raw))
    cell.raw = "'"+raw
  if (cell.number !== '@' && !list) {
    const date = parseDate(raw)
    if (date) {
      cell.raw = String(date.value)
      cell.number = date.format
    }
  }
  if (cell.number !== '@' && !list && /^-?(?:\d+\.?\d*|\.\d+)%$/.test(raw)) {
    cell.raw = String(Number(raw.slice(0,-1)) / 100)
    cell.number = '0.00%'
  }
  if (!cell.raw && Object.keys(cell).length === 1) delete s.cells[key]
  else s.cells[key] = cell
}

export function parseDate(raw:string) {
  const m = /^(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]|$))?(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw)
  if (!m || !raw) return
  const [year,month,day,hour,minute,second] = m.slice(1).map(part=>Number(part ?? 0))
  if (hour>23 || minute>59 || second>59) return
  let value = (hour*3600+minute*60+second)/86400
  let format = m[4] ? (m[6] ? 'hh:mm:ss' : 'hh:mm') : ''
  if (m[1]) {
    if (year<1900 || year>9999) return
    const time = new Date(Date.UTC(year,month-1,day))
    if (time.getUTCFullYear()!==year || time.getUTCMonth()!==month-1 || time.getUTCDate()!==day) return
    value += time.getTime()/86400000+25569
    if (value<61) value--
    format = 'yyyy-mm-dd' + (format ? ' '+format : '')
  }
  return {value,format}
}

// Tokenize strings and sheet qualifiers before changing A1 references.
const references = /"(?:[^"]|"")*"|(?<![\p{L}\d_.])(?:(\x27(?:[^\x27]|\x27\x27)+\x27|[\p{L}\d_.]+)!)?(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)(?![\p{L}\d_(])/giu
function rewrite(raw: string, map: (point:Point, sheet:string, fixedCol:boolean, fixedRow:boolean, other?:Point) => (Point & {qualify?:string}) | undefined) {
  if (!raw.startsWith('=')) return raw
  let previous: {name:string; point:Point; end:number} | undefined
  return raw.replace(references, (token, qualifier, c, col, r, row, offset) => {
    if (!col) return token
    const prior = previous && previous.end === offset - 1 && raw[offset-1] === ':' ? previous : undefined
    const name = qualifier?.replace(/^'|'$/g,'').replaceAll("''","'") ?? prior?.name ?? ''
    const end = offset + token.length
    const after = raw[end] === ':' && /^\$?([a-z]{1,3})\$?([1-9]\d*)/i.exec(raw.slice(end+1))
    const other = after ? parse(after[1]+after[2]) : prior?.point
    const original = parse(col + row)
    previous = { name, point:original, end }
    const point = map({ ...original }, name, !!c, !!r,other)
    if (!point || point.row < 1 || point.col < 1) return '#REF!'
    const sheet = point.qualify && (!prior || qualifier) ? "'" + point.qualify.replaceAll("'","''") + "'" : qualifier
    return (sheet ? sheet + '!' : '') + c + letters(point.col) + r + point.row
  })
}
export function relocate(raw: string, rows: number, cols: number) {
  return rewrite(raw, (p, _, fixedCol, fixedRow) => ({
    row:p.row + (fixedRow ? 0 : rows), col:p.col + (fixedCol ? 0 : cols),
  }))
}
export function changeStructure(book: Book, axis:'row'|'col', index:number, delta:number) {
  const s = book.sheets[book.active]
  const limit = axis === 'row' ? maxRows : maxCols
  if (!Number.isInteger(delta) || !Number.isInteger(index) || !delta || index < 1 || index + Math.abs(delta) - 1 > limit)
    throw Error('超出工作表范围')
  const removed = (n:number) => delta < 0 && n >= index && n < index - delta
  const shift = (p:Point) => {
    if (removed(p[axis])) return
    if (p[axis] >= index) p[axis] += delta
    return p
  }
  const size = axis === 'row' ? 'rows' : 'cols'
  if (delta > 0) s[size] = Math.min(limit,s[size] + delta)
  const cells: Record<string,Cell> = {}
  for (const [key,cell] of Object.entries(s.cells)) {
    const p = shift(parse(key))
    if (p) { grow(s,p); cells[address(p)] = cell }
  }
  s.cells = cells
  const start = axis === 'row' ? 'top' : 'left'
  const end = axis === 'row' ? 'bottom' : 'right'
  function adjust(m:Rect) {
    if (m[start] >= index) m[start] = Math.max(index,m[start] + delta)
    if (m[end] >= index) m[end] = Math.max(index-1,m[end] + delta)
    if (m[start] > m[end]) return false
    grow(s,{row:m.bottom,col:m.right})
    return true
  }
  s.merges = s.merges.filter(m=>adjust(m) && (m.top!==m.bottom || m.left!==m.right))
  if (s.conditional) s.conditional=s.conditional.filter(rule=>adjust(rule.area))
  if (s.print?.area && !adjust(s.print.area)) delete s.print.area
  const dimensions = axis === 'col' ? 'widths' : 'heights'
  const next: Record<number,number> = {}
  for (const [key,value] of Object.entries(s[dimensions] ?? {})) {
    const n = Number(key)
    if (removed(n)) continue
    const dest = n < index ? n : n + delta
    if (dest > limit) throw Error('插入后行高或列宽将超出工作表范围')
    next[dest] = value
  }
  s[dimensions] = next
  const hidden = axis === 'row' ? 'hiddenRows' : 'hiddenCols'
  if (s[hidden]?.length) {
    s[hidden] = s[hidden].filter(n=>!removed(n)).map(n=>n<index ? n : n+delta)
    if (s[hidden].some(n=>n>limit)) throw Error('插入后隐藏区域将超出工作表范围')
    if (s[hidden].length>=s[size]) throw Error('请至少保留一行和一列可见')
  }
  const freeze = axis === 'row' ? 'freezeRows' : 'freezeCols'
  const split = s[freeze] ?? (axis==='row' && s.freeze ? 1 : 0)
  if (index<=split) {
    s[freeze] = Math.min(s[size]-1,Math.max(index-1,split+delta))
    if (axis==='row') s.freeze = s[freeze]===1
  }
  for (const tab of book.sheets) for (const cell of Object.values(tab.cells)) {
    if (cell.number === '@' || !cell.raw.startsWith('=')) continue
    cell.raw = rewrite(cell.raw, (p,name,_fixedCol,_fixedRow,edge) => {
      if ((name || tab.name).toLowerCase() !== s.name.toLowerCase()) return p
      // Deleting the first or last row of a range should shrink the range.
      if (removed(p[axis]) && edge) {
        const other = edge[axis]
        if (removed(other)) return
        p[axis] = other < index ? index - 1 : index
        return p
      }
      return shift(p)
    })
  }
}
export function renameReferences(book: Book, name: string, next?:string) {
  for (const tab of book.sheets) for (const cell of Object.values(tab.cells)) {
    if (cell.number === '@' || !cell.raw.startsWith('=')) continue
    cell.raw = cell.raw.replace(references, (token, qualifier) => {
      if (!qualifier || qualifier.replace(/^'|'$/g,'').replaceAll("''","'").toLowerCase() !== name.toLowerCase()) return token
      return next ? "'" + next.replaceAll("'","''") + "'!" + token.slice(qualifier.length + 1) : '#REF!'
    })
  }
}

// Runs after a cut has placed its cells. The formula's original sheet matters
// for unqualified references, including those outside a cross-sheet move.
export function moveReferences(book:Book,from:Sheet,area:Rect,to:Sheet,destination:Rect) {
  const dr = destination.top-area.top, dc = destination.left-area.left
  for (const tab of book.sheets) for (const [key,cell] of Object.entries(tab.cells)) {
    if (cell.number==='@' || !cell.raw.startsWith('=')) continue
    const movedFormula = tab===to && contains(destination,parse(key))
    const sheet = movedFormula ? from : tab
    const raw = rewrite(cell.raw,(p,name,_fixedCol,_fixedRow,other)=>{
      if ((name || sheet.name).toLowerCase()!==from.name.toLowerCase()) return p
      if (!contains(area,p) || (other && !contains(area,other)))
        return movedFormula && !name && from!==to ? {...p,qualify:from.name} : p
      return {row:p.row+dr,col:p.col+dc,qualify:from!==to && (name || tab!==to) ? to.name : undefined}
    })
    if (raw!==cell.raw) { cell.raw=raw; delete cell.cached }
  }
}
