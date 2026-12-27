<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import I from './Icon.vue'

const props = defineProps<{
  value: string
  fonts?: { family: string; label: string }[]
  label: string
  placeholder: string
  reset?: string
}>()
const emit = defineEmits<{ load: []; choose: [family: string] }>()
const id = useId()
const panel = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const query = ref('')
const choices = computed(() => {
  const term = query.value.trim().toLowerCase()
  return props.fonts?.filter(font => font.label.toLowerCase().includes(term))
})
function open(event: ToggleEvent) {
  if (event.newState !== 'open') return
  query.value = ''
  emit('load')
  nextTick(() => input.value?.focus())
}
function choose(family: string) {
  panel.value?.hidePopover()
  emit('choose', family)
}
function move(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Enter' && event.target === input.value) {
    event.preventDefault()
    if (choices.value?.length) choose(choices.value[0].family)
    return
  }
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
  const items = Array.from(panel.value!.querySelectorAll<HTMLElement>('input,button'))
  const index = items.indexOf(event.target as HTMLElement)
  event.preventDefault()
  items[(index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus()
}
</script>

<template>
  <button class="font-picker" type="button" :aria-label="label" :title="value || placeholder" :popovertarget="id">
    <span class="cut">{{ value || placeholder }}</span><I name="down" :size="15" />
  </button>
  <div :id="id" ref="panel" popover class="menu-panel font-panel" role="dialog" :aria-label="label"
    @toggle="open" @keydown.stop="move">
    <input ref="input" v-model="query" placeholder="搜索系统字体" aria-label="搜索系统字体" autocomplete="off" />
    <div class="font-list scroll">
      <button v-if="reset && !query" type="button" :aria-pressed="!value" @click="choose('')">
        {{ reset }}<I v-if="!value" name="check" :size="16" />
      </button>
      <button v-for="font in choices" :key="font.family" type="button" :title="font.label"
        :aria-pressed="font.family === value" @click="choose(font.family)">
        <span class="cut">{{ font.label }}</span>
        <span class="font-sample" aria-hidden="true" :style="{ fontFamily: JSON.stringify(font.family) }">笔记 Aa</span>
        <I v-if="font.family === value" name="check" :size="16" />
      </button>
      <p v-if="fonts && !choices?.length">{{ fonts.length ? '未找到匹配的字体' : '无法读取系统字体' }}</p>
    </div>
  </div>
</template>

<style scoped>
.font-picker, .font-list button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  font-weight: 400;
}
.font-picker {
  min-width: 0;
  padding: 8px 11px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--paper);
}
.font-panel {
  inset: auto;
  position-area: bottom span-left;
  justify-self: end;
  position-try-fallbacks: flip-block;
  margin: 6px 0;
  width: min(325px, 100vw - 32px);
  font-size: 14px;
}
.font-panel input { width: 100%; margin-bottom: 6px; background: var(--paper); border-color: var(--border) }
.font-panel input::placeholder { color: var(--muted) }
.font-list { overflow: auto; overscroll-behavior: contain; max-height: min(292px, 36vh) }
.font-list button { width: 100%; height: 36px; padding: 0 10px; border-radius: 8px }
.font-list button:is(:hover, :focus-visible) { background: var(--menu-hover) }
.font-list button[aria-pressed=true] { color: var(--blue) }
.font-list p { margin: 10px; text-align: center }
.font-sample { flex: none; margin-left: auto; font-size: 16px }
</style>
