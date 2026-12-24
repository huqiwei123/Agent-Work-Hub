<script setup lang="ts">
import { computed, ref } from 'vue'
import { Hash } from 'lucide-vue-next'

const text = defineModel<string>({ required: true })
const { tags, compact, code } = defineProps<{ tags: string[]; compact?: boolean; code?: boolean }>()
const field = ref<HTMLTextAreaElement>()
const prefix = ref('')
const active = ref(0)
const matches = computed(() => prefix.value && text.value && !code
  ? tags.filter(t => t.toLowerCase().startsWith(prefix.value.slice(1).toLowerCase()) && '#' + t !== prefix.value).slice(0, 6)
  : [])

function suggest() {
  const input = field.value!
  const before = input.value.slice(0, input.selectionStart)
  prefix.value = before.match(/(?:^|[\s，。！？、（])(#[-\p{L}\p{N}_+&/]*)$/u)?.[1] || ''
  active.value = 0
}
function insert(value: string, replace = 0) {
  const input = field.value!
  input.focus()
  input.setRangeText(value, input.selectionStart - replace, input.selectionEnd, 'end')
  text.value = input.value
  suggest()
}
function hash() {
  const input = field.value!
  insert(/\S$/.test(input.value.slice(0, input.selectionStart)) ? ' #' : '#')
}
function choose(tag: string) {
  insert('#' + tag + ' ', prefix.value.length)
}
function navigate(e: KeyboardEvent) {
  if (e.isComposing || e.ctrlKey || e.metaKey || !matches.value.length) return
  if (e.key === 'Enter' || e.key === 'Tab') choose(matches.value[active.value])
  else if (e.key === 'Escape') prefix.value = ''
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const n = matches.value.length
    active.value = (active.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
  } else return
  e.preventDefault()
  e.stopPropagation()
}
defineExpose({ focus: () => field.value?.focus(), hash, insert })
</script>

<template>
  <div class="memo-input" :class="{ compact }">
    <textarea ref="field" v-model="text" :rows="compact ? 2 : 5" :aria-label="compact ? '随手记' : '内容'"
      :placeholder="code ? '粘贴代码片段…' : compact ? '写下想法，粘贴链接，或用 # 添加标签…' : '记录你的想法…'"
      @input="suggest" @click="suggest" @keydown="navigate" @blur="prefix = ''"
      @keyup.left="suggest" @keyup.right="suggest" @compositionend="suggest" />
    <div v-if="matches.length" class="menu-panel" role="listbox" aria-label="标签建议">
      <button v-for="(t, i) in matches" :key="t" type="button" class="line" role="option"
        :aria-selected="active === i" @mousedown.prevent @click="choose(t)">
        <Hash /><span class="cut">{{ t }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.memo-input { position: relative }
.memo-input textarea { width: 100%; display: block }
.compact textarea {
  border: 0; padding: 0 3px; background: transparent; font-size: 15px; resize: none;
  box-shadow: none; field-sizing: content; min-height: 54px; max-height: 28vh;
}
.menu-panel { position: absolute; inset: calc(100% + 5px) 0 auto; z-index: 4 }
.menu-panel button { width: 100%; color: var(--muted) }
.menu-panel [aria-selected=true] { background: var(--menu-hover); color: var(--blue) }
.memo-input:not(.compact) .menu-panel { position: static; margin-top: 6px }
</style>
