import type { JSONContent } from '@tiptap/core'
import { toRaw } from 'vue'
import { dayKey } from '../../packages/shared/model.ts'
import { label, otherFolder, plain, type Folder, type Note } from './book.ts'
import { countCharacters } from './statistics.ts'

type Memory = { id: string; date: string; title: string; tag: string; image?: string; text?: string }

export function annualReview(notes: Note[], year: number, folders?: Map<string, Folder>) {
  const cards: Memory[] = []
  const days = new Set<string>()
  let count = 0, photos = 0, characters = 0, lastYear = new Date().getFullYear()
  for (const note of notes) {
    if (note.deleted) continue
    const date = note.day ?? dayKey(new Date(note.changed))
    const recordedYear = Number(date.slice(0, 4))
    lastYear = Math.max(lastYear, recordedYear)
    if (recordedYear !== year) continue
    count++
    days.add(date)
    const base = { id: note.id, date, title: label(note), tag: note.day ? '每日笔记' : folders?.get(note.folder)?.name ?? otherFolder.name }
    const excerpts: string[] = []
    function photo(image: string) {
      cards.push({ ...base, image })
      photos++
    }
    function visit(block: JSONContent) {
      if (block.type === 'photo' && block.attrs?.src) photo(block.attrs.src)
      if (block.text) characters += countCharacters(block.text)
      if (excerpts.length < 3 && (block.type === 'paragraph' || block.type === 'codeBlock')) {
        const text = plain(block).trim()
        if (text) excerpts.push(text.slice(0, 100))
      }
      block.content?.forEach(visit)
    }
    if (note.cover) photo(note.cover)
    // The editor replaces the JSON snapshot on edit. Track that replacement, not every text node.
    visit(toRaw(note.body))
    cards.push({ ...base, text: excerpts.shift() })
    for (const text of excerpts) cards.push({ ...base, title: '', text })
  }
  cards.sort((a, b) => b.date.localeCompare(a.date))
  return { cards, totals: [count, photos, characters, days.size], lastYear }
}

// Keep two extra rows on either side for rotated corners and fast scrolling.
export function wallGrid(count: number, width: number, height: number) {
  const available = Math.max(1, width - 32)
  const cols = Math.max(1, Math.min(count, Math.floor(available / 136)))
  const step = Math.min(188, available / cols)
  const rows = Math.ceil(count / cols)
  const top = Math.max(13, (height - rows * step) / 2)
  const fullHeight = Math.max(height, rows * step + 26)
  function rowAt(offset: number) {
    return Math.max(0, Math.floor((Math.min(offset, fullHeight - height) - top) / step))
  }
  function range(row: number) {
    const start = Math.max(0, row - 2) * cols
    const end = Math.min(count, (row + Math.ceil(height / step) + 3) * cols)
    return { start, end }
  }
  return { cols, step, top, fullHeight, rowAt, range }
}
