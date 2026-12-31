import SSF from 'ssf'
import { address, contains, grow, intersects, literal, points, rect, relocate, valid, write, type Cell, type Point, type Rect, type Sheet } from './grid.ts'
export { sortRows } from './sort.ts'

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
export function autoSum(s:Sheet, area:Rect, value?:(key:string)=>unknown) {
  const {top,left,bottom,right} = area
  const blank = (p:Point)=>!s.cells[address(p)]?.raw
  const numeric = (p:Point) => {
    const key = address(p), c = s.cells[key]
    if (!c?.raw || c.number==='@') return false
    return value ? typeof value(key)==='number' : c.raw.startsWith('=') || typeof literal(c.raw)==='number'
  }
  const sums:{out:Point;first:Point;last:Point}[] = []
  if (top===bottom && left===right && blank({row:top,col:left})) {
    const out = {row:top,col:left}, first = {...out}, last = {...out}
    if (top>1 && numeric({row:top-1,col:left})) {
      last.row--
      while (first.row>1 && numeric({row:first.row-1,col:left})) first.row--
    } else {
      last.col--
      while (first.col>1 && numeric({row:top,col:first.col-1})) first.col--
    }
    if (first.col!==left || first.row!==top) sums.push({out,first,last})
  } else {
    if ((bottom-top+1)*(right-left+1)>100000) throw Error('请一次处理不超过 10 万个单元格')
    let bottomFree = top<bottom, rightFree = left<right
    for (let col=left;col<=right && bottomFree;col++) bottomFree=blank({row:bottom,col})
    for (let row=top;row<=bottom && rightFree;row++) rightFree=blank({row,col:right})
    const endRow = bottom-Number(bottomFree), endCol = right-Number(rightFree)
    // Respect a blank total row or column in the selection, including both at once.
    if (bottomFree || (!rightFree && (top!==bottom || left===right))) {
      for (let col=left;col<=endCol;col++) {
        let row=top
        while (row<=endRow && !numeric({row,col})) row++
        if (row<=endRow) sums.push({out:{row:endRow+1,col},first:{row,col},last:{row:endRow,col}})
      }
    }
    if (rightFree || (top===bottom && left!==right)) {
      for (let row=top;row<=endRow;row++) {
        let col=left
        while (col<=endCol && !numeric({row,col})) col++
        if (col<=endCol) sums.push({out:{row,col:endCol+1},first:{row,col},last:{row,col:endCol}})
      }
    }
    if (rightFree && bottomFree && sums.length)
      sums.push({out:{row:bottom,col:right},first:{row:bottom,col:left},last:{row:bottom,col:endCol}})
  }
  if (!sums.length) throw Error('请选择数值范围，或在相邻空白单元格求和')
  const rows = new Set(s.hiddenRows), cols = new Set(s.hiddenCols)
  for (const {out} of sums) {
    if (!valid(out) || rows.has(out.row) || cols.has(out.col)) throw Error('请在可见区域内预留求和位置')
    if (!blank(out) || s.merges.some(m=>contains(m,out))) throw Error(address(out)+' 已有内容或已合并，请先留空结果单元格')
  }
  for (const {out,first,last} of sums) {
    const key = address(out), format = s.cells[address(first)]?.number
    write(s,out,'=SUM('+address(first)+':'+address(last)+')')
    if (s.cells[key].number==='@') delete s.cells[key].number
    if (!s.cells[key].number && format && format!=='@' && !SSF.is_date(format)) s.cells[key].number=format
  }
  return sums.map(item=>item.out)
}
export function pasteRows(s:Sheet, start:Point, rows:string[][], local?:{ origin:Point; cells:(Cell | undefined)[][] }) {
  const end = {row:start.row+rows.length-1,col:start.col+Math.max(...rows.map(r => r.length))-1}
  grow(s,end)
  if (s.merges.some(m => intersects(m,rect(start,end)))) throw Error('请先拆分粘贴区域内的合并单元格')
  rows.forEach((row,i) => row.forEach((raw,j) => {
    const point = {row:start.row+i,col:start.col+j}
    const from = local?.cells[i]?.[j]
    if (local && from)
      s.cells[address(point)] = translated(from,start.row-local.origin.row,start.col-local.origin.col)
    else if (local) delete s.cells[address(point)]
    else write(s,point,raw)
  }))
  return end
}

function translated(cell:Cell, rows:number, cols:number):Cell {
  if (cell.number === '@' || !cell.raw.startsWith('=')) return { ...cell }
  const { cached, ...attrs } = cell
  return { ...attrs, raw:relocate(cell.raw,rows,cols) }
}

