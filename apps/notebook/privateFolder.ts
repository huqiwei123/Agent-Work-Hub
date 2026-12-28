import { openJSON, passwordKey, sealJSON, type PasswordKey, type Sealed } from '../../packages/shared/sealed.ts'
import type { Book, Note, NoteTemplate } from './book'

type FolderContents = { notes: Note[]; templates?: NoteTemplate[]; recentIds?: string[] }
export type PrivateFolder = PasswordKey & FolderContents

export async function unlockFolder(password: string, saved?: Sealed): Promise<PrivateFolder> {
  if (saved === undefined && password.trim().length < 12) throw Error('密码至少需要 12 个字符')
  try {
    if (saved !== undefined && saved?.version !== 1) throw Error()
    const keys = await passwordKey(password, saved?.salt)
    if (!saved) return { ...keys, notes: [] }
    const data = await openJSON(keys.key, saved) as FolderContents
    if (!Array.isArray(data.notes)) throw Error()
    return { ...keys, notes: data.notes, templates: data.templates, recentIds: data.recentIds }
  } catch {
    throw Error(saved === undefined ? '无法创建加密文件夹' : '密码不正确或加密文件夹已损坏')
  }
}

// The SDK only ever receives public notes and a sealed snapshot, including during a move.
export function notebookStorage(book: Book, write: (rows: Book[]) => Promise<boolean>) {
  let encrypted = Promise.resolve(book.encrypted)
  let version = 0
  async function save(folder?: PrivateFolder) {
    const current = ++version
    if (folder) encrypted = sealJSON(folder, { notes: folder.notes, templates: folder.templates, recentIds: folder.recentIds })
    const snapshot = await encrypted
    if (current !== version) return true
    book.encrypted = snapshot
    return write([book])
  }

  async function transfer(folder: PrivateFolder, item?: Note, destination?: string) {
    const notes = book.notes.slice()
    const hidden = folder.notes.slice()
    if (item) {
      const incoming = destination === undefined
      const source = incoming ? notes : hidden
      const index = source.indexOf(item)
      if (index < 0) throw Error('文档已变化，请重新打开')
      source.splice(index, 1)
      const target = incoming ? hidden : notes
      target.push({ ...item, folder: destination ?? '', folderOrder: undefined, day: undefined })
    }
    const recentIds = folder.recentIds?.filter(id => id !== item?.id)
    const sealed = await sealJSON(folder, { notes: hidden, templates: folder.templates, recentIds })
    const current = destination !== undefined ? item!.id : item?.id === book.current ? '' : book.current
    const next = { ...book, notes, current, encrypted: sealed, recentIds: book.recentIds?.filter(id => id !== item?.id) }
    if (!await write([next])) throw Error('未能保存加密文件夹，原文档已保留')
    encrypted = Promise.resolve(sealed)
    Object.assign(book, next)
    folder.notes = hidden
    folder.recentIds = recentIds
  }
  return { save, transfer }
}
