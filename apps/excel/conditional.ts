import type { CSSProperties } from 'vue'
import type { Worksheet } from 'exceljs'
import { address, contains, intersects, letters, parse, rect, valid, type Point, type Rect, type Sheet, type Value } from './grid.ts'

export const comparisons = {
  greaterThan:'大于',lessThan:'小于',between:'介于',equal:'等于',
  greaterThanOrEqual:'大于或等于',lessThanOrEqual:'小于或等于',
  duplicateValues:'重复值',dataBar:'数据条',colorScale:'双色刻度',
}
export type StyleRule = {
  area:Rect
  kind:keyof typeof comparisons
  fill:string
  color:string
  first?:number
  last?:number
}
export const paints = [
  {name:'浅红底深红字',fill:'#ffc7ce',color:'#9c0006'},
  {name:'浅黄底深黄字',fill:'#ffeb9c',color:'#9c5700'},
  {name:'浅绿底深绿字',fill:'#c6efce',color:'#006100'},
  {name:'浅蓝底深蓝字',fill:'#dbeafe',color:'#1d4ed8'},
]
export const rangeLabel = (a:Rect)=>letters(a.left)+a.top+':'+letters(a.right)+a.bottom
const duplicateKey = (v:Value)=>typeof v+':'+String(v).toLowerCase()
function mix(start:string,end:string,ratio:number) {
  return '#'+[1,3,5].map(i=>{
    const from=parseInt(start.slice(i,i+2),16),to=parseInt(end.slice(i,i+2),16)
    return Math.round(from+(to-from)*ratio).toString(16).padStart(2,'0')
  }).join('')
}
function summary(sheet:Sheet,area:Rect,read:(key:string)=>Value,duplicate:boolean) {
  let min=Infinity,max=-Infinity
  const counts=new Map<string,number>()
  for (const id of Object.keys(sheet.cells)) {
    if (!contains(area,parse(id))) continue
    const v=read(id)
    if (v==='') continue
    if (duplicate) {
      const key=duplicateKey(v)
      counts.set(key,(counts.get(key) ?? 0)+1)
    } else if (typeof v==='number') {
      min=Math.min(min,v)
      max=Math.max(max,v)
    }
  }
  return {min,max,counts}
}

export function conditionalStyles(sheet:Sheet,read:(key:string)=>Value) {
  const cache=new Map<StyleRule,ReturnType<typeof summary>>()
  return (p:Point,v:Value|undefined):CSSProperties|undefined=>{
    if (v==null || v==='' || !sheet.conditional?.length) return
    for (const rule of sheet.conditional) {
      if (!contains(rule.area,p)) continue
      const {kind,color,fill,first=0,last=0}=rule
      if (typeof v!=='number' && kind!=='duplicateValues') continue
      if (kind==='duplicateValues' || kind==='dataBar' || kind==='colorScale') {
        if (!cache.has(rule)) cache.set(rule,summary(sheet,rule.area,read,kind==='duplicateValues'))
        const {counts,min,max}=cache.get(rule)!
        if (kind==='duplicateValues') {
          if ((counts.get(duplicateKey(v)) ?? 0)>1) return {backgroundColor:fill,color}
          continue
        }
        const n=Number(v)
        if (kind==='colorScale') return {backgroundColor:mix(fill,color,min===max ? .5 : (n-min)/(max-min))}
        const low=Math.min(min,0), high=Math.max(max,0), span=high-low
        if (!span || !n) continue
        const start=100*(Math.min(n,0)-low)/span, end=100*(Math.max(n,0)-low)/span
        const bar=(n<0 ? '#d84e51' : color)+'65'
        return {backgroundImage:'linear-gradient(90deg, transparent '+start+'%, '+bar+' '+start+'% '+end+'%, transparent '+end+'%)'}
      }
      if (typeof v!=='number') continue
      if ((kind==='greaterThan' && v>first) || (kind==='lessThan' && v<first) || (kind==='equal' && v===first) ||
          (kind==='greaterThanOrEqual' && v>=first) || (kind==='lessThanOrEqual' && v<=first) ||
          (kind==='between' && v>=first && v<=last)) return {backgroundColor:fill,color}
    }
  }
}

export function clearConditions(rules:StyleRule[],cut:Rect) {
  return rules.flatMap(rule=>{
    const a=rule.area
    if (!intersects(a,cut)) return [rule]
    const top=Math.max(a.top,cut.top),bottom=Math.min(a.bottom,cut.bottom)
    const rest:Rect[]=[]
    if (a.top<top) rest.push({...a,bottom:top-1})
    if (a.bottom>bottom) rest.push({...a,top:bottom+1})
    if (a.left<cut.left) rest.push({top,bottom,left:a.left,right:cut.left-1})
    if (a.right>cut.right) rest.push({top,bottom,left:cut.right+1,right:a.right})
    return rest.map(area=>({...rule,area}))
  })
}