function sequence(cells:(Cell | undefined)[]) {
  if (!cells.every((c):c is Cell => !!c?.raw && !c.raw.startsWith('=') && c.validation?.type !== 'list')) return
  const numeric = cells.every(c=>c.number!=='@' && typeof literal(c.raw)==='number')
  if (numeric) {
    const numbers = cells.map(c=>Number(c.raw))
    const format = cells[0].number
    // One numeric cell is copied, but a single date starts a daily series.
    if (numbers.length===1 && (!format || !SSF.is_date(format))) return
    const step = numbers.length>1 ? numbers[1]-numbers[0] : /[yd]/i.test(format!) ? 1 : 1/24
    if (!numbers.every((n,i)=>Math.abs(n - numbers[0] - step*i)<1e-10)) return
    return (i:number) => String(Number((numbers[0]+step*i).toPrecision(15)))
  }
  // Only advance a shared final number. Retain leading zeros in identifiers.
  const parts = cells.map(c=>/^(.*?)(\d+)([^\d]*)$/.exec(c.raw))
  const first = parts[0]
  if (!first || (!first[1] && !first[3] && parts.length===1) ||
      !parts.every(p=>p && p[1]===first[1] && p[3]===first[3] && p[2].length<=14)) return
  const start = Number(first[2]), step = parts.length>1 ? Number(parts[1]![2])-start : 1
  if (!parts.every((p,i)=>Number(p![2])===start+step*i)) return
  const width = /^0\d/.test(first[2]) ? first[2].length : 0
  return (i:number) => {
    const n = start+step*i
    return first[1]+(n<0 ? '-' : '')+String(Math.abs(n)).padStart(width,'0')+first[3]
  }
}

// A filled line repeats the source pattern, preserving relative and fixed references.
export function fillSeries(s:Sheet, source:Rect, area:Rect, series=true, visible?:Set<number>) {
  if (s.merges.some(m => intersects(m,area))) throw Error('请先拆分填充范围内的合并单元格')
  if (!contains(area,{row:source.top,col:source.left}) || !contains(area,{row:source.bottom,col:source.right}))
    throw Error('填充范围无效')
  const vertical = area.left === source.left && area.right === source.right
  if (!vertical && (area.top !== source.top || area.bottom !== source.bottom)) throw Error('请沿单一方向填充')
  if ((area.bottom-area.top+1)*(area.right-area.left+1) > 100000) throw Error('请一次填充不超过 10 万个单元格')
  grow(s,{row:area.bottom,col:area.right})
  const first = vertical ? area.top : area.left
  const last = vertical ? area.bottom : area.right
  const hidden = new Set(s.hiddenCols)
  const indexes = Array.from({length:last-first+1},(_,i)=>i+first).filter(i => vertical ? !visible || visible.has(i) : !hidden.has(i))
  const ids = indexes.filter(i => i >= (vertical ? source.top : source.left) && i <= (vertical ? source.bottom : source.right))
  if (!ids.length) throw Error('没有可填充的源单元格')
  const start = indexes.indexOf(ids[0])
  const targets:Point[] = []
  for (let line=vertical ? area.left : area.top; line <= (vertical ? area.right : area.bottom); line++) {
    if (vertical ? hidden.has(line) : visible && !visible.has(line)) continue
    const point = (index:number) => vertical ? { row:index,col:line } : { row:line,col:index }
    const cells = ids.map(i=>s.cells[address(point(i))])
    const generate = series && sequence(cells)
    indexes.forEach((index,i) => {
      const offset = i-start
      if (offset >= 0 && offset < ids.length) return
      const id = ((offset % ids.length) + ids.length) % ids.length
      const from = point(ids[id]), to = point(index), key = address(to)
      const cell = cells[id]
      const rule = s.cells[key]?.validation
      if (!cell) delete s.cells[key]
      else if (generate) s.cells[key] = { ...cell, raw:generate(offset) }
      else s.cells[key] = translated(cell,to.row-from.row,to.col-from.col)
      if (rule) (s.cells[key] ??= {raw:''}).validation = rule
      if (s.cells[key]?.validation) targets.push(to)
    })
  }
  return targets
}

export function expandedArea(s:Sheet, a:Point, b:Point) {
  const area = rect(a,b)
  let changed = true
  while (changed) {
    changed = false
    for (const m of s.merges) {
      if (!intersects(m,area)) continue
      if (m.top >= area.top && m.bottom <= area.bottom && m.left >= area.left && m.right <= area.right) continue
      area.top = Math.min(area.top,m.top)
      area.left = Math.min(area.left,m.left)
      area.bottom = Math.max(area.bottom,m.bottom)
      area.right = Math.max(area.right,m.right)
      changed = true
    }
  }
  return area
}

export function extension(source:Rect, target:Point):Rect {
  const horizontal = Math.max(source.left - target.col,target.col - source.right)
  const vertical = Math.max(source.top - target.row,target.row - source.bottom)
  return vertical >= horizontal
    ? { ...source,top:Math.min(target.row,source.top),bottom:Math.max(target.row,source.bottom) }
    : { ...source,left:Math.min(target.col,source.left),right:Math.max(target.col,source.right) }
}

export function cycleReference(text:string, start:number, end:number) {
  if (!text.startsWith('=')) return
  const pattern = /"(?:[^"]|"")*"|(?<![\p{L}\d_.])(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)(?![\p{L}\d_(!])/giu
  let offset = 0
  const value = text.replace(pattern, (token,c,col,r,row,index) => {
    if (!col || (start === end ? start < index || start > index+token.length : end <= index || start >= index+token.length)) return token
    const next = (!c ? '$' : '') + col + (c === r ? '$' : '') + row
    offset += next.length - token.length
    return next
  })
  return value === text ? undefined : { value, caret:end+offset }
}
