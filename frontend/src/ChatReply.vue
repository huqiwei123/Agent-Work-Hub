<script setup lang="ts">
import { computed } from 'vue'
import ChatActivity from './ChatActivity.vue'
import type { ChatStep } from '../../packages/shared/chatActivity'
import ChatTool from './ChatTool.vue'
import ChatText from './ChatText.vue'
import ChatPicture from './ChatPicture.vue'

const props = defineProps<{ steps?: ChatStep[]; text: string; plain?: boolean; images?: string[]; pendingSince?: number; total?: number }>()
defineEmits<{ imageLoad: [] }>()

const output = computed(() => {
  let offset = 0
  const blocks = (props.steps ?? []).filter(step => step.type === 'tool').map(step => {
    const before = props.text.slice(offset, step.offset)
    offset = step.offset
    return { step, before }
  })
  return { blocks, rest: props.text.slice(offset) }
})
</script>

<template>
  <div class="chat-output">
    <ChatActivity :steps="steps ?? []" :pending-since="pendingSince" :total="total" :generating="!!text && !plain" />
    <template v-for="({ step, before }, i) in output.blocks" :key="i">
      <ChatText v-if="before" :text="before" :plain="plain" />
      <ChatTool :name="step.name" :detail="step.detail" :state="step.state" />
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
.chat-output .branch {
  margin-left: 7px;
  padding: 4px 0 4px 16px;
  border-left: 2px solid var(--border);
  color: var(--muted);
  max-height: 400px;
  overflow: auto;
}
</style>