const rgb=(argb?:string)=>argb && /^[a-f\d]{8}$/i.test(argb) ? '#'+argb.slice(2).toLowerCase() : undefined
const argb=(color:string)=>({argb:'FF'+color.slice(1).toUpperCase()})
type NativeRule = {
  type:string; operator?:string; formulae?:(number|string)[]; priority?:number
  color?:{argb?:string}|{argb?:string}[]
  style?:{font?:{color?:{argb?:string}};fill?:{fgColor?:{argb?:string};bgColor?:{argb?:string}}}
}
type NativeGroup = {ref:string;rules:NativeRule[]}
export function readConditions(tab:Worksheet) {
  const native = (tab as Worksheet & {conditionalFormattings?:NativeGroup[]}).conditionalFormattings ?? []
  const rules:{rule:StyleRule;priority:number}[] = []
  for (const group of native) for (const ref of group.ref.split(/\s+/)) {
    if (!/^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(:\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?$/.test(ref)) continue
    const [a,b]=ref.replaceAll('$','').split(':').map(parse)
    if (!valid(a) || b && !valid(b)) continue
    const area=rect(a,b ?? a)
    for (const r of group.rules) {
      if (rules.length>=128) break
      const priority = r.priority ?? 1
      const fill=rgb(r.style?.fill?.fgColor?.argb) || rgb(r.style?.fill?.bgColor?.argb) || paints[0].fill
      const color=rgb(r.style?.font?.color?.argb) || paints[0].color
      if (r.type==='cellIs' && r.operator && Object.hasOwn(comparisons,r.operator)) {
        const [first,last]=r.formulae?.map(Number) ?? []
        if (!Number.isFinite(first) || (r.operator==='between' && !Number.isFinite(last))) continue
        rules.push({priority,rule:{kind:r.operator as StyleRule['kind'],area,first,last,fill,color}})
      } else if (r.type==='dataBar' && r.color && !Array.isArray(r.color)) {
        rules.push({priority,rule:{kind:'dataBar',area,fill:'#ffffff',color:rgb(r.color.argb) || '#427ed7'}})
      } else if (r.type==='colorScale' && Array.isArray(r.color) && r.color.length===2) {
        rules.push({priority,rule:{kind:'colorScale',area,fill:rgb(r.color[0].argb) || '#ffffff',color:rgb(r.color[1].argb) || '#6cbf90'}})
      } else if (r.type==='duplicateValues' || r.type==='expression' && r.formulae?.[0]===duplicateExpression(area)) {
        rules.push({priority,rule:{kind:'duplicateValues',area,fill,color}})
      }
    }
  }
  return rules.sort((a,b)=>a.priority-b.priority).map(entry=>entry.rule)
}
function duplicateExpression(a:Rect) {
  const from=address({col:a.left,row:a.top})
  const block='$'+letters(a.left)+'$'+a.top+':$'+letters(a.right)+'$'+a.bottom
  return 'AND('+from+'<>"",COUNTIF('+block+','+from+')>1)'
}
export function writeConditions(tab:Worksheet,s:Sheet) {
  for (const [i,rule] of (s.conditional ?? []).entries()) {
    const {area,kind,color,fill,first,last}=rule
    const priority=i+1, ref=rangeLabel(area)
    if (kind==='dataBar' || kind==='colorScale') {
      const cfvo=[{type:'min' as const},{type:'max' as const}]
      // The writer consumes dataBar.color even though ExcelJS omits it from DataBarRuleType.
      const native = kind==='colorScale'
        ? {type:kind,priority,cfvo,color:[argb(fill),argb(color)]}
        : {type:kind,priority,cfvo,color:argb(color)}
      tab.addConditionalFormatting({ref,rules:[native]})
    } else {
      const style={font:{color:argb(color)},fill:{type:'pattern' as const,pattern:'solid' as const,fgColor:argb(fill),bgColor:argb(fill)}}
      // The OOXML operators greaterThanOrEqual and lessThanOrEqual are round-tripped by the writer.
      const native = kind==='duplicateValues'
        ? {type:'expression',priority,formulae:[duplicateExpression(area)],style}
        : {type:'cellIs',priority,operator:kind,formulae:kind==='between' ? [first!,last!] : [first!],style}
      tab.addConditionalFormatting({ref,rules:[native as import('exceljs').ConditionalFormattingRule]})
    }
  }
}
