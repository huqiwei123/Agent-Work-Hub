<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Search, X } from 'lucide-vue-next'
import { findKey, findPlugin, replaceMatches } from './find'
import { revealSection } from './folding'

const { editor, readOnly } = defineProps<{ editor: Editor; readOnly?: boolean }>()
const panel = ref<HTMLElement>()
const field = ref<HTMLInputElement>()
const replaceField = ref<HTMLInputElement>()
const visible = ref(false)
const expanded = ref(false)
const replacement = ref('')
let lastReplace: typeof editor.state.doc | undefined
editor.registerPlugin(findPlugin)
const result = shallowRef(findKey.getState(editor.state)!)
function sync() {
  result.value = findKey.getState(editor.state)!
}
editor.on('transaction', sync)
onBeforeUnmount(() => editor.off('transaction', sync))

function reveal() {
  const { hits, index } = result.value
  if (hits[index]) revealSection(editor.view, hits[index].from)
  editor.view.dom.querySelector('.find-current')?.scrollIntoView({ block: 'center', inline: 'nearest' })
}
function search(query: string, from = 0) {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, from }))
  reveal()
}
function open(replace = false) {
  visible.value = true
  if (replace && !readOnly) expanded.value = true
  const { empty, $from, $to } = editor.state.selection
  if (editor.isFocused && !empty && $from.sameParent($to) && $from.parent.isTextblock) {
    const text = editor.state.doc.textBetween($from.pos, $to.pos, '', '\n')
    if (!text.includes('\n')) search(text, $from.pos)
  }
  nextTick(() => {
    field.value?.focus({ preventScroll: true })
    field.value?.select()
    reveal()
  })
}
function close(restoreFocus = true) {
  if (!visible.value) return false
  const { hits, index } = result.value
  if (restoreFocus && panel.value?.contains(document.activeElement)) {
    if (hits.length) editor.commands.setTextSelection(hits[index].from)
    editor.view.focus()
  }
  visible.value = expanded.value = false
  replacement.value = ''
  lastReplace = undefined
  search('')
  return true
}
defineExpose({ open, close })

function move(step: number) {
  const { hits, index } = result.value
  if (!hits.length) return
  if (document.activeElement instanceof HTMLButtonElement) field.value?.focus()
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { index: (index + step + hits.length) % hits.length }))
  reveal()
}
function replace(all: boolean) {
  if (readOnly || !result.value.hits.length) return
  replaceField.value?.focus()
  const tr = replaceMatches(editor.state, replacement.value, all)
  lastReplace = tr.doc.eq(editor.state.doc) ? undefined : tr.doc
  editor.view.dispatch(tr)
  editor.view.dispatch(closeHistory(editor.state.tr))
  reveal()
}
function keys(event: KeyboardEvent) {
  if (event.isComposing) return
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z' &&
      lastReplace === editor.state.doc) {
    lastReplace = undefined
    editor.commands.undo()
    reveal()
  } else if (event.key === 'Enter' && event.target !== field.value) replace(false)
  else if (event.key === 'Enter') move(event.shiftKey ? -1 : 1)
  else if (event.key === 'ArrowUp') move(-1)
  else if (event.key === 'ArrowDown') move(1)
  else return
  event.preventDefault()
}
</script>

<template>
  <div v-if="visible" ref="panel" class="note-find" role="search" aria-label="文内搜索" @input="lastReplace = undefined">
    <div class="r">
      <button v-if="!readOnly" class="square" :title="expanded ? '收起替换' : '展开替换'" :aria-expanded="expanded" @click="expanded = !expanded">
        <ChevronDown v-if="expanded" :size="16" /><ChevronRight v-else :size="16" />
      </button>
      <label class="finder r sp">
        <Search :size="15" />
        <input ref="field" aria-label="查找内容" placeholder="查找正文" :value="result.query"
          @input="search(($event.target as HTMLInputElement).value)" @keydown="keys" />
        <span v-if="result.query" role="status">{{ result.hits.length ? (result.index + 1) + ' / ' + result.hits.length : '无匹配' }}</span>
      </label>
      <button class="square" title="上一个匹配" :disabled="!result.hits.length" @click="move(-1)"><ArrowUp :size="16" /></button>
      <button class="square" title="下一个匹配" :disabled="!result.hits.length" @click="move(1)"><ArrowDown :size="16" /></button>
      <button class="square" title="关闭查找" @click="close()"><X :size="16" /></button>
    </div>
    <div v-if="expanded && !readOnly" class="r replace-row">
      <label class="finder r sp">
        <input ref="replaceField" v-model="replacement" aria-label="替换为" placeholder="替换为" @keydown="keys" />
      </label>
      <button :disabled="!result.hits.length" @click="replace(false)">替换</button>
      <button :disabled="!result.hits.length" @click="replace(true)">全部替换</button>
    </div>
  </div>
</template>
