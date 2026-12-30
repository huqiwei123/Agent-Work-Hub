import Parser from 'fast-formula-parser'
import SSF from 'ssf'
import { address, literal, parse, used, type Book, type Point, type Value } from './grid.ts'

// Resolve dependencies before evaluating a formula. The parser itself is not reentrant.
const dependencies = new Parser.DepParser({})
const functions = new Set(('SUM SUMIF SUMIFS SUMPRODUCT AVERAGE AVERAGEIF AVERAGEIFS COUNT COUNTA COUNTIF COUNTIFS COUNTBLANK MIN MAX MEDIAN LARGE SMALL PRODUCT ROUND ROUNDDOWN ROUNDUP INT ABS MOD SQRT POWER CEILING FLOOR SIGN PI SIN COS TAN LOG LN EXP IF IFS IFERROR AND OR NOT TRUE FALSE ISNUMBER ISTEXT ISBLANK ISERROR VLOOKUP HLOOKUP MATCH INDEX ROW COLUMN ROWS COLUMNS LEFT RIGHT MID LEN TRIM UPPER LOWER CONCAT CONCATENATE TEXT VALUE DATE YEAR MONTH DAY TODAY NOW').split(' '))
type Ref = Point & { sheet: string }
type Range = { sheet: string; from: Point; to: Point }

export function calculator(book: Book) {
  const sheets = new Map(book.sheets.map(s => [s.name.toLowerCase(),s]))
  const bounds = new Map(book.sheets.map(s => [s.name.toLowerCase(),used(s)]))
  const cache = new Map<string, Value>()
  const pending = new Set<string>()
  let budget = 0
  function range(r: Range, visit: (p: Ref) => unknown) {
    const end = bounds.get(r.sheet.toLowerCase())
    if (!end) throw Error('#REF!')
    const row = r.to.row === 1048576 ? Math.max(r.from.row,end.row) : r.to.row
    const col = r.to.col === 16384 ? Math.max(r.from.col,end.col) : r.to.col
    const cells = (row - r.from.row + 1) * (col - r.from.col + 1)
    if (cells > 100000 || (budget += cells) > 500000) throw Error('#NUM!')
    return Array.from({length:row - r.from.row + 1}, (_,i) =>
      Array.from({length:col - r.from.col + 1}, (_,j) => visit({sheet:r.sheet,row:r.from.row+i,col:r.from.col+j})))
  }
  function read(ref:Ref) {
    const result = resolve(ref)
    return typeof result === 'string' ? Parser.FormulaError.errorMap.get(result) ?? (result || null) : result
  }
  let engine: Parser | undefined
  function resolve(ref: Ref): Value {
    const sheet = sheets.get(ref.sheet.toLowerCase())
    if (!sheet) return '#REF!'
    const key = address(ref)
    const cell = sheet.cells[key]
    if (!cell?.raw) return ''
    if (cell.number === '@' && !cell.raw.startsWith("'")) return cell.raw
    if (!cell.raw.startsWith('=')) return literal(cell.raw)
    const id = sheet.name + '!' + key
    if (cache.has(id)) return cache.get(id)!
    if (pending.has(id) || pending.size >= 100) throw Error('#REF!')
    pending.add(id)
    let result: Value
    try {
      const expr = cell.raw.slice(1)
      if (expr.length > 4096) throw Error('#NUM!')
      if (expr.includes('#REF!')) throw Error('#REF!')
      for (const m of expr.matchAll(/"(?:[^"]|"")*"|([\w.]+)\s*\(/g))
        if (m[1] && !functions.has(m[1].toUpperCase())) throw Error('#NAME?')
      for (const dep of dependencies.parse(expr,ref)) {
        if ('from' in dep) range(dep,resolve)
        else resolve(dep)
      }
      engine ??= new Parser({ onCell:read, onRange:r => range(r,read) })
      const v = engine.parse(expr,ref)
      result = typeof v === 'number' ? Number.isFinite(v) ? Number(v.toPrecision(15)) : '#NUM!'
        : typeof v === 'boolean' ? v : String(v ?? '')
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      result = ['#NUM!', '#REF!', '#NAME?'].includes(msg) ? msg : '#VALUE!'
    } finally { pending.delete(id) }
    cache.set(id,result)
    return result
  }
  function value(key:string, index = book.active):Value {
    budget = 0
    return resolve({ ...parse(key), sheet:book.sheets[index].name })
  }
  function display(key:string, index = book.active) {
    const v = value(key,index)
    const fmt = book.sheets[index].cells[key]?.number
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
    if (typeof v === 'number' && fmt) {
      try { return SSF.format(fmt,v) } catch { return String(v) }
    }
    return String(v)
  }
  return { value, display }
}
