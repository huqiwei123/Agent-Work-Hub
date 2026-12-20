import { dayKey, offset } from '../../packages/shared/model.ts'

export type Kind = '支出' | '收入' | '转账'
export type Wallet = { id: string; name: string; color: string; type: string; initial: number; archived: boolean }
export type Category = { id: string; name: string; color: string; type: '收入' | '支出'; icon: string }
export type Split = { category: string; cents: number }
export interface Entry {
  id: string; date: string; kind: Kind; account: string; to: string; cents: number
  splits: Split[]; payee: string; note: string; checked: boolean; toChecked?: boolean; created: number
}
export type Repeat = '每周' | '每月' | '每年'
export type Schedule = { id: string; next: string; period: Repeat; origin: Entry }
export type Budget = { month: string; category: string; cents: number }
export type Book = {
  accounts: Wallet[]; categories: Category[]; entries: Entry[]; budgets: Budget[]; schedules: Schedule[]
  mask: boolean
}
export const paint = ['#14a17d','#4688db','#e8a045','#9672de','#e06878','#26a4bc','#ce6bae','#70869c','#d77c42','#76a849']
export const accountTypes = ['现金', '银行卡', '电子钱包', '信用卡', '其他']
export const kinds: Kind[] = ['支出','收入','转账']
const defaultCategories = {
  '支出': ['餐饮','交通','购物','住房','娱乐','医疗','学习','旅行','人情','其他支出'],
  '收入': ['工资','奖金','兼职','理财','其他收入'],
} as const
export const key = () => crypto.randomUUID() as string
export function initialBook(): Book {
  const categories: Category[] = []
  for (const type of ['支出','收入'] as const) {
    defaultCategories[type].forEach((name, i) => categories.push({ id: key(), name, type, icon: name, color: paint[i] }))
  }
  return {
    accounts: [{ id: key(), name: '现金', type: '现金', color: paint[0], initial: 0, archived: false }],
    categories, entries: [], budgets: [], schedules: [], mask: false,
  }
}
export function newEntry(book: Book, account?: string, date = dayKey(), kind: Kind = '支出'): Entry {
  return {
    id: key(), kind, date, created: Date.now(), payee: '', note: '', checked: false, cents: 0, to: '',
    account: account || book.accounts.find(a => !a.archived)!.id,
    splits: kind === '转账' ? [] : [{ category: book.categories.find(c => c.type === kind)!.id, cents: 0 }],
  }
}
export function validDate(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const d = new Date(day + 'T12:00:00')
  return Number.isFinite(+d) && dayKey(d) === day
}
export function monthOf(d = dayKey()) { return d.slice(0, 7) }
export function shiftMonth(month: string, n: number) {
  const d = new Date(month + '-01T12:00:00')
  d.setMonth(d.getMonth() + n)
  return monthOf(dayKey(d))
}
export const lastDay = (month: string) => offset(shiftMonth(month, 1) + '-01', -1)
export function nextDate(period: Repeat, original: string, previous = original) {
  if (period === '每周') return offset(previous, 7)
  const target = period === '每月' ? shiftMonth(monthOf(previous), 1)
    : String(Number(previous.slice(0,4)) + 1) + original.slice(4,7)
  return target + '-' + String(Math.min(Number(original.slice(-2)), Number(lastDay(target).slice(-2)))).padStart(2,'0')
}
// Convert decimal digits directly. Floating point multiplication would round some cents down.
export function cents(input: string, signed = false) {
  const raw = input.trim().replace(/^[¥￥]\s?/, '')
  const match = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(raw)
  if (!match || (!signed && match[1] === '-')) throw Error('金额格式无效，最多保留两位小数')
  const n = Number(match[2].replaceAll(',','')) * 100 + Number((match[3] || '').padEnd(2,'0'))
  if (!Number.isSafeInteger(n) || n > 99999999999999) throw Error('金额超出范围')
  return match[1] === '-' ? -n : n
}
export function decimal(n: number) {
  return (n < 0 ? '-' : '') + Math.floor(Math.abs(n) / 100) + '.' + String(Math.abs(n) % 100).padStart(2,'0')
}
export function currency(n: number, mask = false) {
  if (mask) return '¥ ••••'
  const [whole, part] = decimal(Math.abs(n)).split('.')
  return (n < 0 ? '−' : '') + '¥' + Number(whole).toLocaleString('zh-CN') + '.' + part
}
export function volume(rows: Entry[], kind: Kind) {
  return rows.reduce((sum, t) => sum + (t.kind === kind ? t.cents : 0), 0)
}
export function categorySum(rows: Entry[], category: string) {
  return rows.reduce((sum,t) => sum + t.splits.reduce((n,s) => n + (s.category === category ? s.cents : 0), 0), 0)
}
export function changeIn(t: Entry, wallet: string) {
  if (t.account === wallet) return t.kind === '收入' ? t.cents : -t.cents
  return t.kind === '转账' && t.to === wallet ? t.cents : 0
}
export function balance(book: Book, account: Wallet, through = dayKey()) {
  return book.entries.reduce((total, t) => t.date > through ? total : total + changeIn(t, account.id), account.initial)
}
export function isChecked(t: Entry, wallet = '') {
  if (t.kind !== '转账' || t.account === wallet) return t.checked
  const received = t.toChecked ?? t.checked
  return wallet === t.to ? received : received && t.checked
}
export function setChecked(t: Entry, value: boolean, wallet = '') {
  if (t.kind === '转账') {
    t.toChecked = !wallet || wallet === t.to ? value : t.toChecked ?? t.checked
  }
  if (!wallet || wallet === t.account) t.checked = value
}
export function reconcile(book: Book, account: Wallet, end: string, statement: number, selected: Set<string>) {
  const rows = book.entries.filter(t => t.date <= end && changeIn(t, account.id) && (isChecked(t, account.id) || selected.has(t.id)))
  const amount = rows.reduce((sum, t) => sum + changeIn(t, account.id), account.initial)
  if (!validDate(end) || !Number.isSafeInteger(statement) || statement !== amount) throw Error('核对余额与账单不符')
  for (const t of rows) setChecked(t, true, account.id)
}
const validAmount = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 99999999999999
export function validate(book: Book, row: Entry) {
  if (!validDate(row.date) || !kinds.includes(row.kind) || !validAmount(row.cents))
    throw Error('请填写有效的日期和大于零的金额')
  if (!book.accounts.some(w => w.id === row.account)) throw Error('请选择账户')
  if (row.kind === '转账') {
    if (row.to === row.account || !book.accounts.some(w => w.id === row.to) || row.splits.length)
      throw Error('请选择不同的转入账户')
  } else {
    if (row.to || !row.splits.length || row.splits.some(s => !validAmount(s.cents) ||
      !book.categories.some(c => c.id === s.category && c.type === row.kind)))
      throw Error('请填写每项分摊的分类和金额')
    if (row.splits.reduce((sum,s) => sum + s.cents, 0) !== row.cents) throw Error('分摊金额合计应与总金额一致')
  }
}
export function saveEntry(book: Book, row: Entry, repeat?: Repeat) {
  validate(book, row)
  const index = book.entries.findIndex(t => t.id === row.id)
  if (index >= 0) {
    const prev = book.entries[index]
    if (prev.account !== row.account || prev.to !== row.to || prev.cents !== row.cents ||
        prev.date !== row.date || prev.kind !== row.kind) setChecked(row, false)
    book.entries[index] = row
  }
  else {
    book.entries.unshift(row)
    if (repeat) book.schedules.push({ id: key(), next: nextDate(repeat, row.date), period: repeat, origin: { ...row } })
  }
}
export function processSchedule(book: Book, rule: Schedule, skip: boolean) {
  if (!skip) saveEntry(book, { ...rule.origin, id: key(), checked: false, toChecked: false, created: Date.now(), date: rule.next })
  rule.next = nextDate(rule.period, rule.origin.date, rule.next)
}
export function fingerprint(t: Entry) {
  return JSON.stringify([t.date,t.kind,t.cents,t.account,t.to,t.payee.trim(),t.note.trim(),
    t.splits.map(s => [s.category,s.cents]).sort()])
}
export function checkBackup(raw: any): Book {
  const book: Book = raw?.book
  const bad = () => { throw Error('账本备份格式或数据无效') }
  if (raw?.format !== 'awh-ledger-1' || !book || typeof book.mask !== 'boolean') bad()
  for (const rows of [book.accounts, book.categories, book.entries, book.schedules]) {
    if (!Array.isArray(rows) || rows.some(i => !i || typeof i.id !== 'string' || !i.id) ||
      new Set(rows.map(i => i.id)).size !== rows.length) bad()
  }
  const color = (c: string) => /^#[a-f\d]{6}$/i.test(c)
  if (!book.accounts.some(a => !a.archived) || book.accounts.some(a => !Number.isSafeInteger(a.initial) ||
      typeof a.name !== 'string' || !a.name || !color(a.color) || !accountTypes.includes(a.type) || typeof a.archived !== 'boolean')) bad()
  if (!book.categories.some(c => c.type === '收入') || !book.categories.some(c => c.type === '支出') ||
      book.categories.some(c => !color(c.color) || typeof c.name !== 'string' || !c.name ||
        !['支出','收入'].includes(c.type) || typeof c.icon !== 'string')) bad()
  for (const s of book.schedules) if (!validDate(s.next) || !['每年','每月','每周'].includes(s.period)) bad()
  for (const t of [...book.entries, ...book.schedules.map(r => r.origin)]) {
    if (!t || !Array.isArray(t.splits) || !Number.isFinite(t.created) || typeof t.checked !== 'boolean' ||
      (t.toChecked !== undefined && typeof t.toChecked !== 'boolean') ||
      typeof t.payee !== 'string' || typeof t.note !== 'string' || typeof t.to !== 'string') bad()
    validate(book,t)
  }
  if (!Array.isArray(book.budgets) || book.budgets.some(b => !validDate(b.month + '-01') || !validAmount(b.cents) ||
    !book.categories.some(c => c.type === '支出' && c.id === b.category)) ||
    new Set(book.budgets.map(b => b.month + ':' + b.category)).size !== book.budgets.length) bad()
  const { accounts, categories, entries, budgets, schedules, mask } = book
  return { accounts, categories, entries, budgets, schedules, mask }
}
