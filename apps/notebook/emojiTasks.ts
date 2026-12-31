import { nextTick, onBeforeUnmount, reactive, ref, type InjectionKey } from 'vue'
import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { pictureFile } from '../../packages/sdk/images'
import { emojiAction, gifStickerAction, stickerAction } from '../../packages/shared/notebookAI'
import { storePhoto } from './art'
import type { CustomEmoji, Note } from './book'
import { coverPreview } from './coverArt'
import { emojiPreview } from './emoji'
import { stickerPreview } from './sticker'

const actions = { 表情: emojiAction, 静态贴图: stickerAction, '动态 GIF': gifStickerAction }
export type Artwork = keyof typeof actions

export type EmojiTask = {
  id: string
  note: Note
  encrypted: boolean
  prompt: string
  kind: Artwork
  pos: number
  right: number
  status: '生成中' | '已完成' | '生成失败' | '保存中'
  image?: string
  error?: string
  remember: boolean
}

export const emojiTasksKey: InjectionKey<ReturnType<typeof useEmojiTasks>> = Symbol('emoji tasks')

export function useEmojiTasks(
  editorFor: (note: Note) => Editor | undefined,
  remember: (item: CustomEmoji) => Promise<void>,
) {
  const items = reactive<EmojiTask[]>([])
  const active = ref<EmojiTask>()
  const choosing = ref<EmojiTask>()
  // Off-screen edits (e.g. an assistant replacing the body) have no editor
  // transactions to map. Never apply old offsets to a different document.
  const suspended = new WeakMap<Note, Note['body']>()
  function suspend(note: Note) {
    if (items.some(task => task.note === note)) suspended.set(note, note.body)
  }
  function resume(note: Note) {
    if (suspended.has(note) && suspended.get(note) !== note.body) {
      for (const task of items) if (task.note === note) task.pos = -1
    }
    suspended.delete(note)
  }
  function show(task?: EmojiTask) {
    const previous = active.value
    choosing.value = undefined
    active.value = task
    // Native modal dialogs keep the editor inert until Vue removes the dialog.
    if (!task && previous) void nextTick(() => {
      const e = editorFor(previous.note)
      if (!active.value && e && !e.isDestroyed) e.view.focus()
    })
  }
  function remove(task: EmojiTask) {
    if (active.value === task || choosing.value === task) show()
    if (task.status === '生成中') void window.awh.builtin('notebookAI', { cancel: task.id }).catch(() => {})
    const index = items.indexOf(task)
    if (index >= 0) items.splice(index, 1)
  }
  onBeforeUnmount(() => items.slice().forEach(remove))

  async function generate(task: EmojiTask) {
    task.status = '生成中'
    task.image = undefined
    task.error = undefined
    try {
      const raw = await window.awh.builtin('notebookAI', { id: task.id, action: actions[task.kind], text: task.prompt })
      if (!items.includes(task)) return
      const source = await coverPreview(raw)
      if (!items.includes(task)) return
      task.image = task.kind === '表情'
        ? await emojiPreview(pictureFile(source))
        : await stickerPreview(source, task.kind === '动态 GIF')
      task.status = '已完成'
    } catch (e) {
      task.error = (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      task.status = '生成失败'
    }
  }
  function start(note: Note, encrypted: boolean, prompt: string, pos: number, background: boolean, kind: Artwork) {
    const task = reactive<EmojiTask>({
      id: crypto.randomUUID(), note, encrypted, prompt, kind, pos, right: pos, status: '生成中', remember: false,
    })
    items.unshift(task)
    if (!background) show(task)
    void generate(task)
  }

  // Track both sides of the original gap with opposite affinities. Typing in
  // the gap moves only the right edge. Deleting either original neighbour
  // invalidates the anchor even if new text now separates the two edges.
  function map(note: Note, tr: Transaction) {
    if (!tr.docChanged) return
    for (const task of items) {
      if (task.note !== note || task.pos < 0) continue
      const left = tr.mapping.mapResult(task.pos, -1)
      const right = tr.mapping.mapResult(task.right, 1)
      task.pos = left.deleted || right.deleted ? -1 : left.pos
      task.right = right.pos
    }
  }

  function target(task: EmojiTask) {
    const e = editorFor(task.note)
    if (!items.includes(task) || !e?.isEditable || e.isDestroyed || task.note.readOnly || task.note.deleted)
      throw Error('请先打开原笔记并解除只读状态。')
    if (task.right > e.state.doc.content.size || task.pos >= e.state.doc.content.size) task.pos = -1
    if (task.pos < 0) throw Error('原插入位置已变化，请重新选择。')
    return e
  }
  function reposition(task: EmojiTask) {
    show()
    task.error = undefined
    choosing.value = task
  }
  function locate(task: EmojiTask) {
    const e = editorFor(task.note)
    if (!e?.isEditable || !e.state.selection.empty || !e.state.selection.$from.parent.inlineContent || e.isActive('codeBlock')) {
      task.error = '请在原笔记的正文中单击一个插入位置。'
      return
    }
    task.pos = task.right = e.state.selection.from
    task.error = undefined
    show(task)
  }
  async function confirm(task: EmojiTask) {
    if (!task.image || task.status !== '已完成') return
    task.status = '保存中'
    task.error = undefined
    try {
      target(task)
      const src = await storePhoto(task.image, task.encrypted)
      const item = { src, name: task.prompt }
      target(task)
      if (task.kind === '表情' && task.remember) await remember(item)
      const e = target(task)
      const pos = task.pos
      const parent = e.state.doc.resolve(pos).parent
      if (!parent.inlineContent || parent.type.name === 'codeBlock') {
        task.pos = -1
        throw Error('请将光标放到可插入' + task.kind + '的正文中。')
      }
      const tr = closeHistory(e.state.tr)
      if (task.kind === '表情') tr.insert(pos, e.schema.nodes.inlineEmoji.create(item))
      else {
        // Insert a real resizable photo block, splitting at the tracked gap without replacing later typing.
        const photo = e.schema.nodes.photo.create({ src, width: 208 })
        if (parent.type.name === 'paragraph' && !parent.content.size) tr.replaceRangeWith(pos - 1, pos + 1, photo)
        else tr.replaceRangeWith(pos, pos, photo)
        if (!tr.docChanged) {
          task.pos = -1
          throw Error('此处无法插入贴图，请重新选择位置。')
        }
      }
      e.view.dispatch(tr)
      e.view.dispatch(closeHistory(e.state.tr))
      remove(task)
    } catch (e) {
      task.error = (e as Error).message
      task.status = '已完成'
    }
  }
  return { items, get active() { return active.value }, get choosing() { return choosing.value },
    show, remove, generate, start, map, suspend, resume, confirm, reposition, locate }
}
