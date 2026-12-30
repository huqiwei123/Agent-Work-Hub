import Papa from 'papaparse'
import type { Cell as ExcelCell, Color, CellValue } from 'exceljs'
import { archive } from '../../packages/office/archive.ts'
import { address, grow, literal, parse, rect, sheet, used, type Book, type Cell, type Value } from './grid.ts'
import { calculator } from './formulas.ts'

export const blank = (): Book => ({ sheets:[sheet('Sheet1')], active:0 })
const color = (c?: Partial<Color>) => c?.argb && /^[a-f\d]{6,8}$/i.test(c.argb) ? '#' + c.argb.slice(-6) : undefined
const argb = (c:string) => ({ argb:'FF' + c.slice(1).toUpperCase() })
function text(v:CellValue) {
  if (v == null) return ''
  if (v instanceof Date) return String(v.getTime() / 86400000 + 25569)
  if (typeof v === 'object' && 'richText' in v) return v.richText.map(t => t.text).join('')
  if (typeof v === 'object' && 'text' in v) return v.text
  if (typeof v === 'object' && 'error' in v) return v.error
  if (typeof v === 'string' && (typeof literal(v) !== 'string' || /^['=]/.test(v))) return "'" + v
  return String(v)
}
function convert(cell:ExcelCell):Cell {
  const item:Cell = { raw:cell.formula ? '=' + cell.formula : text(cell.value) }
  if (cell.formula && ['string','number','boolean'].includes(typeof cell.result)) item.cached = cell.result as Value
  if (cell.font?.bold) item.bold = true
  if (cell.font?.italic) item.italic = true
  if (cell.font?.underline) item.underline = true
  if (cell.font?.size) item.size = cell.font.size
  if (cell.font?.color) item.color = color(cell.font.color)
  if (cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid') item.fill = color(cell.fill.fgColor)
  if (cell.numFmt && cell.numFmt !== 'General') item.number = cell.numFmt
  if (cell.alignment?.wrapText) item.wrap = true
  const align = cell.alignment?.horizontal
  if (align === 'left' || align === 'center' || align === 'right') item.align = align
  if (cell.border?.bottom?.style || cell.border?.left?.style) item.border = true
  return item
}
export async function openFile(name:string, bytes:Uint8Array):Promise<Book> {
  const result = blank()
  let count = 0
  if (!/\.xlsx$/i.test(name)) {
    const parsed = Papa.parse<string[]>(new TextDecoder().decode(bytes), {
      delimiter:/\.tsv$/i.test(name) ? '\t' : ',', skipEmptyLines:false,
    })
    if (parsed.errors.length) throw Error('无法解析表格，请检查分隔符和引号。')
    const s = result.sheets[0]
    parsed.data.forEach((line,i) => line.forEach((raw,j) => {
      if (!raw) return
      if (++count > 100000) throw Error('表格超过 10 万个非空单元格')
      const pos = {row:i+1,col:j+1}
      grow(s,pos)
      s.cells[address(pos)] = { raw:/^[=']/.test(raw) ? "'" + raw : raw }
    }))
    return result
  }
  archive(bytes,'xl/workbook.xml', () => false)
  const { default:ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(bytes.slice().buffer)
  if (!wb.worksheets.length) throw Error('没有可编辑的工作表')
  result.sheets = wb.worksheets.map(tab => {
    const s = sheet(tab.name)
    s.freeze = tab.views?.some(v => v.state === 'frozen' && v.ySplit === 1)
    for (const [i,c] of (tab.columns ?? []).entries()) if (c.width) s.widths[i+1] = Math.min(600,Math.max(42,Math.round(c.width * 7)))
    tab.eachRow(row => row.eachCell(cell => {
      if (cell.isMerged && cell.master.address !== cell.address) return
      if (++count > 100000) throw Error('工作簿超过 10 万个非空单元格')
      grow(s,parse(cell.address))
      s.cells[cell.address] = convert(cell)
    }))
    for (const m of tab.model.merges ?? []) {
      const [a,b] = m.split(':').map(parse)
      grow(s,b)
      s.merges.push(rect(a,b))
    }
    return s
  })
  return result
}

export async function xlsx(book: Book) {
  const { default:ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.calcProperties.fullCalcOnLoad = true
  const calc = calculator(book)
  for (const [i,s] of book.sheets.entries()) {
    const tab = wb.addWorksheet(s.name)
    if (s.freeze) tab.views = [{state:'frozen',ySplit:1}]
    for (const [col,width] of Object.entries(s.widths)) tab.getColumn(Number(col)).width = width / 7
    for (const [key,cell] of Object.entries(s.cells)) {
      const out = tab.getCell(key)
      const val = calc.value(key,i)
      if (cell.raw.startsWith('=') && cell.number !== '@') {
        const result = typeof val === 'string' && val.startsWith('#') ? cell.cached : val
        out.value = { formula:cell.raw.slice(1), result } as CellValue
      } else if (cell.raw) out.value = val
      out.font = { bold:cell.bold, italic:cell.italic, underline:cell.underline, size:cell.size || 11,
        color:cell.color ? argb(cell.color) : undefined }
      out.alignment = { horizontal:cell.align, wrapText:cell.wrap, vertical:'middle' }
      if (cell.fill) out.fill = { type:'pattern', pattern:'solid', fgColor:argb(cell.fill) }
      if (cell.number) out.numFmt = cell.number
      if (cell.border) {
        const edge = {style:'thin' as const}
        out.border = { left:edge, right:edge, top:edge, bottom:edge }
      }
    }
    for (const m of s.merges) tab.mergeCells(m.top,m.left,m.bottom,m.right)
  }
  return new Uint8Array(await wb.xlsx.writeBuffer())
}
export function csv(book:Book) {
  const { row,col } = used(book.sheets[book.active])
  if (row * col > 1000000) throw Error('请缩小表格范围再导出 CSV')
  const calc = calculator(book)
  const rows = Array.from({ length:row }, (_, r) => Array.from({length:col}, (_, c) => {
    const key = address({row:r+1,col:c+1})
    const value = calc.display(key)
    return typeof calc.value(key) === 'string' && /^[=+@\-\t\r]/.test(value) ? "'" + value : value
  }))
  return '\uFEFF' + Papa.unparse(rows)
}
