<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watchEffect } from 'vue'
import { ArrowUpRight, FileText, RefreshCw, Unlink } from 'lucide-vue-next'
import type { Editor } from '@tiptap/core'
import { DOMSerializer } from '@tiptap/pm/model'
import type { Note } from './book'
import { cover } from './art'
import { describe, excerpt, navigation, type WikiTarget } from './wiki'

const props = defineProps<{ target: WikiTarget; sync: boolean; notes: Note[]; editor: Editor }>()
const nav = inject(navigation)!
const source = computed(() => props.notes.find(n => n.id === props.target.id))
const info = computed(() => describe(source.value, props.target.blockId))
const content = ref<HTMLElement>()
const button = ref<HTMLButtonElement>()
const preview = ref<{ left: string; top: string }>()
let timer: number | undefined

// Render with the editor's schema, without mounting nested editors or following
// further references. This also bounds cycles between notes.
watchEffect(() => {
  const el = content.value
  if (!el) return
  const block = info.value.block
  el.replaceChildren()
  if (!block) return
  const schema = props.editor.schema
  el.append(DOMSerializer.fromSchema(schema).serializeNode(schema.nodeFromJSON(block)))
})

function hide() {
  window.clearTimeout(timer)
  preview.value = undefined
  document.removeEventListener('scroll', hide, true)
  window.removeEventListener('resize', hide)
}
function show() {
  hide()
  timer = window.setTimeout(() => {
    if (!button.value || info.value.missing) return
    const box = button.value.getBoundingClientRect()
    const left = Math.max(12, Math.min(box.left, innerWidth - 364))
    const top = box.bottom + 268 <= innerHeight || box.top < 268 ? box.bottom + 8 : box.top - 260
    preview.value = { left: left + 'px', top: Math.max(8, Math.min(top, innerHeight - 260)) + 'px' }
    document.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
  }, 230)
}
onBeforeUnmount(hide)
</script>

<template>
  <button ref="button" class="wiki-jump" :class="{ broken: info.missing }"
    :aria-label="(sync ? '同步引用 · ' : '') + info.caption" @mousedown.prevent
    @mouseenter="show" @mouseleave="hide" @focus="show" @blur="hide"
    @click.stop="hide(); nav.follow(target)">
    <Unlink v-if="info.missing" :size="14" />
    <RefreshCw v-else-if="sync" :size="13" />
    <template v-if="sync">同步引用 · {{ info.missing ? info.caption : info.title }} <ArrowUpRight :size="14" /></template>
    <template v-else>{{ info.caption }}</template>
  </button>
  <div v-if="sync && !info.missing" ref="content" class="wiki-copy" inert></div>
  <Teleport to="body">
    <aside v-if="preview && source && !info.missing" class="wiki-preview" :style="preview" role="tooltip">
      <img v-if="cover(source.cover)" :src="cover(source.cover)" alt="" />
      <section><FileText :size="16" /><strong class="cut">{{ info.title }}</strong></section>
      <div v-if="info.detail" class="cut">{{ info.detail }}</div>
      <p>{{ excerpt(source, info.block) || '暂无正文' }}</p>
      <footer>{{ new Date(source.changed).toLocaleDateString('zh-CN') }} 编辑 · 点击前往原文 <ArrowUpRight :size="13" /></footer>
    </aside>
  </Teleport>
</template>

<style>
.tiptap .wiki-jump {
  display: inline; text-align: left; font: inherit; color: var(--blue); border-radius: 4px;
  overflow-wrap: anywhere; cursor: pointer; text-decoration: underline; text-underline-offset: .2em;
  text-decoration-color: color-mix(in srgb, currentColor 45%, transparent);
}
.tiptap .wiki-jump:hover { background: color-mix(in srgb, var(--blue) 10%, transparent) }
.tiptap .wiki-jump.broken { color: var(--muted); text-decoration: line-through }
.tiptap .wiki-sync {
  border: 1px solid var(--border); border-left: 3px solid var(--blue);
  border-radius: 9px; padding: 8px 15px 12px; background: color-mix(in srgb, var(--blue) 3%, transparent);
}
.tiptap .wiki-sync .wiki-jump {
  display: flex; gap: 6px; align-items: center; font: 500 13px/1.6 var(--note-fallback); text-decoration: none;
}
.wiki-copy { overflow: auto; margin-top: 6px }
.wiki-copy > * { margin-block: 0 }
.wiki-preview {
  position: fixed; z-index: 500; width: min(352px, 100vw - 24px); max-height: min(252px, 100vh - 16px);
  pointer-events: none; overflow: hidden; display: flex; flex-direction: column; gap: 7px;
  background: var(--paper); border-radius: 14px; border: 1px solid var(--border);
  padding: 16px 18px; box-shadow: 0 12px 42px #10182824, 0 2px 8px var(--shade);
}
.wiki-preview img { margin: -16px -18px 6px; height: 58px; object-fit: cover; flex-shrink: 0 }
.wiki-preview section, .wiki-preview footer { display: flex; gap: 6px; align-items: center; color: var(--blue); flex-shrink: 0 }
.wiki-preview strong { font-size: 16px; color: var(--ink) }
.wiki-preview div { color: var(--blue); font-size: 13px; flex-shrink: 0 }
.wiki-preview p { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; margin: 0;
  overflow: hidden; white-space: pre-line; line-height: 1.6; overflow-wrap: anywhere }
.wiki-preview footer { color: var(--muted); font-size: 12px; padding-top: 4px }
</style>
