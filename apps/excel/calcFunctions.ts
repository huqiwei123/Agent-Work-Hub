import Parser, { type Argument as Arg, type Scalar } from 'fast-formula-parser'
import { parseDate } from './grid.ts'

type Callback = (...args:Arg[]) => Scalar
const err = Parser.FormulaError
const values = (arg?:Arg):Scalar[] => Array.isArray(arg?.value) ? arg.value.flat() : [arg?.value ?? null]
const one = (arg?:Arg) => Array.isArray(arg?.value) ? arg.value[0]?.[0] ?? null : arg?.value ?? null
const text = (v:Scalar) => v==null ? '' : typeof v==='boolean' ? String(v).toUpperCase() : String(v)
const blank = (v:Scalar) => v==null || v===''
const isNum = (v:Scalar):v is number => typeof v==='number' && Number.isFinite(v)

function numeric(v:Scalar):number {
  if (typeof v!=='string') return Number(v)
  const input = v.trim()
  if (!input) return NaN
  const date = parseDate(input)
  if (date) return date.value
  if (!/^[+-]?[¥￥$€£]?(?:\d{1,3}(?:,\d{3})+|\d+|\d*\.\d+)(?:\.\d+)?(?:e[+-]?\d+)?%?$/i.test(input)) return NaN
  return Number(input.replace(/[¥￥$€£,%]/g,''))/(input.endsWith('%') ? 100 : 1)
}

function numberList(args:Arg[]) {
  const numbers:number[]=[]
  for (const arg of args) for (const v of values(arg)) {
    if (v instanceof Error) return v
    if (isNum(v)) numbers.push(v)
    else if (!arg.isCellRef && !arg.isArray && !arg.isRangeRef && v!=null) {
      const n = numeric(v)
      if (!Number.isFinite(n)) return err.VALUE
      numbers.push(n)
    }
  }
  return numbers
}
function extreme(args:Arg[],max:boolean) {
  const nums = numberList(args)
  if (!Array.isArray(nums)) return nums
  return nums.length ? nums.reduce((a,b)=>max ? Math.max(a,b) : Math.min(a,b)) : 0
}
function orderStatistic(list:Arg,k:Arg,large:boolean) {
  const rank = Math.trunc(numeric(one(k)))
  const nums = numberList([list])
  if (!Array.isArray(nums)) return nums
  if (!Number.isFinite(rank) || rank<1 || rank>nums.length) return err.NUM
  return nums.sort((a,b)=>a-b)[large ? nums.length-rank : rank-1]
}

// Excel's glob syntax quotes special characters with ~. A bounded string scan
// avoids interpreting formula input as a regular expression.
function wildcard(pattern:string) {
  const tokens = pattern.toLowerCase().match(/~[?*~]|./gsu) ?? []
  return (value:string)=>{
    const chars = Array.from(value.toLowerCase())
    let i=0,j=0,star=-1,retry=0
    while (i<chars.length) {
      const item=tokens[j]
      if (item==='*') { star=j++; retry=i }
      else if (item==='?' || item && item.at(-1)===chars[i]) { i++;j++ }
      else if (star>=0) { j=star+1; i=++retry }
      else return false
    }
    while (tokens[j]==='*') j++
    return j===tokens.length
  }
}
function compare(a:Scalar,b:Scalar) {
  if (typeof a==='number' && typeof b==='number') return a-b
  const left=text(a).toLowerCase(),right=text(b).toLowerCase()
  return left===right ? 0 : left<right ? -1 : 1
}
function criterion(input:Scalar) {
  const [,op='=',rest=''] = /^(>=|<=|<>|=|>|<)?([\s\S]*)$/.exec(text(input))!
  const matches = /[?*~]/.test(rest) ? wildcard(rest) : null
  const number = numeric(rest)
  return (value:Scalar) => {
    if (matches && (op==='=' || op==='<>')) {
      const found=typeof value==='string' && matches(value)
      return op==='=' ? found : !found
    }
    if (rest==='') return op==='<>' ? !blank(value) : blank(value)
    if (value instanceof Error) return false
    let difference:number
    if (Number.isFinite(number)) {
      if (blank(value)) return op==='<>'
      const n = typeof value==='boolean' ? NaN : numeric(value)
      if (!Number.isFinite(n)) return op==='<>'
      difference = n-number
    } else difference = compare(value,rest)
    switch (op) {
      case '<>': return difference!==0
      case '>': return difference>0
      case '>=': return difference>=0
      case '<': return difference<0
      case '<=': return difference<=0
      default:return difference===0
    }
  }
}
function conditional(kind:'count'|'sum'|'average'|'min'|'max',args:Arg[]) {
  const count = kind==='count'
  const offset = count ? 0 : 1
  if (args.length<offset+2 || (args.length-offset)%2) return err.VALUE
  const source = values(args[0])
  const width = (a:Arg)=>Array.isArray(a?.value) ? a.value[0]?.length : 1
  const conditions = []
  for (let i=offset;i<args.length;i+=2) {
    const range = values(args[i])
    const input = one(args[i+1])
    if (input instanceof Error) return input
    if (range.length!==source.length || width(args[i])!==width(args[0])) return err.VALUE
    conditions.push({range,test:criterion(input)})
  }
  let n=0, total=0
  for (let i=0;i<source.length;i++) {
    if (!conditions.every(({range,test})=>test(range[i]))) continue
    const v=source[i]
    if (count) { n++; continue }
    if (v instanceof Error) return v
    if (!isNum(v)) continue
    if (kind==='min') total=n ? Math.min(total,v) : v
    else if (kind==='max') total=n ? Math.max(total,v) : v
    else total+=v
    n++
  }
  if (count) return n
  if (kind==='average') return n ? total/n : err.DIV0
  return total
}

