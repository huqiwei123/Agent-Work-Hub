<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ChevronRight, FileText, Hash, Pilcrow, Table2 } from 'lucide-vue-next'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { label, type Note } from './book'
import { blocks, navigation, queryAt, type Block } from './wiki'

const props = defineProps<{ editor: Editor; note: Note; notes: Note[] }>()
const nav = inject(navigation)!
type Row = { note: Note; block?: Block }
type Query = NonNullable<ReturnType<typeof queryAt>> & { from: number; to: number; caret: number }
const query = shallowRef<Query>()
const chosen = ref<string>()
const menu = ref<HTMLElement>()
const index = ref(0)
const position = ref({ left: '', top: '' })
const matches = (text: string, search: string) => text.toLowerCase().includes(search.toLowerCase())
const rows = computed<Row[]>(() => {
  const q = query.value
  if (!q) return []
  if (!q.drill) {
    return props.notes.filter(n => matches(label(n), q.title))
      .sort((a, b) => Number(label(b) === q.title) - Number(label(a) === q.title) ||
        Number(a === props.note) - Number(b === props.note))
      .map(note => ({ note }))
  }
  const sources = !q.title ? [props.note] : props.notes.filter(n =>
    chosen.value ? n.id === chosen.value : label(n).toLowerCase() === q.title.toLowerCase())
  return sources.flatMap(note => blocks(note.body)
    .filter(b => (!q.blocksOnly || b.node.type !== 'heading') && matches(b.kind + ' ' + b.title, q.search))
    .map(block => ({ note, block })))
    .sort((a, b) => Number(b.block.title === q.search) - Number(a.block.title === q.search) ||
      (q.sync ? 0 : Number(b.block.node.type === 'heading') - Number(a.block.node.type === 'heading')))
})
function dismiss() {
  query.value = undefined
  chosen.value = undefined
}
function place() {
  if (!menu.value || !query.value) return
  const { left, top, bottom } = props.editor.view.coordsAtPos(query.value.caret)
  const { offsetWidth: width, offsetHeight: height } = menu.value
  position.value = {
    left: Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px',
    top: Math.max(8, bottom + height + 10 > innerHeight ? top - height - 6 : bottom + 6) + 'px',
  }
}
function drill(note: Note) {
  const q = query.value!
  const view = props.editor.view
  view.dispatch(view.state.tr.insertText((q.sync ? '!' : '') + '[[' + label(note) + '#', q.from, q.to))
  chosen.value = note.id
  view.focus()
}
function choose({ note, block }: Row, sync = false) {
  const q = query.value
  const e = props.editor
  if (!q || !e.isEditable || e.state.selection.from !== q.caret) return
  if (!block && q.sync) return drill(note)
  const blockId = block && nav.pin(note, block)
  if (block && !blockId) return dismiss()
  const embed = block && (sync || q.sync)
  const { $from } = e.state.selection
  const whole = embed && $from.parent.type.name === 'paragraph' && q.from === $from.start() && q.to === $from.end()
  const range = whole ? { from: $from.before(), to: $from.after() } : { from: q.from, to: q.to }
  dismiss()
  e.view.dispatch(closeHistory(e.state.tr))
  e.commands.insertContentAt(range, { type: embed ? 'syncBlock' : 'wikiLink', attrs: { id: note.id, blockId } })
  e.view.dispatch(closeHistory(e.state.tr).scrollIntoView())
  e.view.focus()
}
function update(auto = true) {
  const e = props.editor
  if (e.isDestroyed || !e.isEditable || !e.isFocused) return dismiss()
  const { empty, $from, from } = e.state.selection
  if (!empty || !$from.parent.inlineContent || e.isActive('codeBlock') || e.isActive('code')) return dismiss()
  const q = queryAt($from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC'))
  if (!q) return dismiss()
  if (q.title !== query.value?.title || !q.drill) chosen.value = undefined
  const paired = $from.nodeAfter?.text?.match(/^\]{1,2}/)?.[0].length ?? 0
  // A paste or IME commit may supply both closing brackets while the original
  // auto-pair still follows the caret. Never eat unrelated text after a full link.
  const previous = query.value
  const existing = previous?.from === from - q.length ? previous.to - previous.caret : 0
  const remaining = q.closed ? existing : $from.nodeBefore?.text?.endsWith(']') ? 1 : 2
  query.value = { ...q, from: from - q.length, to: from + Math.min(paired, remaining), caret: from }
  index.value = 0
  if (q.closed && auto && !e.view.composing) {
    const exact = rows.value.filter(row => row.block
      ? q.search && (row.block.title === q.search || row.block.kind === q.search)
      : label(row.note) === q.title)
    if (exact.length === 1 && (!q.sync || q.drill)) {
      const current = query.value
      void nextTick(() => { if (query.value === current && !e.isDestroyed) choose(exact[0]) })
      return
    }
  }
  void nextTick(() => { if (menu.value) menu.value.scrollTop = 0; place() })
}
function keydown(event: KeyboardEvent) {
  if (!query.value || event.isComposing || props.editor.view.composing || event.metaKey || event.ctrlKey) return false
  if (event.key === 'Escape') { dismiss(); return true }
  const size = rows.value.length
  if (!size) return false
  const row = rows.value[index.value]
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    index.value = (index.value + (event.key === 'ArrowDown' ? 1 : -1) + size) % size
    void nextTick(() => menu.value?.querySelector('.current')?.scrollIntoView({ block: 'nearest' }))
  } else if (row && !row.block && event.key === 'ArrowRight') drill(row.note)
  else if (row && (event.key === 'Enter' || event.key === 'Tab')) choose(row, event.shiftKey)
  else return false
  return true
}
watch(() => props.note.readOnly, dismiss)
window.addEventListener('resize', dismiss)
document.addEventListener('scroll', scrolled, true)
function scrolled(event: Event) {
  if (query.value && event.target !== menu.value) place()
}
onBeforeUnmount(() => {
  window.removeEventListener('resize', dismiss)
  document.removeEventListener('scroll', scrolled, true)
})
defineExpose({ update, dismiss, keydown })
</script>

