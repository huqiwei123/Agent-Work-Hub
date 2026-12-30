<script lang="ts">
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import { visualFences } from '../../apps/notebook/noteVisual'
import { notebookLinks } from '../../apps/notebook/markdownLink'
import '../../apps/notebook/noteVisual.css'

const md = new MarkdownIt({ html: false, breaks: true }).disable(['image', 'link', 'autolink'])
md.renderer.rules.fence = (tokens, i) => {
  const { content, info } = tokens[i]
  const lang = info.trim().split(/\s/)[0]
  const code = lang && hljs.getLanguage(lang) && content.length < 50000
    ? hljs.highlight(content, { language: lang, ignoreIllegals: true }).value
    : md.utils.escapeHtml(content)
  const label = md.utils.escapeHtml(lang || '复制')
  return '<div class="code-wrap"><button type="button" aria-label="复制代码" title="复制代码">' + label +
    '</button><pre' + (lang ? '' : ' class="wrap"') + '><code>' + code + '</code></pre></div>'
}
md.renderer.rules.table_open = () => '<div class="table-wrap"><table>'
md.renderer.rules.table_close = () => '</table></div>'
visualFences(md)
// Render notebook link labels without navigating from a model-generated preview.
const note = new MarkdownIt({ html: false, breaks: true }).disable('image').use(notebookLinks)
Object.assign(note.renderer.rules, md.renderer.rules, {
  link_open: () => '<span class="note-link">',
  link_close: () => '</span>',
})
</script>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { call, useHub } from './store'
import ChatPicture from './ChatPicture.vue'
import { mapNotePictures } from '../../apps/notebook/noteMarkdown'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ text: string; plain?: boolean; summary?: boolean; notebook?: boolean; pending?: boolean }>()
const emit = defineEmits<{ imageLoad: []; picture: [url: string, src: string] }>()
const s = useHub()
const local = reactive(new Map<string, string>())
const preview = ref<HTMLDialogElement>()
const photos = shallowRef<HTMLImageElement[]>([])
const current = ref(0)
const html = computed(() => {
  if (props.plain) return ''
  const source = local.size ? mapNotePictures(props.text, ref => local.get(String(ref))) : props.text
  return (props.notebook ? note : md).render(source, { chat: !props.summary, pending: props.pending })
})
watch(() => props.text, () => {
  preview.value?.close()
  local.clear()
})
function step(by: number) {
  current.value = (current.value + by + photos.value.length) % photos.value.length
}
async function interact(event: MouseEvent | KeyboardEvent) {
  const el = event.target as HTMLElement
  if (el instanceof HTMLImageElement && el.matches('img.nv-photo[role=button]')) {
    event.preventDefault()
    photos.value = Array.from(el.closest('.markdown')!.querySelectorAll('img.nv-photo'))
    current.value = photos.value.indexOf(el)
    await nextTick()
    const dialog = preview.value
    if (!dialog) return
    const side = el.closest('.agent.small, .feedchat')?.getBoundingClientRect()
    if (side) {
      dialog.style.width = Math.max(0, side.width - 20) + 'px'
      dialog.style.marginRight = window.innerWidth - side.right + 10 + 'px'
    }
    dialog.showModal()
    return
  }
  if (event instanceof KeyboardEvent) return
  const remote = el.closest<HTMLButtonElement>('button[data-picture]')
  if (remote?.dataset.picture) {
    const url = remote.dataset.picture
    remote.disabled = true
    remote.textContent = '正在加载…'
    try {
      const src: string = await call('readChatImage', url)
      if (!remote.isConnected) return
      mapNotePictures(props.text, ref => ref === url ? src : local.get(String(ref)))
      local.set(url, src)
      emit('picture', url, src)
    } catch {
      remote.textContent = '图片加载失败，点击重试'
      remote.disabled = false
    }
    return
  }
  const button = el.closest('.code-wrap button')
  const code = button?.nextElementSibling?.textContent
  if (code === undefined || code === null) return
  await navigator.clipboard.writeText(code)
  s.toast('已复制')
}
</script>

