import { initialItems } from '../packages/shared/model.ts'
import { randomUUID } from 'node:crypto'
import type { SyncChoice, SyncConflict } from '../packages/shared/sync.ts'
import { digest } from './githubSync.ts'

const encode = JSON.stringify
function describe(value: any) {
  if (value === undefined) return '已删除'
  if (value?.ciphertext || value?.encrypted) return '加密数据'
  const text = value?.title || value?.name || value?.text || ''
  const body = JSON.stringify(value?.body ?? value, (key, field) =>
    ['bytes', 'image', 'cover', 'avatar', 'ciphertext'].includes(key) ? undefined : field)
  return (text + ' ' + body).trim().slice(0, 230)
}

// Always compare against the last common contents. Clock skew must never decide a winner.
export function mergeRecord(key: string, label: string, base: string | undefined,
  local: string | undefined, remote: string | undefined, conflicts: SyncConflict[],
  choices: Record<string, SyncChoice>, guard = false) {
  if (local === remote) return local
  if (!guard && base && key.startsWith('app:')) {
    const entries = (text?: string) => {
      if (!text) return []
      const value = JSON.parse(text)
      const rows = key === 'app:notebook' ? value[0]?.notes : value.boards ?? value.items ?? value
      return Array.isArray(rows) ? rows.filter(item => item?.id && !item.deleted) : []
    }
    const before = entries(base)
    guard = before.length >= 10 && [local, remote].some(text => {
      const remaining = new Set(entries(text).map(item => item.id))
      return before.filter(item => !remaining.has(item.id)).length >= Math.max(10, before.length / 2)
    })
  }
  if (!guard && remote === base) return local
  if (!guard && local === base) return remote
  const parse = (s?: string) => s === undefined ? undefined
    : key.startsWith('image:') ? s : JSON.parse(s)
  const a = parse(base), b = parse(local), c = parse(remote)
  if (!base && key === 'app:plan' && Array.isArray(b) && b.length &&
      encode(b) === encode(initialItems('plan', b[0].date))) return remote
  function choose(path: string, before: any, left: any, right: any, duplicates?: any[]): any {
    if (encode(left) === encode(right)) return left
    if (!guard && encode(left) === encode(before)) return right
    if (!guard && encode(right) === encode(before)) return left
    const id = digest(encode([key, path, before, left, right]))
    if (choices[id] === 'local') return left
    if (choices[id] === 'remote') return right
    const duplicate = !!duplicates && !!left && !!right
    if (duplicate && choices[id] === 'both') {
      duplicates!.push({ ...right, id: randomUUID(), title: right.title + '（远端副本）', day: undefined })
      return left
    }
    conflicts.push({ id, label: label + (path ? ' · ' + (left?.title || right?.title || path) : ''),
      local: describe(left), remote: describe(right), duplicate })
    return left
  }
  function rows(path: string, before: any[] = [], left: any[], right: any[]) {
    const map = (items: any[]) => new Map(items.map(row => [row.id, row]))
    const old = map(before), l = map(left), r = map(right)
    if ([before, left, right].some(list => list.some(v => !v?.id) || map(list).size !== list.length))
      return choose(path, before, left, right)
    const order = (m: Map<string, any>) => [...m.keys()]
    const ids = encode(order(l)) === encode(order(old)) ? new Set([...r.keys(), ...l.keys()]) : new Set([...l.keys(), ...r.keys()])
    const copies: any[] = []
    const values = [...ids].map(id => choose(path + '/' + id, old.get(id), l.get(id), r.get(id),
      path === 'notes' ? copies : undefined)).filter(Boolean)
    return values.concat(copies)
  }
  if (!guard && (key === 'app:plan' || key === 'app:routine')) {
    const merged = rows('', a, b ?? [], c ?? [])
    return merged.length ? encode(merged) : undefined
  }
  const book = key === 'app:notebook'
  if (!guard && (book || key === 'app:whiteboard' || key === 'app:fitness') && b && c) {
    const [old, l, r] = book ? [a?.[0], b[0], c[0]] : [a, b, c]
    const result: Record<string, unknown> = {}
    for (const field of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (field === 'current' && book) result[field] = l[field] ?? r[field]
      else if (['notes', 'folders', 'boards'].includes(field) && Array.isArray(l[field]) && Array.isArray(r[field]))
        result[field] = rows(field, old?.[field], l[field], r[field])
      else if (field === 'plans' && key === 'app:fitness') {
        const dates = new Set([...Object.keys(l.plans), ...Object.keys(r.plans)])
        result[field] = Object.fromEntries([...dates].map(day => [day, choose(day, old?.plans?.[day], l.plans[day], r.plans[day])]))
      } else result[field] = choose(field, old?.[field], l[field], r[field])
    }
    return encode(book ? [result] : result)
  }
  const selection = choose('', a, b, c)
  return key.startsWith('image:') ? selection as string | undefined : encode(selection)
}
