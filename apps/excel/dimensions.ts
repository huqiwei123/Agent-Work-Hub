import { address, parse, type Cell, type Rect, type Sheet } from './grid.ts'

export type Axis = 'row' | 'col'
export type Measure = (text:string, cell:Cell) => number
export const defaults = { row:30, col:108 }
export const limits = { row:[8,546], col:[14,1785] } as const
export const header = 29
export const gutter = 51
export const pixelsPerUnit = { row:4/3, col:7 }
export const units = { row:'磅', col:'字符' }

export function clampSize(axis:Axis, value:number) {
  const [min,max] = limits[axis]
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value * 100) / 100)) : defaults[axis]
}
export function toUnits(axis:Axis, pixels:number) {
  return Math.round(pixels / pixelsPerUnit[axis] * 100) / 100
}
export function setSize(s:Sheet, axis:Axis, start:number, end:number, pixels?:number) {
  const table = axis === 'col' ? s.widths : (s.heights ??= {})
  for (let i = start; i <= end; i++) {
    if (pixels === undefined) delete table[i]
    else table[i] = clampSize(axis,pixels)
  }
}

export function fontName(c?:Cell) {
  return c?.font ? '"' + c.font.replace(/["\\\r\n]/g,'') + '", "Microsoft YaHei", sans-serif' : 'Calibri, "Microsoft YaHei", sans-serif'
}

export function createMeasurement():Measure {
  const ctx = document.createElement('canvas').getContext('2d')!
  let previous = ''
  return (text, cell) => {
    const font = (cell.italic ? 'italic ' : '') + (cell.bold ? '700 ' : '') + (cell.size ?? 11) + 'pt ' + fontName(cell)
    if (previous !== font) {
      ctx.font = font
      previous = font
    }
    return ctx.measureText(text).width
  }
}

// The editor uses pre-wrap, so explicit breaks and trailing empty lines count.
function lineCount(text:string, cell:Cell, width:number, measure:Measure) {
  let lines = 0
  for (const part of text.split(/\r\n?|\n/)) {
    lines++
    if (!cell.wrap || !part || measure(part,cell) <= width) continue
    let used = 0
    for (const token of part.match(/[a-zA-Z0-9_]+|./gu) ?? []) {
      const w = measure(token,cell)
      if (w <= width) {
        if (used && used + w > width) { lines++; used = 0 }
        used += w
      } else for (const char of token) {
        const next = measure(char,cell)
        if (used && used + next > width) { lines++; used = 0 }
        used += next
        if (lines > 100) return lines
      }
      if (lines > 100) return lines
    }
  }
  return lines
}
export function columnOffsets(s:Sheet) {
  const offsets = [0,gutter]
  const hidden = new Set(s.hiddenCols)
  for (let col = 1; col <= s.cols; col++)
    offsets.push(offsets[col] + (hidden.has(col) ? 0 : s.widths[col] ?? defaults.col))
  return offsets
}

export function setHidden(s:Sheet,axis:Axis,first:number,last:number,hide:boolean) {
  const key = axis==='row' ? 'hiddenRows' : 'hiddenCols'
  const limit = axis==='row' ? s.rows : s.cols
  const hidden = new Set(s[key])
  if (!hide) {
    // A single header beside a gap reveals the adjacent run of hidden headers.
    if (first===last) {
      while (hidden.has(first-1)) first--
      while (hidden.has(last+1)) last++
    }
    if (first===1 && last===limit) hidden.clear()
  }
  for (let i=first; i<=last; i++) {
    if (hide) hidden.add(i)
    else hidden.delete(i)
  }
  if (hidden.size>=limit) throw Error('请至少保留一行和一列可见')
  if (hidden.size) s[key] = [...hidden].sort((a,b)=>a-b)
  else delete s[key]
}

export function fitColumns(s:Sheet, first:number, last:number, display:(key:string)=>string, measure:Measure) {
  const widths:Record<number,number> = {}
  for (const [key,cell] of Object.entries(s.cells)) {
    if (!cell.raw) continue
    const p = parse(key)
    if (p.col < first || p.col > last || s.merges.some(m => m.top === p.row && m.left === p.col && m.right > m.left)) continue
    for (const line of display(key).split(/\r\n?|\n/))
      widths[p.col] = Math.max(widths[p.col] ?? 0, Math.ceil(measure(line,cell)) + 16)
  }
  for (let col = first; col <= last; col++) setSize(s,'col',col,col,widths[col])
}

export function automaticHeights(s:Sheet, widths:number[], display:(key:string)=>string, measure:Measure) {
  const heights:Record<number,number> = {}
  const merged = new Map(s.merges.map(m => [address({row:m.top,col:m.left}),m]))
  for (const [key,cell] of Object.entries(s.cells)) {
    if (!cell.raw || (!cell.wrap && (cell.size ?? 11) <= 12 && !/[\n\r]/.test(cell.raw))) continue
    const {row,col} = parse(key)
    const m = merged.get(key)
    if (s.heights?.[row] != null || (m && m.bottom !== row)) continue
    if (widths[(m?.right ?? col)+1]===widths[col]) continue
    const available = Math.max(1,widths[(m?.right ?? col)+1] - widths[col] - 14)
    const lines = lineCount(display(key), cell, available, measure)
    const height = Math.ceil(lines * (cell.size ?? 11) * 4/3 * 1.3) + 7
    if (height > (heights[row] ?? defaults.row)) heights[row] = clampSize('row',height)
  }
  return heights
}

// Offsets use worksheet row numbers, including rows hidden by the filter.
// Hidden rows occupy no space. A merged area therefore spans only its visible rows.
export function rowOffsets(s:Sheet, rows:number[], auto:Record<number,number>) {
  const offsets = [0,header]
  let i = 0
  for (let row=1; row <= s.rows; row++) {
    const visible = rows[i] === row
    const size = visible ? (s.heights?.[row] ?? auto[row] ?? defaults.row) : 0
    offsets.push(offsets[row] + size)
    if (visible) i++
  }
  return offsets
}

export function indexAt(offsets:number[], pixel:number) {
  let low = 1, high = offsets.length - 2
  while (low < high) {
    const mid = (low + high) >>> 1
    if (offsets[mid+1] <= pixel) low = mid + 1
    else high = mid
  }
  return low
}

export function visibleIndices(offsets:number[], scroll:number, viewport:number, frozen:number, merges:Rect[], axis:Axis) {
  const first = Math.max(1, indexAt(offsets,scroll) - 1)
  const last = Math.min(offsets.length - 2,indexAt(offsets,scroll + viewport) + 2)
  const visible = new Set<number>()
  for (let i=1; i<=Math.min(frozen,last); i++) if (offsets[i+1] > offsets[i]) visible.add(i)
  for (let i=first; i<=last; i++) if (offsets[i+1] > offsets[i]) visible.add(i)
  for (const m of merges) {
    const start = axis === 'row' ? m.top : m.left
    const end = axis === 'row' ? m.bottom : m.right
    if (start < first && end >= first && offsets[start+1] > offsets[start]) visible.add(start)
  }
  return [...visible].sort((a,b) => a-b)
}