<template>
  <div v-if="plain" v-bind="$attrs" class="answer" role="status">{{ text }}</div>
  <div v-else v-bind="$attrs" class="markdown" :class="{ answer: !summary }" @click="interact" @keydown.enter="interact"
    @keydown.space="interact" @load.capture="emit('imageLoad')" v-html="html" />
  <dialog v-if="photos.length" ref="preview" class="inline-viewer" aria-label="图片预览" @click.self="preview?.close()"
    @close="photos = []" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)" @keydown.stop>
    <div class="image-tools">
      <template v-if="photos.length > 1">
        <button aria-label="上一张" @click="step(-1)"><ChevronLeft :size="18" /></button>
        <span>{{ current + 1 }} / {{ photos.length }}</span>
        <button aria-label="下一张" @click="step(1)"><ChevronRight :size="18" /></button>
      </template>
      <button aria-label="关闭图片预览" @click="preview?.close()"><X :size="18" /></button>
    </div>
    <ChatPicture :key="current" :src="photos[current].src" :index="current" />
    <strong v-if="photos[current].alt">{{ photos[current].alt }}</strong>
  </dialog>
</template>

<style scoped>
.markdown { white-space: normal }
.markdown :deep(.nv-photo[role=button]) { cursor: zoom-in }
.markdown :deep(.nv-pending) { color: var(--secondary); padding: .75em; background: var(--bar); border-radius: 10px }
.markdown :deep(button.nv-missing) { padding: .6em; overflow-wrap: anywhere; white-space: normal; font-size: .86em }
.markdown :deep(button.nv-missing:hover) { color: var(--blue); background: var(--tint) }
.inline-viewer { width: min(90vw, 980px); padding: 12px; border: 1px solid var(--border); background: var(--paper);
  color: inherit; border-radius: 16px; text-align: center; margin: auto; max-height: 90vh; overflow: auto }
.inline-viewer::backdrop { background: #090d1899 }
.inline-viewer .image-tools { display: flex; align-items: center; justify-content: end; gap: 6px; font-size: 13px }
.inline-viewer .image-tools button { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px }
.inline-viewer .image-tools button:hover { background: var(--menu-hover) }
.inline-viewer :deep(.chat-picture) { margin: 10px auto; max-width: 100% }
.inline-viewer :deep(.chat-picture img) { max-height: 68vh }
.markdown :deep(.note-link) { color: var(--accent); text-decoration: underline }
.markdown :deep(p) { margin: 0 0 8px }
.markdown :deep(:is(ul, ol)) { padding-inline-start: 20px; margin: 8px 0 }
.markdown :deep(:is(h1, h2, h3, h4, h5, h6)) { line-height: 1.3; margin: 1em 0 .5em; font-size: 1.05em }
.markdown :deep(h1) { font-size: 1.6em }
.markdown :deep(h2) { font-size: 1.4em }
.markdown :deep(h3) { font-size: 1.2em }
.markdown :deep(blockquote) {
  margin: 8px 0;
  padding-inline-start: 14px;
  border-inline-start: 3px solid light-dark(#39787b, #8fbcbb);
  color: var(--secondary);
}
.markdown :deep(hr) { border: none; border-top: 1px solid var(--border); margin: 16px 0 }
.markdown :deep(.table-wrap) { overflow-x: auto; margin: 8px 0 }
.markdown :deep(table) { width: 100%; border-collapse: collapse }
.markdown :deep(:is(th, td)) { padding: 6px 10px; border: 1px solid var(--border); text-align: start; overflow-wrap: normal }
.markdown :deep(th) { font-weight: 600; background: var(--bar) }
.markdown :deep(tr:hover) { background: var(--menu-hover) }
.markdown :deep(code) { font-size: 13px }
.markdown :deep(:not(pre) > code) { background: var(--bar); padding: 1px 4px; border-radius: 4px }
.markdown :deep(.code-wrap) { position: relative; margin: 8px 0 }
.markdown :deep(pre) {
  background: light-dark(#00000014, #0003);
  padding: 8px 12px;
  border-radius: 6px;
  overflow-x: auto;
  margin: 0;
}
.markdown :deep(pre.wrap) { white-space: pre-wrap }
.markdown :deep(.code-wrap button) {
  position: absolute;
  top: 6px;
  right: 6px;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--muted);
  background: var(--paper);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 12px;
}
.markdown :deep(.code-wrap button:hover) { color: var(--blue) }
.markdown :deep(.hljs-keyword), .markdown :deep(.hljs-name) { color: light-dark(#82478d, #b48ead) }
.markdown :deep(.hljs-string) { color: light-dark(#497032, #a3be8c) }
.markdown :deep(.hljs-number), .markdown :deep(.hljs-literal) { color: light-dark(#a1512d, #d08770) }
.markdown :deep(.hljs-comment) { color: var(--muted) }
.markdown :deep(.hljs-title), .markdown :deep(.hljs-attr) { color: light-dark(#236484, #88c0d0) }
.markdown :deep(> :first-child) { margin-top: 0 }
.markdown :deep(:last-child) { margin-bottom: 0 }
</style>
