import type { AppInfo } from './model.ts'
import type { Board } from '../../apps/whiteboard/scene.ts'

export const creativeApps = ['ideas', 'reader', 'whiteboard', 'projects', 'devtools', 'ledger']

export function isCreativeApp(info: AppInfo) {
  return info.builtin && info.enabled && creativeApps.includes(info.id)
}
export function usesImages(info: AppInfo) {
  return info.builtin && info.enabled && ['ideas', 'whiteboard', 'notebook'].includes(info.id)
}
export const mediaPrefix = 'awh://app/media/'
// The notebook also renders whiteboard previews, whose /media/ URLs belong to the whiteboard.
export const noteImagePrefix = 'awh://app/note-image/'
export const mediaKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export function isNoteImage(value: unknown): value is `${typeof noteImagePrefix}${string}` {
  return typeof value === 'string' && value.startsWith(noteImagePrefix) && mediaKey.test(value.slice(noteImagePrefix.length))
}
export type Source = { url: string; text: string }
export type ReaderTranslation = { id: string; title: string; texts: string[] }
export type NotebookOutline = {
  noteId: string
  title: string
  headings: { level: number; text: string }[]
  active: number
}
export type NotebookAnnotations = {
  noteId: string
  title: string
  readOnly?: boolean
  entries: { id: string; text: string; image?: string; comment: string }[]
}
export type ReaderNotes = {
  articleId: string
  title: string
  note: string
  entries: { id: string; text: string; note?: string; translated?: boolean; located: boolean }[]
}
export type BoardReference = Pick<Board, 'id' | 'name'> & { count: number; elements?: Board['elements'] }
export type BuiltinActions = {
  readerTranslate: { request: ReaderTranslation | { cancel: string }; result: string[] }
  whiteboards: { request: string[] | null; result: BoardReference[] }
  source: { request: string; result: Source }
  picture: { request: string | { url: string; article: string }; result: string }
  open: { request: string; result: void }
  export: { request: { name: string; content: string | Uint8Array }; result: boolean }
  image: { request: Uint8Array; result: string }
}
