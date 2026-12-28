import { initialItems } from '../packages/shared/model.ts'
import { randomUUID } from 'node:crypto'
import type { SyncChoice, SyncConflict } from '../packages/shared/sync.ts'
import { digest } from './githubSync.ts'
import { mergeStory, readerOnDevice } from './syncReader.ts'

const encode = JSON.stringify
function describe(value: any) {
  if (value === undefined) return '已删除'
  if (value?.ciphertext || value?.encrypted) return '加密数据'
  const text = value?.title || value?.name || value?.text || ''
  const body = JSON.stringify(value?.body ?? value, (key, field) =>
    ['bytes', 'image', 'cover', 'avatar', 'ciphertext'].includes(key) ? undefined : field)
  return (text + ' ' + body).trim().slice(0, 230)
}

// A one-way restore deliberately bypasses this projection.
export function onDevice(key: string, value?: string, device?: string) {
  if (!value || !device || value === device || !['app:whiteboard', 'app:reader'].includes(key)) return value
  const source = JSON.parse(value), target = JSON.parse(device)
  if (key === 'app:whiteboard') {
    if (source.boards?.some((board: { id: string }) => board.id === target.current))
      source.current = target.current
    return encode(source)
  }
  if (![source, target].every(v => Array.isArray(v?.feeds) && Array.isArray(v?.items))) return value
  return encode(readerOnDevice(source, target))
}

// Always compare against the last common contents. Clock skew must never decide a winner.
export function mergeRecord(key: string, label: string, base: string | undefined,
  local: string | undefined, remote: string | undefined, conflicts: SyncConflict[],
  choices: Record<string, SyncChoice>, guard = false) {
  if (local === remote) return local
  if (!guard && local && remote) {
    local = onDevice(key, local, remote)
    base = onDevice(key, base, remote)
    if (local === remote) return remote
  }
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
    const values = [...ids].map(id => {
      const prior = old.get(id), left = l.get(id), right = r.get(id)
      const field = path + '/' + id
      if (key === 'app:reader' && left && right) {
        if (encode(left) === encode(prior) || encode(left) === encode(right)) return right
        if (encode(right) === encode(prior)) return left
        if (path === 'items') return mergeStory(field, prior, left, right, choose)
        const feed = { ...right }
        for (const k of ['name', 'group', 'url'])
          feed[k] = choose(field + '/' + k, prior?.[k], left[k], right[k])
        if (left.star || right.star)
          feed.star = choose(field + '/star', !!prior?.star, !!left.star, !!right.star)
        return feed
      }
      return choose(field, prior, left, right, path === 'notes' ? copies : undefined)
    }).filter(Boolean)
    return values.concat(copies)
  }
  if (!guard && (key === 'app:plan' || key === 'app:routine')) {
    const merged = rows('', a, b ?? [], c ?? [])
    return merged.length ? encode(merged) : undefined
  }
  const book = key === 'app:notebook'
  if (!guard && (book || key === 'app:whiteboard' || key === 'app:fitness' || key === 'app:reader') && b && c) {
    const [old, l, r] = book ? [a?.[0], b[0], c[0]] : [a, b, c]
    const result: Record<string, unknown> = {}
    for (const field of new Set([...Object.keys(l), ...Object.keys(r)])) {
      if (field === 'current' && (book || key === 'app:whiteboard')) result[field] = book ? l[field] ?? r[field] : r[field]
      else if (book && field === 'recentIds') result[field] = l[field] ?? r[field]
      else if (['notes', 'folders', 'templates', 'boards', 'feeds', 'items'].includes(field) && Array.isArray(l[field]) && Array.isArray(r[field]))
        result[field] = rows(field, old?.[field], l[field], r[field])
      else if (field === 'plans' && key === 'app:fitness') {
        const dates = new Set([...Object.keys(l.plans), ...Object.keys(r.plans)])
        result[field] = Object.fromEntries([...dates].map(day => [day, choose(day, old?.plans?.[day], l.plans[day], r.plans[day])]))
      } else result[field] = choose(field, old?.[field], l[field], r[field])
    }
    if (key === 'app:whiteboard' && Array.isArray(result.boards)) {
      const boards = result.boards as { id: string }[]
      if (!boards.some(row => row.id === result.current))
        result.current = boards.find(row => row.id === l.current)?.id ?? boards[0]?.id
    }
    return encode(book ? [result] : result)
  }
  const selection = choose('', a, b, c)
  return key.startsWith('image:') ? selection as string | undefined : encode(selection)
}
