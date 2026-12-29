import type { JSONContent } from '@tiptap/core'
import { reactive, toRaw } from 'vue'
import { label, plain, tasks, type Note } from './book.ts'

export type TaskStatus = 'todo' | 'done' | 'all'
export const pageSize = 20
type Row = { node: JSONContent; index: number; text: string; key: string }
type Group = { note: Note; rows: Row[] }

// The editor replaces the document on edit. Reuse its task list when only the order or a checkbox changes.
export function createTaskIndex() {
  const cache = new WeakMap<JSONContent, Row[]>()
  return (notes: Note[]) => {
    const groups: Group[] = []
    for (const note of notes) {
      const body = toRaw(note.body)
      let rows = cache.get(body)
      if (!rows) {
        rows = tasks(body).map((node, index) => {
          const text = (node.content?.[0] && plain(node.content[0]).trim()) || '未命名任务'
          return { node: reactive(node), index, text, key: text.toLowerCase() }
        })
        cache.set(body, rows)
      }
      if (rows.length) groups.push({ note, rows })
    }
    return groups
  }
}

export function filterTasks(groups: Group[], status: TaskStatus, keyword: string, folders?: Set<string>) {
  const counts = { todo: 0, done: 0, all: 0 }
  const matches: Group[] = []
  const query = keyword.trim().toLowerCase()
  for (const { note, rows } of groups) {
    if (folders && !folders.has(note.folder)) continue
    const entireNote = !query || label(note).toLowerCase().includes(query)
    const selected = rows.filter(row => {
      if (!entireNote && !row.key.includes(query)) return false
      const state = row.node.attrs?.checked ? 'done' : 'todo'
      counts[state]++
      counts.all++
      return status === 'all' || status === state
    })
    if (selected.length) matches.push({ note, rows: selected })
  }
  return { matches, counts, pages: Math.max(1, Math.ceil(counts[status] / pageSize)) }
}

// A single long checklist must obey the same limit as many short notes.
export function taskPage(matches: Group[], page: number) {
  const groups: Group[] = []
  let skip = (page - 1) * pageSize, remaining = pageSize
  for (const { note, rows } of matches) {
    if (skip >= rows.length) {
      skip -= rows.length
      continue
    }
    const visible = rows.slice(skip, skip + remaining)
    groups.push({ note, rows: visible })
    remaining -= visible.length
    if (!remaining) break
    skip = 0
  }
  return groups
}
