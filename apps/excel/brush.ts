import { address, grow, type Cell, type Format, type Rect, type Sheet } from './grid.ts'

function axes(s:Sheet,area:Rect,visible?:Set<number>) {
  const {top,bottom,left,right}=area
  if ((bottom-top+1)*(right-left+1)>100000) throw Error('请一次处理不超过 10 万个单元格。')
  const hidden=new Set(s.hiddenCols)
  const rows=Array.from({length:bottom-top+1},(_,i)=>i+top)
    .filter(r=>visible ? visible.has(r) || r>s.rows : !s.hiddenRows?.includes(r))
  const cols=Array.from({length:right-left+1},(_,i)=>i+left).filter(c=>!hidden.has(c))
  if (!rows.length || !cols.length) throw Error('没有可见的单元格。')
  return {rows,cols}
}
export function sampleFormats(s:Sheet,area:Rect,visible?:Set<number>):Format[][] {
  const {rows,cols}=axes(s,area,visible)
  return rows.map(row=>cols.map(col=>{
    const {raw,cached,note,validation,...style}=s.cells[address({row,col})] ?? {raw:''}
    return style
  }))
}
export function paintFormats(s:Sheet,area:Rect,styles:Format[][],visible?:Set<number>) {
  const width=styles[0].length
  const target=area.top===area.bottom && area.left===area.right ?
    {...area,bottom:area.top+styles.length-1,right:area.left+width-1} : area
  const {rows,cols}=axes(s,target,visible)
  grow(s,{row:target.bottom,col:target.right})
  rows.forEach((row,i)=>cols.forEach((col,j)=>{
    const key=address({row,col}), original=s.cells[key]
    const cell:Cell={raw:original?.raw || '',...styles[i%styles.length][j%width]}
    if (original?.cached!==undefined) cell.cached=original.cached
    if (original?.note) cell.note=original.note
    if (original?.validation) cell.validation=original.validation
    if (!cell.raw && !Object.values(cell).some(Boolean)) delete s.cells[key]
    else s.cells[key]=cell
  }))
}
