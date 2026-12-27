<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Editor } from '@tiptap/core'
import { Check } from 'lucide-vue-next'

const props = defineProps<{ editor: Editor }>()
const emit = defineEmits<{ pick: [emoji: string] }>()
const panel = ref<HTMLElement>()
const draft = ref('')
const emojis = [
  '🐭 🐱 🐶 🐰 🦊 🐼 🐻 🐳',
  '😊 😂 🥰 😎 🤔 🥹 😴 🤩',
  '👍 👏 🙌 💪 👀 ❤️ 💛 💜',
  '🌱 🌿 🍀 🌻 🌸 🍁 🍄 🦋',
  '☀️ 🌙 ✨ 🌈 ☁️ ❄️ 🔥 🌊',
  '🍎 🍓 🍋 🍰 🍞 ☕ 🍵 🍻',
  '📝 📚 📌 💡 🎯 ✅ 🔖 📅',
  '🎨 🎵 📷 💻 🚀 ✈️ 🏕️ 🏠',
].join(' ').split(' ')
const single = new RegExp('^\\p{RGI_Emoji}$', 'v')
const custom = computed(() => single.test(draft.value) ? draft.value
  : single.test(draft.value + '\ufe0f') ? draft.value + '\ufe0f' : '')

function position() {
  const { view } = props.editor
  const { left, top, bottom } = view.coordsAtPos(view.state.selection.from)
  const above = top > innerHeight - bottom
  Object.assign(panel.value!.style, {
    left: Math.max(8, Math.min(left - 20, innerWidth - 326)) + 'px',
    top: above ? 'auto' : bottom + 8 + 'px',
    bottom: above ? innerHeight - top + 8 + 'px' : 'auto',
    maxHeight: Math.max(top, innerHeight - bottom) - 16 + 'px',
  })
}
function stop() {
  window.removeEventListener('resize', position)
  document.removeEventListener('scroll', position, true)
}
function toggle(event: ToggleEvent) {
  if (event.newState === 'closed') return stop()
  draft.value = ''
  position()
  window.addEventListener('resize', position)
  document.addEventListener('scroll', position, true)
}
onBeforeUnmount(stop)
function pick(value: string) {
  panel.value!.hidePopover()
  emit('pick', value)
}
function move(event: KeyboardEvent) {
  const step = { ArrowDown: 8, ArrowUp: -8, ArrowRight: 1, ArrowLeft: -1 }[event.key]
  if (!step) return
  event.preventDefault()
  const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll('button'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  buttons[(index + step + buttons.length) % buttons.length].focus()
}
</script>

<template>
  <div ref="panel" popover class="menu-panel emoji-picker" role="group" aria-label="选择表情" @beforetoggle="toggle">
    <div class="emoji-grid" @keydown="move">
      <button v-for="(emoji, index) in emojis" :key="emoji"
        :autofocus="!index" :tabindex="index ? -1 : 0" @click="pick(emoji)">{{ emoji }}</button>
    </div>
    <form class="r" @submit.prevent="custom && pick(custom)">
      <input v-model.trim="draft" class="sp" placeholder="输入或粘贴一个表情" aria-label="自定义表情" />
      <button class="square blue" title="使用表情" :disabled="!custom"><Check :size="17" /></button>
    </form>
  </div>
</template>

<style scoped>
.emoji-picker {
  inset: auto;
  margin: 0;
  width: min(318px, 100vw - 16px);
  overscroll-behavior: contain;
  font: 13px system-ui;
}
.emoji-grid { display: grid; grid-template-columns: repeat(8, 1fr) }
.emoji-grid button { height: 37px; border-radius: 8px; font-size: 22px; text-align: center }
.emoji-grid button:is(:hover, :focus-visible) { background: var(--menu-hover) }
form { gap: 4px; margin: 5px 4px 4px; padding-top: 9px; border-top: 1px solid var(--border) }
form input { background: var(--hover); border: 0; padding: 8px 10px; border-radius: 8px }
</style>
