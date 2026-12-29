<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ChatStep } from '../../packages/shared/chatActivity'
import ChatTool from './ChatTool.vue'
import ChatText from './ChatText.vue'
import ChatPicture from './ChatPicture.vue'

const props = defineProps<{ steps?: ChatStep[]; text: string; plain?: boolean; images?: string[] }>()
defineEmits<{ imageLoad: [] }>()
const now = ref(Date.now())
watch(() => {
  const last = props.steps?.at(-1)
  return last?.type === 'thought' && last.seconds === undefined ? last.start : undefined
}, (start, _, cleanup) => {
  if (start === undefined) return
  now.value = Date.now()
  const timer = setInterval(() => { now.value = Date.now() }, 1000)
  cleanup(() => clearInterval(timer))
}, { immediate: true })

const output = computed(() => {
  let offset = 0
  const blocks = (props.steps ?? []).map(step => {
    const before = props.text.slice(offset, step.offset)
    offset = step.offset
    return { step, before }
  })
  return { blocks, rest: props.text.slice(offset) }
})
</script>

<template>
  <div class="chat-output">
    <template v-for="({ step, before }, i) in output.blocks" :key="i">
      <ChatText v-if="before" :text="before" :plain="plain" />
      <ChatTool v-if="step.type === 'tool'" :name="step.name" :detail="step.detail" :state="step.state" />
      <details v-else class="thought" :class="{ expandable: !!step.summary }">
        <summary :tabindex="step.summary ? 0 : -1" :aria-disabled="!step.summary" @click="!step.summary && $event.preventDefault()">
          {{ step.seconds === undefined ? 'Thinking ' + Math.floor((now - step.start) / 1000) + 's...' : 'Thought for ' + step.seconds + 's' }}
        </summary>
        <div v-if="step.summary" class="branch scroll"><ChatText :text="step.summary" summary /></div>
      </details>
    </template>
    <slot />
    <ChatText v-if="output.rest" :text="output.rest" :plain="plain" />
    <ChatPicture v-for="(src, index) in images" :key="src" :src :index @load="$emit('imageLoad')" />
  </div>
</template>

<style>
.chat-output, .chat-question {
  line-height: 1.5;
  overflow-wrap: anywhere;
  user-select: text;
  unicode-bidi: plaintext;
}
.agent .chat .message .bubble.chat-question, .chat-question {
  color: inherit;
  font-size: inherit;
  margin: 12px 0 22px auto;
  width: fit-content;
  max-width: 95%;
  padding: 10px 14px;
  border-radius: 8px 8px 4px 8px;
  background: light-dark(#0000000d, #0000004d);
  white-space: pre-wrap;
}
.chat-output { min-width: 0; white-space: normal }
.chat-output :is(.thought, .tool-call) { margin: 8px 0; font-size: 13px }
.chat-output .thought summary {
  list-style: none;
  cursor: pointer;
  padding: 4px 0;
  color: color-mix(in srgb, currentColor 84%, transparent);
  font-weight: 500;
}
.chat-output .thought:not(.expandable) summary { cursor: text }
.chat-output .thought.expandable summary:hover { color: var(--blue) }
.chat-output .branch {
  margin-left: 7px;
  padding: 4px 0 4px 16px;
  border-left: 2px solid var(--border);
  color: var(--muted);
  max-height: 400px;
  overflow: auto;
}
.chat-output .thought .branch { padding-left: 24px }
</style>
