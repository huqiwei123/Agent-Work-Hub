import Papa from 'papaparse'
import type { Cell as ExcelCell, Color, CellValue, DataValidation } from 'exceljs'
import { asValidation,fromValidation } from './validation.ts'
import { readConditions,writeConditions } from './conditional.ts'
import { readPrint,writePrint } from './print.ts'
import { workbookBytes } from './workbookBytes.ts'
import { address, grow, literal, maxCols, maxRows, parse, rect, sheet, used, type Book, type Cell, type Value } from './grid.ts'
import { defaults,pixelsPerUnit, setSize } from './dimensions.ts'
import { sides } from './format.ts'
import { calculator } from './formulas.ts'

export const blank = (): Book => ({ sheets:[sheet('Sheet1')], active:0 })
const color = (c?: Partial<Color>) => c?.argb && /^[a-f\d]{6,8}$/i.test(c.argb) ? '#' + c.argb.slice(-6) : undefined
const argb = (c:string) => ({ argb:'FF' + c.slice(1).toUpperCase() })
function text(v:CellValue) {
  if (v == null) return ''
  if (v instanceof Date) return String(v.getTime() / 86400000 + 25569)
  if (typeof v === 'object') {
    if ('richText' in v) v = v.richText.map(t => t.text).join('')
    else if ('text' in v) v = v.text
    else if ('error' in v) return v.error
  }
  // A display string from a link or a rich run must never become a formula.
  if (typeof v === 'string' && (typeof literal(v) !== 'string' || /^['=#]/.test(v))) return "'" + v
  return String(v)
}
function convert(cell:ExcelCell):Cell {
  const item:Cell = { raw:cell.formula ? '=' + cell.formula : text(cell.value) }
  if (cell.formula && ['string','number','boolean'].includes(typeof cell.result)) item.cached = cell.result as Value
  if (cell.font?.bold) item.bold = true
  if (cell.font?.italic) item.italic = true
  if (cell.font?.underline) item.underline = true
  if (cell.font?.strike) item.strike = true
  if (cell.font?.name) item.font = cell.font.name
  if (cell.font?.size) item.size = Math.min(200,cell.font.size)
  if (cell.font?.color) item.color = color(cell.font.color)
  if (cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid') item.fill = color(cell.fill.fgColor)
  if (cell.numFmt && cell.numFmt !== 'General') item.number = cell.numFmt
  if (cell.alignment?.wrapText) item.wrap = true
  const vertical = cell.alignment?.vertical
  if (vertical === 'top' || vertical === 'middle' || vertical === 'bottom') item.vertical = vertical
  const align = cell.alignment?.horizontal
  if (align === 'left' || align === 'center' || align === 'right') item.align = align
  for (const edge of sides) {
    const stroke = cell.border?.[edge]
    if (stroke?.style) {
      item.borders ??= {}
      item.borders[edge] = {style:stroke.style,color:color(stroke.color)}
    }
  }
  const note = typeof cell.note==='string' ? cell.note : cell.note?.texts?.map(t=>t.text).join('')
  if (note) item.note = note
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
  const data=workbookBytes(bytes)
  const { default:ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(data.slice().buffer)
  if (!wb.worksheets.length) throw Error('没有可编辑的工作表')
  result.sheets = wb.worksheets.map(tab => {
    const s = sheet(tab.name)
    if (tab.rowCount > maxRows) throw Error('单张表格最多支持 10,000 行。')
    for (const [i,c] of (tab.columns ?? []).slice(0,maxCols).entries()) if (c.width || c.hidden) {
      if (c.width) setSize(s,'col',i+1,i+1,c.width * pixelsPerUnit.col)
      if (c.hidden) (s.hiddenCols ??= []).push(i+1)
      grow(s,{row:1,col:i+1})
    }
    // A custom height can be the only information in an otherwise empty row.
    tab.eachRow({ includeEmpty:true },row => {
      if (row.height || row.hidden) {
        if (row.height) setSize(s,'row',row.number,row.number,row.height * pixelsPerUnit.row)
        if (row.hidden) (s.hiddenRows ??= []).push(row.number)
        grow(s,{row:row.number,col:1})
      }
      for (const model of row.model?.cells ?? []) {
        const cell = tab.getCell(String(model.address))
        if (cell.isMerged && cell.master.address !== cell.address) continue
        const value = convert(cell)
        if (!value.raw && Object.keys(value).length === 1) continue
        if (++count > 100000) throw Error('工作簿超过 10 万个非空单元格')
        grow(s,parse(cell.address))
        s.cells[cell.address] = value
      }
    })
    // Empty cells that only carry a validation rule are absent from row.model.
    const rules = (tab as {dataValidations?:{model?:Record<string,DataValidation>}}).dataValidations?.model
    for (const [key,data] of Object.entries(rules ?? {})) {
      const rule = fromValidation(data)
      if (!rule || !/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(key)) continue
      const p = parse(key)
      if (p.row>maxRows || p.col>maxCols) continue
      if (!s.cells[key] && ++count>100000) throw Error('工作簿超过 10 万个含内容或格式的单元格')
      grow(s,p)
      const cell = s.cells[key] ??= {raw:''}
      cell.validation=rule
    }
    for (const m of tab.model.merges ?? []) {
      const [a,b] = m.split(':').map(parse)
      grow(s,b)
      s.merges.push(rect(a,b))
    }
    if (s.hiddenRows?.length===s.rows || s.hiddenCols?.length===s.cols)
      grow(s,{row:s.rows+Number(s.hiddenRows?.length===s.rows),col:s.cols+Number(s.hiddenCols?.length===s.cols)})
    const conditional=readConditions(tab)
    if (conditional.length) {
      s.conditional=conditional
      for (const rule of conditional) grow(s,{row:rule.area.bottom,col:rule.area.right})
    }
    const view = tab.views?.find(v => v.state === 'frozen')
    s.print=readPrint(tab)
    if (s.print?.area) grow(s,{row:s.print.area.bottom,col:s.print.area.right})
    if (view?.state === 'frozen') {
      s.freezeRows = Math.max(0,Math.min(s.rows-1,Math.floor(view.ySplit || 0)))
      s.freezeCols = Math.max(0,Math.min(s.cols-1,Math.floor(view.xSplit || 0)))
      s.freeze = s.freezeRows === 1
    }
    return s
  })
  const active = wb.views?.[0]?.activeTab
  if (active != null && result.sheets[active]) result.active = active
  return result
}

export async function xlsx(book: Book) {
  const { default:ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.calcProperties.fullCalcOnLoad = true
  wb.views = [{ x:0, y:0, width:16000, height:9000, firstSheet:0, activeTab:book.active, visibility:'visible' }]
  const calc = calculator(book)
  for (const [i,s] of book.sheets.entries()) {
    const tab = wb.addWorksheet(s.name)
    const ySplit = s.freezeRows ?? (s.freeze ? 1 : 0)
    const xSplit = s.freezeCols ?? 0
    if (xSplit || ySplit) tab.views = [{state:'frozen',xSplit,ySplit}]
    for (const [col,width] of Object.entries(s.widths)) tab.getColumn(Number(col)).width = width / pixelsPerUnit.col
    for (const [row,height] of Object.entries(s.heights ?? {})) tab.getRow(Number(row)).height = height / pixelsPerUnit.row
    for (const row of s.hiddenRows ?? []) tab.getRow(row).hidden = true
    for (const col of s.hiddenCols ?? []) {
      const column = tab.getColumn(col)
      column.width ??= defaults.col/pixelsPerUnit.col
      column.hidden = true
    }
    for (const [key,cell] of Object.entries(s.cells)) {
      const out = tab.getCell(key)
      const val = calc.result(key,i)
      const value = val instanceof Error ? {error:String(val)} : val
      if (cell.raw.startsWith('=') && cell.number !== '@') {
        // Keep imported results for unsupported functions only. Recalculated
        // errors must not silently export an earlier, now incorrect number.
        const result = val instanceof Error && String(val)==='#NAME?' && cell.cached!==undefined ? cell.cached : value
        out.value = { formula:cell.raw.slice(1), result } as CellValue
      } else if (cell.raw) out.value = value as CellValue
      out.font = { bold:cell.bold, italic:cell.italic, underline:cell.underline, strike:cell.strike, name:cell.font, size:cell.size || 11,
        color:cell.color ? argb(cell.color) : undefined }
      out.alignment = { horizontal:cell.align, wrapText:cell.wrap, vertical:cell.vertical ?? 'middle' }
      if (cell.fill) out.fill = { type:'pattern', pattern:'solid', fgColor:argb(cell.fill) }
      if (cell.number) out.numFmt = cell.number
      if (cell.note) out.note = cell.note
      if (cell.validation) out.dataValidation = asValidation(cell.validation)
      if (cell.border) {
        const edge = {style:'thin' as const}
        out.border = { left:edge, right:edge, top:edge, bottom:edge }
      } else if (cell.borders) {
        const border:Partial<import('exceljs').Borders> = {}
        for (const side of sides) {
          const line = cell.borders[side]
          if (line) border[side] = {style:line.style,color:line.color ? argb(line.color) : undefined}
        }
        out.border = border
      }
    }
    for (const m of s.merges) tab.mergeCells(m.top,m.left,m.bottom,m.right)
    writeConditions(tab,s)
    if (s.print) writePrint(tab,s.print)
    // ExcelJS omits rows that contain only a hidden flag from sheetData.
    for (const n of s.hiddenRows ?? []) {
      const row = tab.getRow(n)
      if (!row.hasValues && !row.height) row.height=defaults.row/pixelsPerUnit.row
    }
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
