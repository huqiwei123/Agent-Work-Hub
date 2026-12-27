import type { JSONContent } from '@tiptap/core'
import { dayKey } from '../../packages/shared/model.ts'
import { label, otherFolder, plain, type Folder, type Note } from './book.ts'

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
      if (block.text) characters += Array.from(block.text.replace(/\s/g, '')).length
      if (excerpts.length < 3 && (block.type === 'paragraph' || block.type === 'codeBlock')) {
        const text = plain(block).trim()
        if (text) excerpts.push(text.slice(0, 100))
      }
      block.content?.forEach(visit)
    }
    if (note.cover) photo(note.cover)
    visit(note.body)
    cards.push({ ...base, text: excerpts.shift() })
    for (const text of excerpts) cards.push({ ...base, title: '', text })
  }
  cards.sort((a, b) => b.date.localeCompare(a.date))
  return { cards, totals: [count, photos, characters, days.size], lastYear }
}
