export type Point = { row: number; col: number }
export type Rect = { top: number; left: number; bottom: number; right: number }
export type Format = {
  bold?: boolean; italic?: boolean; underline?: boolean; size?: number; color?: string; fill?: string
  align?: 'left' | 'center' | 'right'; border?: boolean; number?: string; wrap?: boolean
}
export type Value = string | number | boolean
export type Cell = Format & { raw: string; cached?: Value }
export type Sheet = {
  name: string; cells: Record<string, Cell>; widths: Record<number,number>
  merges: Rect[]; rows: number; cols: number; freeze?: boolean
}
export type Book = { sheets: Sheet[]; active: number }
export const maxRows = 10000
export const maxCols = 256
export function sheet(name: string): Sheet {
  return { name, cells:{}, widths:{}, merges:[], rows:100, cols:26 }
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
  if (/^[+-]?(?:0|[1-9]\d*|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(raw) &&
      raw.replace(/[^0-9]/g,'').length <= 15 && Number.isFinite(Number(raw))) return Number(raw)
  return raw
}
export function write(s: Sheet, p: Point, raw: string) {
  grow(s,p)
  const key = address(p)
  const cell = s.cells[key] ?? { raw:'' }
  cell.raw = raw
  delete cell.cached
  if (/^-?(?:\d+\.?\d*|\.\d+)%$/.test(raw)) {
    cell.raw = String(Number(raw.slice(0,-1)) / 100)
    cell.number = '0.00%'
  }
  if (!cell.raw && Object.keys(cell).length === 1) delete s.cells[key]
  else s.cells[key] = cell
}

// Tokenize strings and sheet qualifiers before changing A1 references.
const references = /"(?:[^"]|"")*"|(?<![\p{L}\d_.])(?:(\x27(?:[^\x27]|\x27\x27)+\x27|[\p{L}\d_.]+)!)?(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)(?![\p{L}\d_(])/giu
function rewrite(raw: string, map: (point:Point, sheet:string, fixedCol:boolean, fixedRow:boolean) => Point | undefined) {
  if (!raw.startsWith('=')) return raw
  let previous = ''
  return raw.replace(references, (token, qualifier, c, col, r, row, offset) => {
    if (!col) return token
    const name = qualifier?.replace(/^'|'$/g,'').replaceAll("''","'") ?? (raw[offset-1] === ':' ? previous : '')
    previous = name
    const point = map(parse(col + row), name, !!c, !!r)
    return point && point.row > 0 && point.col > 0
      ? (qualifier ? qualifier + '!' : '') + c + letters(point.col) + r + point.row : '#REF!'
  })
}
export function relocate(raw: string, rows: number, cols: number) {
  return rewrite(raw, (p, _, fixedCol, fixedRow) => ({
    row:p.row + (fixedRow ? 0 : rows), col:p.col + (fixedCol ? 0 : cols),
  }))
}
export function changeStructure(book: Book, axis:'row'|'col', index:number, delta:1|-1) {
  const s = book.sheets[book.active]
  const shift = (p:Point) => {
    if (p[axis] === index && delta < 0) return
    if (p[axis] >= index) p[axis] += delta
    return p
  }
  const cells: Record<string,Cell> = {}
  for (const [key,cell] of Object.entries(s.cells)) {
    const p = shift(parse(key))
    if (p) { grow(s,p); cells[address(p)] = cell }
  }
  s.cells = cells
  const start = axis === 'row' ? 'top' : 'left'
  const end = axis === 'row' ? 'bottom' : 'right'
  s.merges = s.merges.filter(m => {
    if (m[start] > index || (delta > 0 && m[start] === index)) m[start] += delta
    if (m[end] >= index) m[end] += delta
    if (m[start] > m[end]) return false
    grow(s,{row:m.bottom,col:m.right})
    return m.top !== m.bottom || m.left !== m.right
  })
  if (axis === 'col') {
    const next: Record<number,number> = {}
    for (const [col,w] of Object.entries(s.widths)) {
      const p = shift({row:1,col:Number(col)})
      if (p && valid(p)) next[p.col] = w
    }
    s.widths = next
  }
  for (const tab of book.sheets) for (const cell of Object.values(tab.cells)) {
    cell.raw = rewrite(cell.raw, (p,name) =>
      (name || tab.name).toLowerCase() === s.name.toLowerCase() ? shift(p) : p)
  }
}
export function renameReferences(book: Book, name: string, next?:string) {
  for (const tab of book.sheets) for (const cell of Object.values(tab.cells)) {
    if (!cell.raw.startsWith('=')) continue
    cell.raw = cell.raw.replace(references, (token, qualifier) => {
      if (!qualifier || qualifier.replace(/^'|'$/g,'').replaceAll("''","'").toLowerCase() !== name.toLowerCase()) return token
      return next ? "'" + next.replaceAll("'","''") + "'!" + token.slice(qualifier.length + 1) : '#REF!'
    })
  }
}
