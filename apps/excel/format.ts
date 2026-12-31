import SSF from 'ssf'
import type { CSSProperties } from 'vue'
import type { Cell, Edge, Format, Point, Rect, Stroke, Value } from './grid.ts'
import { fontName } from './dimensions.ts'

export const fonts = ['Calibri','Arial','微软雅黑','宋体','黑体','楷体','仿宋','Times New Roman','Consolas']
export const formats = [['','常规'],['0','整数'],['#,##0.00','数值'],['0.00%','百分比'],['"¥"#,##0.00','货币'],
  ['yyyy-mm-dd','日期'],['hh:mm','时间'],['0.00E+00','科学记数'],['@','文本']]
export const sides:Edge[] = ['top','right','bottom','left']
export type BorderChoice = { mode:'all'|'outside'|'bottom'|'none'; stroke:Stroke }

export function borderAttrs(choice:BorderChoice,p:Point,a:Rect):Format {
  const { mode,stroke } = choice
  if (mode==='none') return {border:undefined,borders:undefined}
  const borders:Format['borders'] = {}
  if (mode==='all' || mode==='outside' && p.col===a.left) borders.left = stroke
  if (mode==='all' || mode==='outside' && p.col===a.right) borders.right = stroke
  if (mode==='all' || mode==='outside' && p.row===a.top) borders.top = stroke
  if (mode==='all' || mode==='bottom' || p.row===a.bottom) borders.bottom = stroke
  return {border:undefined,borders:Object.keys(borders).length ? borders : undefined}
}

function edgeStyle(stroke:Stroke) {
  const name = stroke.style
  const width = name==='double' || name==='thick' ? 3 : name.startsWith('medium') ? 2 : 1
  const pattern = name==='double' ? 'double' : name==='dotted' || name==='hair' ? 'dotted' : /dash/i.test(name) ? 'dashed' : 'solid'
  return width+'px '+pattern+' '+(stroke.color || '#1e293b')
}
export function formatStyle(c?:Cell):CSSProperties {
  if (!c) return {}
  const style:CSSProperties = {
    backgroundColor:c.fill, color:c.color, fontFamily:c.font ? fontName(c) : undefined,
    fontWeight:c.bold ? 700 : undefined, fontSize:c.size ? c.size+'pt' : undefined,
    fontStyle:c.italic ? 'italic' : undefined,
    textDecoration:[c.underline && 'underline',c.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
    textAlign:c.align, alignItems:c.vertical === 'top' ? 'start' : c.vertical === 'bottom' ? 'end' : undefined,
    border:c.border ? '1px solid #1e293b' : undefined, whiteSpace:c.wrap || /[\n\r]/.test(c.raw) ? 'pre-wrap' : undefined,
  }
  if (c.borders) for (const edge of sides) {
    const line = c.borders[edge]
    if (line) Object.assign(style,{['border-'+edge]:edgeStyle(line)})
  }
  return style
}

export function changeDecimals(code:string|undefined,direction:1|-1) {
  const format = code || '0'
  if (format==='@' || SSF.is_date(format)) return format
  return format.replace(/"[^"]*"|[#,0]+(?:\.[0#]+)?/g,token=>{
    if (token.startsWith('"')) return token
    const [whole,fraction=''] = token.split('.')
    const n = Math.min(15,Math.max(0,fraction.length+direction))
    return whole+(n ? '.'+'0'.repeat(n) : '')
  })
}
export function previewValue(code:string,value:Value) {
  if (code.length>130) throw Error('数字格式过长')
  const text = SSF.format(code || 'General',typeof value==='number' ? value : 1234.56)
  return typeof value==='number' || value==='' ? text : String(value)
}
export function entryText(c?:Cell) {
  if (!c?.raw || c.raw.startsWith('=') || !c.number || !Number.isFinite(Number(c.raw))) return c?.raw ?? ''
  const n = Number(c.raw)
  if (c.number.includes('%') && !c.number.includes('"%"')) return Number((n*100).toPrecision(15))+'%'
  if (SSF.is_date(c.number) && n>=0 && n<2958466) {
    const format = n<1 ? 'hh:mm:ss' : n%1 ? 'yyyy-mm-dd hh:mm:ss' : 'yyyy-mm-dd'
    return SSF.format(format,n)
  }
  return c.raw
}
