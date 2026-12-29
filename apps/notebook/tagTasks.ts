import { onScopeDispose, shallowReactive, watchEffect, type Ref } from 'vue'
import type { Book, Note } from './book.ts'
import { generatedTags, tagRequest } from './tagGeneration.ts'

export type TagTask = {
  id: string
  note: Note
  status: '生成中' | '保存中' | '已完成' | '生成失败'
  message: string
  added?: string[]
}

export function useTagTasks(book: Book, busy: Ref<boolean>, save: (note?: Note) => Promise<boolean>) {
  const tasks = shallowReactive(new Map<Note, TagTask>())
  const writable = (note: Note) => !note.deleted && !note.readOnly && book.notes.includes(note)

  function dismiss(note: Note) {
    const task = tasks.get(note)
    tasks.delete(note)
    if (task?.status === '生成中') void window.awh.builtin('notebookAI', { cancel: task.id }).catch(() => {})
  }
  watchEffect(() => {
    for (const { note } of tasks.values()) if (!writable(note)) dismiss(note)
  })
  onScopeDispose(() => tasks.forEach(({ note }) => dismiss(note)))

  async function generate(note: Note, notes: Note[], names: string[]) {
    const status = tasks.get(note)?.status
    if (status === '生成中' || status === '保存中' || !writable(note)) return
    const id = crypto.randomUUID()
    const { title, body, tags = [] } = note
    const current = () => tasks.get(note)?.id === id && writable(note)
    tasks.set(note, { id, note, status: '生成中', message: '' })
    try {
      const raw = await window.awh.builtin('notebookAI', { id, ...tagRequest(note, notes) })
      if (!current()) return
      if (note.title !== title || note.body !== body) throw Error('正文或标题已更改，请重新生成。')
      if (busy.value) throw Error('笔记本正在保存其他更改，请稍后重试。')
      // Keep manual additions and do not restore tags removed during generation.
      const existing = note.tags ?? []
      const added = generatedTags(raw, [...tags, ...existing], names)
      if (added.length) {
        tasks.set(note, { id, note, status: '保存中', message: '' })
        const previous = { tags: note.tags, changed: note.changed, editDays: note.editDays }
        note.tags = [...existing, ...added]
        const applied = note.tags
        if (!await save(note)) {
          if (writable(note) && note.tags === applied) {
            Object.assign(note, previous)
            void save()
          }
          throw Error('标签保存失败，请重试。')
        }
      }
      const message = added.length ? '' : '没有新的标签。'
      if (current()) tasks.set(note, { id, note, status: '已完成', message, added })
    } catch (e) {
      const message = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      if (current()) tasks.set(note, { id, note, status: '生成失败', message })
    }
  }
  return { tasks, generate, dismiss }
}
