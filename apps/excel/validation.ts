import type { DataValidation } from 'exceljs'
import { address, literal, type Book, type Point, type Value } from './grid.ts'
import { calculator } from './formulas.ts'

type NumberType = 'whole'|'decimal'|'textLength'
export type Rule =
  | { type:'list'; items:string[]; allowBlank:boolean }
  | { type:NumberType; min:number; max:number; allowBlank:boolean }

export function itemList(text:string) {
  return [...new Set(text.split(/[,，\r\n]+/).map(s=>s.trim()).filter(Boolean))]
}
export function ruleError(rule:Rule) {
  if (rule.type==='list') {
    if (!rule.items.length) return '请填写至少一个选项。'
    if (rule.items.some(item=>/["\r\n,]/.test(item))) return '选项不能包含双引号、换行符或英文逗号。'
    if (rule.items.join(',').length>255) return '选项合计不能超过 255 个字符。'
    return ''
  }
  if (!Number.isFinite(rule.min) || !Number.isFinite(rule.max)) return '请填写数字范围。'
  if (rule.min>rule.max) return '最小值不能超过最大值。'
  if (rule.type!=='decimal' && (!Number.isInteger(rule.min) || !Number.isInteger(rule.max))) return '请填写整数。'
  if (rule.type==='textLength' && rule.min<0) return '长度不能为负数。'
  return ''
}
export function fromValidation(data?:DataValidation):Rule|undefined {
  if (!data) return
  const allowBlank=!!data.allowBlank
  const args=data.formulae ?? []
  if (data.type==='list' && typeof args[0]==='string' && /^".*"$/.test(args[0])) {
    const items = args[0].slice(1,-1).split(',')
    return {type:'list',items,allowBlank}
  }
  if (!['whole','decimal','textLength'].includes(data.type) || data.operator && data.operator!=='between') return
  const [min,max]=args
  if (!Number.isFinite(min) || !Number.isFinite(max)) return
  return {type:data.type as NumberType,min:Number(min),max:Number(max),allowBlank}
}
export function asValidation(rule:Rule):DataValidation {
  const base = {allowBlank:rule.allowBlank,showErrorMessage:true,errorStyle:'stop',errorTitle:'值无效',error:requirement(rule)}
  if (rule.type==='list') return {...base,type:'list',formulae:['"'+rule.items.join(',')+'"']}
  return {...base,type:rule.type,operator:'between',formulae:[rule.min,rule.max]}
}
function requirement(rule:Rule) {
  if (rule.type==='list') return '请从下拉列表中选择。'
  if (rule.type==='textLength') return '字符数应为 '+rule.min+' 至 '+rule.max+'。'
  return '请输入 '+rule.min+' 至 '+rule.max+' 之间的'+(rule.type==='whole' ? '整数' : '数字')+'。'
}
export function accepts(rule:Rule,value:Value) {
  if (value==='') return rule.allowBlank
  if (rule.type==='list') return rule.items.some(v=>v.toLowerCase()===String(value).toLowerCase())
  const n = rule.type==='textLength' ? Array.from(String(value)).length : value
  return typeof n==='number' && n>=rule.min && n<=rule.max && (rule.type!=='whole' || Number.isInteger(n))
}

// Run against the tentative workbook, before it replaces the previous snapshot.
export function verifyEntries(book:Book,targets:Point[]) {
  const s = book.sheets[book.active]
  let calc:ReturnType<typeof calculator>|undefined
  for (const p of targets) {
    const key=address(p)
    const cell=s.cells[key]
    if (!cell?.validation) continue
    const value=cell.number==='@' && !cell.raw.startsWith("'") ? cell.raw :
      cell.raw.startsWith('=') ? (calc ??= calculator(book)).value(key) : literal(cell.raw)
    if (!accepts(cell.validation,value)) throw Error(key+' '+requirement(cell.validation))
  }
}
