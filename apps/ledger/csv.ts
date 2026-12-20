import Papa from 'papaparse'
import { unzipSync } from 'fflate'
import readWorkbook from 'read-excel-file/browser'
import { cents, decimal, fingerprint, newEntry, validate, type Book, type Entry, type Kind } from './book.ts'

export const columns = {
  date: ['日期','交易时间','交易日期','时间','date'],
  kind: ['类型','收/支','收支类型','收支','type'],
  amount: ['金额','金额(元)','金额（元）','交易金额','交易金额(元)','amount'],
  category: ['分类','交易分类','交易类型','category'],
  account: ['账户','支付方式','收/付款方式','account'],
  to: ['转入账户','to'],
  payee: ['商家','交易对方','付款方','payee'],
  note: ['备注','商品','商品说明','说明','note'],
  status: ['交易状态','当前状态','状态','status'],
  checked: ['已核对','checked'],
  toChecked: ['转入已核对'],
  splits: ['分类明细'],
}
type Field = keyof typeof columns
export type Mapping = Record<Field,string>
export type Row = Record<string, string>
export type Review = { index: number; error: string; duplicate: boolean; row?: Entry }

function find(headers: string[], field: Field) {
  for (const name of columns[field]) {
    const col = headers.find(s => s.trim().toLowerCase() === name)
    if (col) return col
  }
  return ''
}
export function parseSheet(raw: string) {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/)
  const index = lines.findIndex(line => {
    const keys = line.replaceAll('"','').split(/[,;\t]/)
    return find(keys,'date') && find(keys,'amount')
  })
  const result = Papa.parse<Row>(lines.slice(Math.max(index,0)).join('\n'), {
    header: true, skipEmptyLines: 'greedy', delimitersToGuess: [',','\t',';'], transformHeader: h => h.trim(),
  })
  const headers = result.meta.fields || []
  if (!result.data.length || headers.length < 2 || result.errors.some(e => e.code === 'MissingQuotes')) throw Error('无法识别表头或数据')
  if (result.data.length > 20000) throw Error('单次最多导入 2 万笔，请分批导入')
  const mapping = Object.fromEntries(Object.keys(columns).map(k => [k, find(headers, k as Field)])) as Mapping
  return { rows: result.data, headers, mapping }
}
export function decodeCsv(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes) }
}
export async function readTables(file: File) {
  if (file.size > 32 * 1024 ** 2) throw Error('文件超过 32 MB，请分批导入')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!/\.xlsx$/i.test(file.name)) return [{ name: file.name, ...parseSheet(decodeCsv(bytes)) }]
  // Inspect directory sizes before decompressing any workbook contents.
  let size = 0
  unzipSync(bytes, { filter(entry) {
    size += entry.originalSize
    if (size > 64 * 1024 ** 2) throw Error('表格解压后超过 64 MB，请按月份拆分')
    return false
  } })
  const sheets = await readWorkbook(bytes, { worker: false })
  const tables = []
  for (const { sheet, data } of sheets) {
    if (data.length < 2 || !data.some(r => r.filter(v => v !== null).length >= 2)) continue
    const values = data.map(row => row.map(v => v instanceof Date ? v.toISOString().slice(0,10) : v ?? ''))
    try { tables.push({ name: sheet, ...parseSheet(Papa.unparse(values)) }) }
    catch (e) {
      if (data.length > 20000) throw e
      // A cover sheet may contain only a title and instructions.
    }
  }
  if (!tables.length) throw Error('没有可导入的工作表')
  return tables
}

function readRow(book: Book, row: Row, map: Mapping, fallback: string) {
  const get = (f: Field) => String(row[map[f]] || '').trim()
  const status = get('status')
  if (/已关闭|交易关闭|失败|撤销|取消|未支付|待付款|待支付|退款中|转账已退还|作废|closed|failed|cancelled/i.test(status))
    throw Error('已跳过 · ' + status)
  const clean = get('date').match(/^(\d{4})[-年./](\d{1,2})[-月./](\d{1,2})(?=日|T|\s|$)/)
  if (!clean) throw Error('日期无效')
  const date = [clean[1],clean[2].padStart(2,'0'),clean[3].padStart(2,'0')].join('-')
  const n = cents(get('amount'), true)
  const type = get('kind').toLowerCase()
  let kind: Kind
  if (!type) kind = n < 0 ? '支出' : '收入'
  else if (['收入','in','income','收'].includes(type)) kind = '收入'
  else if (['支出','out','expense','支'].includes(type)) kind = '支出'
  else if (['转账','transfer'].includes(type)) kind = '转账'
  else throw Error('无法识别收支类型')
  const account = book.accounts.find(a => a.name === get('account'))?.id
  if (kind === '转账' && !account) throw Error('无法匹配转出账户')
  const entry = newEntry(book,account || fallback,date,kind)
  entry.cents = Math.abs(n)
  entry.payee = get('payee').slice(0,100)
  entry.note = get('note').slice(0,1000)
  entry.checked = ['是','true','1'].includes(get('checked'))
  if (kind === '转账') {
    entry.to = book.accounts.find(a => a.name === get('to'))?.id || ''
    if (get('toChecked')) entry.toChecked = ['是','true','1'].includes(get('toChecked'))
  } else {
    const cats = book.categories.filter(c => c.type === kind)
    const parts = get('splits') ? JSON.parse(get('splits')) : [[get('category'),decimal(entry.cents)]]
    if (!Array.isArray(parts)) throw Error('分摊格式错误')
    entry.splits = parts.map(([name,amount]: [string,string]) => {
      const c = cats.find(c => c.name === name)
      if (!c && name) entry.note = [entry.note, name].filter(Boolean).join(' · ')
      return { category: (c || cats.find(i => i.icon === '其他' + kind) || cats[0]).id, cents: cents(String(amount)) }
    })
    if (!account && get('account')) entry.note = [entry.note,get('account')].filter(Boolean).join(' · ')
  }
  validate(book,entry)
  return entry
}
export function preview(book: Book, rows: Row[], mapping: Mapping, fallback: string): Review[] {
  const seen = new Set(book.entries.map(fingerprint))
  return rows.map((raw, i) => {
    try {
      const row = readRow(book,raw,mapping,fallback)
      const key = fingerprint(row)
      const duplicate = seen.has(key)
      seen.add(key)
      return { index: i + 1, row, duplicate, error: '' }
    } catch (e) { return { index: i + 1, duplicate: false, error: (e as Error).message } }
  })
}
export function sheet(book: Book, rows: Entry[]) {
  const wallets = new Map(book.accounts.map(a => [a.id,a.name]))
  const cats = new Map(book.categories.map(c => [c.id,c.name]))
  return '\uFEFF' + Papa.unparse(rows.map(t => ({
    日期: t.date, 类型: t.kind, 金额: decimal(t.cents), 账户: wallets.get(t.account), 转入账户: wallets.get(t.to) || '',
    分类: t.splits.map(s => cats.get(s.category)).join('、'), 商家: t.payee, 备注: t.note, 已核对: t.checked ? '是' : '否',
    转入已核对: t.kind === '转账' ? (t.toChecked ?? t.checked) ? '是' : '否' : '',
    分类明细: t.splits.length > 1 ? JSON.stringify(t.splits.map(s => [cats.get(s.category),decimal(s.cents)])) : '',
  })), { escapeFormulae: true })
}