<template>
  <Teleport to="body">
    <div v-if="query" ref="menu" class="wiki-menu" :style="position" @mousedown.prevent>
      <header>{{ query.drill ? (query.title || label(note)) : '链接文档' }}
        <small>{{ query.drill ? '⇧ Enter 同步引用' : '→ 章节与段落' }}</small>
      </header>
      <div v-for="(row, i) in rows" :key="row.note.id + '-' + row.block?.path.join('.')"
        :class="{ current: i === index }" @mousemove="index = i">
        <button @click="choose(row)">
          <FileText v-if="!row.block" :size="16" />
          <Hash v-else-if="row.block.node.type === 'heading'" :size="16" />
          <Table2 v-else-if="row.block.node.type === 'table'" :size="16" />
          <Pilcrow v-else :size="16" />
          <span class="cut">{{ row.block?.title ?? label(row.note) }}</span>
          <small v-if="row.block">{{ row.block.kind }}</small>
        </button>
        <button v-if="!row.block" @click="drill(row.note)">章节与段落 <ChevronRight :size="13" /></button>
        <button v-else @click="choose(row, true)">同步引用</button>
      </div>
      <p v-if="!rows.length">{{ query.drill ? '未找到匹配的章节或内容块' : '未找到匹配的文档' }}</p>
    </div>
  </Teleport>
</template>

<style>
.wiki-menu {
  position: fixed; z-index: 510; width: min(412px, 100vw - 16px); max-height: min(330px, 45vh); overflow: auto;
  background: var(--paper); border: 1px solid var(--border); border-radius: 13px; padding: 0 6px 6px;
  box-shadow: 0 12px 36px #11182721, 0 2px 8px var(--shade); overscroll-behavior: contain;
}
.wiki-menu header, .wiki-menu p { padding: 10px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere }
.wiki-menu header { display: flex; justify-content: space-between; position: sticky; top: 0; background: var(--paper); gap: 10px }
.wiki-menu > div { display: flex; align-items: center; border-radius: 7px; padding-right: 4px; scroll-margin-top: 40px }
.wiki-menu > .current { background: color-mix(in srgb, var(--blue) 10%, transparent) }
.wiki-menu button { display: flex; align-items: center; gap: 8px; padding: 8px 10px; min-width: 0; flex: 1 }
.wiki-menu svg, .wiki-menu small { flex-shrink: 0; color: var(--muted) }
.wiki-menu button + button { flex: none; gap: 2px; font-size: 12px; color: var(--blue); padding: 5px 7px; border-radius: 6px }
.wiki-menu button + button:hover { background: var(--hover) }
</style>
