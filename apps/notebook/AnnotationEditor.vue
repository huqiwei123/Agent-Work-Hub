<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { MessageSquareText } from 'lucide-vue-next'
import type { NotebookAnnotations } from '../../packages/shared/creative'
import { addAnnotation, readAnnotations, updateAnnotation } from './annotations'
import { cover } from './art'
import { label, type Note } from './book'

const { editor, note } = defineProps<{ editor: Editor; note: Note }>()
const panel = ref<HTMLDialogElement>()
const draft = ref<{ id: string; comment: string; text: string; photo?: string; editing: boolean }>()
const thumbnails = new Map<string, string>()
let entries = readAnnotations(editor.state.doc)
let last = ''

function thumbnail(src: string) {
  if (thumbnails.has(src)) return thumbnails.get(src)
  thumbnails.set(src, '')
  const image = new Image()
  image.onload = () => {
    if (!thumbnails.has(src)) return
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 320 / image.width, 160 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    thumbnails.set(src, canvas.toDataURL('image/webp', .8))
    send()
  }
  image.src = cover(src)
}

function send() {
  const data: NotebookAnnotations = {
    noteId: note.id, title: label(note), readOnly: note.readOnly,
    entries: Array.from(entries.values(), ({ id, text, photo, comment }) =>
      ({ id, text, comment, image: photo ? thumbnail(photo) : undefined })),
  }
  const snapshot = JSON.stringify(data)
  if (last === snapshot) return
  last = snapshot
  window.awh.request('notebook-annotations', data)
}
function sync() {
  entries = readAnnotations(editor.state.doc)
  const photos = new Set(Array.from(entries.values(), e => e.photo))
  for (const src of thumbnails.keys()) if (!photos.has(src)) thumbnails.delete(src)
  send()
}
send()
editor.on('update', sync)
watch(() => [note.title, note.readOnly], send)

function open(id: string = crypto.randomUUID()) {
  if (note.readOnly) return
  const current = entries.get(id)
  const entry = current ?? readAnnotations(addAnnotation(editor.state, { id, comment: '' }).doc).get(id)
  if (!entry) return
  draft.value = { ...entry, editing: !!current }
  nextTick(() => panel.value?.showModal())
}
defineExpose({ open })

function save() {
  if (note.readOnly) return
  const { id, editing, comment } = draft.value!
  const text = comment.trim()
  editor.view.dispatch(editing ? updateAnnotation(editor.state, id, text) : addAnnotation(editor.state, { id, comment: text }))
  editor.view.dispatch(closeHistory(editor.state.tr))
  panel.value?.close()
  window.awh.request('notebook-show-annotations', { noteId: note.id, id })
}

const off = window.awh.listen(({ type, payload }) => {
  if (type !== 'notebook-annotation' || payload.noteId !== note.id || document.querySelector('dialog:modal')) return
  if (note.readOnly && payload.action !== 'jump') return
  const entry = entries.get(payload.id)
  if (!entry) return
  const { id, from, to } = entry
  if (payload.action === 'edit') open(id)
  if (payload.action === 'delete') {
    editor.view.dispatch(updateAnnotation(editor.state, id))
    editor.view.dispatch(closeHistory(editor.state.tr))
  }
  if (payload.action === 'jump') {
    const photo = editor.state.doc.nodeAt(from)?.type.name === 'photo'
    if (photo) editor.commands.setNodeSelection(from)
    else editor.commands.setTextSelection({ from, to })
    editor.view.focus()
    const target = photo ? editor.view.nodeDOM(from) : editor.view.dom.querySelector('[data-annotation="' + CSS.escape(id) + '"]')
    if (target instanceof Element) target.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
})
onBeforeUnmount(() => {
  off()
  editor.off('update', sync)
  thumbnails.clear()
})
</script>

<template>
  <Teleport to=".notebook">
    <dialog ref="panel" class="annotation-editor" aria-label="批注" @close="draft = undefined; editor.view.focus()">
      <form v-if="draft" @submit.prevent="save">
        <h3><MessageSquareText :size="18" />{{ draft.editing ? '编辑批注' : '添加批注' }}</h3>
        <blockquote><img v-if="draft.photo" :src="cover(draft.photo)" alt="选中图片" />{{ draft.text }}</blockquote>
        <textarea v-model="draft.comment" autofocus aria-label="批语" rows="4" placeholder="写下批语，留空仅标记原文"
          @keydown.meta.enter.prevent="save" @keydown.ctrl.enter.prevent="save" />
        <div class="r">
          <button type="button" class="btn" @click="panel?.close()">取消</button>
          <button class="btn primary">保存批注</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.notebook dialog.annotation-editor { width: min(404px, 94vw); background: var(--paper) }
h3 { display: flex; align-items: center; gap: 9px }
h3 svg { color: #d9a33b }
blockquote {
  margin: 0 0 16px;
  border-left: 3px solid #d9a33b;
  padding-left: 12px;
  max-height: 18vh;
  overflow: auto;
  white-space: pre-wrap;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.6;
}
img { display: block; max-width: 100%; max-height: 100px; border-radius: 6px }
textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  background: var(--hover);
  color: var(--ink);
  font: inherit;
  line-height: 1.6;
  border-radius: 10px;
  resize: vertical;
}
</style>
