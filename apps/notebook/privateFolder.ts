import { openJSON, passwordKey, sealJSON, type PasswordKey, type Sealed } from '../../packages/shared/sealed.ts'
import { isNoteImage } from '../../packages/shared/creative.ts'
import { inlineImage } from '../../packages/sdk/images.ts'
import type { Book, Note } from './book'

type FolderContents = Pick<Book, 'notes' | 'templates' | 'recentIds' | 'pinnedIds' | 'emojis'>
export type PrivateFolder = PasswordKey & FolderContents

export async function unlockFolder(password: string, saved?: Sealed): Promise<PrivateFolder> {
  if (saved === undefined && password.trim().length < 12) throw Error('密码至少需要 12 个字符')
  try {
    if (saved !== undefined && saved?.version !== 1) throw Error()
    const keys = await passwordKey(password, saved?.salt)
    if (!saved) return { ...keys, notes: [] }
    const data = await openJSON(keys.key, saved) as FolderContents
    if (!Array.isArray(data.notes)) throw Error()
    return { ...keys, notes: data.notes, templates: data.templates, recentIds: data.recentIds, pinnedIds: data.pinnedIds, emojis: data.emojis }
  } catch {
    throw Error(saved === undefined ? '无法创建加密文件夹' : '密码不正确或加密文件夹已损坏')
  }
}

// A moved note or a pasted block may still refer to public media. Embed each
// referenced image before sealing so the private snapshot can stand alone.
async function privateContents(data: FolderContents) {
  const images = new Map<string, string>()
  const raw = JSON.stringify(data, (key, value) => {
    if ((key === 'cover' || key === 'src') && isNoteImage(value)) images.set(value, '')
    return value
  })
  if (!images.size) return data
  for (const src of images.keys()) images.set(src, await inlineImage(src))
  return JSON.parse(raw, (key, value) =>
    key === 'cover' || key === 'src' ? images.get(value) ?? value : value) as FolderContents
}

// The SDK only ever receives public notes and a sealed snapshot, including during a move.
export function notebookStorage(book: Book, write: (rows: Book[]) => Promise<boolean>) {
  let encrypted = Promise.resolve(book.encrypted)
  let version = 0
  async function save(folder?: PrivateFolder) {
    const current = ++version
    if (folder) {
      const { notes, templates, recentIds, pinnedIds, emojis } = folder
      encrypted = privateContents({ notes, templates, recentIds, pinnedIds, emojis }).then(data => sealJSON(folder, data))
    }
    const snapshot = await encrypted
    if (current !== version) return true
    book.encrypted = snapshot
    return write([book])
  }

  async function transfer(folder: PrivateFolder, selection: Note | Note[] = [], destination?: string) {
    const items = Array.isArray(selection) ? selection : [selection]
    const moving = new Set(items)
    const incoming = destination === undefined
    const source = incoming ? book.notes : folder.notes
    const remaining = source.filter(item => !moving.has(item))
    if (source.length - remaining.length !== items.length) throw Error('文档已变化，请重新打开')
    const target = (incoming ? folder.notes : book.notes).slice()
    for (const item of items) target.push({ ...item, folder: destination ?? '', folderOrder: undefined, day: undefined })
    const notes = incoming ? remaining : target
    const hidden = incoming ? target : remaining
    const ids = new Set(items.map(n => n.id))
    const recentIds = folder.recentIds?.filter(id => !ids.has(id))
    const pinnedIds = folder.pinnedIds?.filter(id => !ids.has(id))
    const contents = await privateContents({ notes: hidden, templates: folder.templates, recentIds, pinnedIds, emojis: folder.emojis })
    const sealed = await sealJSON(folder, contents)
    const current = !incoming && items.length ? items[0].id : book.current && ids.has(book.current) ? '' : book.current
    const next = { ...book, notes, current, encrypted: sealed,
      recentIds: book.recentIds?.filter(id => !ids.has(id)), pinnedIds: book.pinnedIds?.filter(id => !ids.has(id)) }
    if (!await write([next])) throw Error('未能保存加密文件夹，原文档已保留')
    encrypted = Promise.resolve(sealed)
    Object.assign(book, next)
    folder.notes = contents.notes
    folder.recentIds = recentIds
    folder.pinnedIds = pinnedIds
  }
  async function purge(selection: Note[], folder?: PrivateFolder) {
    const source = folder ?? book
    const selected = new Set(selection)
    const notes = source.notes.filter(note => !note.deleted || !selected.has(note))
    if (!selection.length || source.notes.length - notes.length !== selection.length)
      throw Error('所选文档已变化，请重新选择。')

    // Commit the entire selection in one snapshot before changing the visible list.
    const next = { ...book }
    if (folder) {
      const { templates, recentIds, pinnedIds } = folder
      const contents = await privateContents({ notes, templates, recentIds, pinnedIds })
      next.encrypted = await sealJSON(folder, contents)
    } else next.notes = notes
    if (!await write([next])) throw Error('删除失败，所选文档已保留。')
    if (folder) {
      book.encrypted = next.encrypted
      encrypted = Promise.resolve(next.encrypted)
    }
    source.notes = notes
  }
  return { save, transfer, purge }
}