function matchIndex(needle:Scalar,list:Scalar[],mode:number,reverse:boolean,wild:boolean) {
  const glob = wild && typeof needle==='string' && /[?*~]/.test(needle) ? wildcard(needle) : undefined
  let index=-1
  for (let j=0;j<list.length;j++) {
    const i=reverse ? list.length-j-1 : j
    const item = list[i]
    if (item instanceof Error || typeof item!==typeof needle) continue
    const order = compare(item,needle)
    if (glob ? glob(text(item)) : order===0) return i
    if (mode===0 || (mode<0 ? order>0 : order<0)) continue
    if (index<0 || compare(item,list[index])*mode<0) index=i
  }
  return index
}
const vector = (arg?:Arg) => !Array.isArray(arg?.value) || arg.value.length===1 || arg.value[0]?.length===1

export const localFunctions:Record<string,Callback> = {
  MIN:(...args)=>extreme(args,false),
  MAX:(...args)=>extreme(args,true),
  MEDIAN:(...args)=>{
    const nums=numberList(args)
    if (!Array.isArray(nums)) return nums
    if (!nums.length) return err.NUM
    nums.sort((a,b)=>a-b)
    const mid = Math.floor(nums.length/2)
    return nums.length%2 ? nums[mid] : (nums[mid-1]+nums[mid])/2
  },
  LARGE:(a,k)=>orderStatistic(a,k,true),
  SMALL:(a,k)=>orderStatistic(a,k,false),
  RANK:(a,range,order)=>{
    const n=numeric(one(a)),numbers=values(range).filter(isNum)
    if (!numbers.includes(n)) return err.NA
    return 1+numbers.filter(v=>one(order) ? v<n : v>n).length
  },
  COUNTA:(...args)=>args.reduce((n,arg)=>n+values(arg).filter(v=>v!=null).length,0),
  COUNTBLANK:arg=>values(arg).filter(blank).length,
  COUNTIF:(range,test)=>conditional('count',[range,test]),
  COUNTIFS:(...args)=>conditional('count',args),
  SUMIFS:(...args)=>conditional('sum',args),
  AVERAGEIFS:(...args)=>conditional('average',args),
  MINIFS:(...args)=>conditional('min',args),
  MAXIFS:(...args)=>conditional('max',args),
  MATCH:(lookup,range,match)=>{
    const type=match ? numeric(one(match)) : 1
    if (!vector(range) || ![-1,0,1].includes(type)) return err.NA
    const index=matchIndex(one(lookup),values(range),-type,false,type===0)
    return index<0 ? err.NA : index+1
  },
  XLOOKUP:(lookup,input,output,missing,match,search)=>{
    const range=values(input), results=values(output)
    const type=numeric(one(match)), direction=search ? numeric(one(search)) : 1
    if (range.length!==results.length || !vector(input) || !vector(output) ||
        ![-1,0,1,2].includes(type) || ![-2,-1,1,2].includes(direction)) return err.VALUE
    const index=matchIndex(one(lookup),range,type===2 ? 0 : type,direction<0,type===2)
    return index<0 ? missing ? one(missing) : err.NA : results[index] ?? 0
  },
  UPPER:arg=>{const v=one(arg);return v instanceof Error ? v : text(v).toUpperCase()},
  VALUE:arg=>{
    const value=one(arg)
    if (value instanceof Error) return value
    const n=numeric(value)
    return Number.isFinite(n) ? n : err.VALUE
  },
  SUBSTITUTE:(source,from,to,instance)=>{
    const input=text(one(source)), search=text(one(from)), replacement=text(one(to))
    if (!search) return input
    const target=instance ? Math.trunc(numeric(one(instance))) : 0
    if (instance && (!Number.isFinite(target) || target<1)) return err.VALUE
    let start=0,found=0,result=''
    while (start<input.length) {
      const index=input.indexOf(search,start)
      if (index<0) break
      result+=input.slice(start,index)+(++found===target || !target ? replacement : search)
      if (result.length>32767) return err.VALUE
      start=index+search.length
    }
    result+=input.slice(start)
    return result.length>32767 ? err.VALUE : result
  },
  TEXTJOIN:(delimiter,ignore,...items)=>{
    const sep=text(one(delimiter))
    let result='',n=0
    for (const arg of items) for (const v of values(arg)) {
      if (v instanceof Error) return v
      if (one(ignore) && blank(v)) continue
      result+=(n++ ? sep : '')+text(v)
      if (result.length>32767) return err.VALUE
    }
    return result
  },
}
