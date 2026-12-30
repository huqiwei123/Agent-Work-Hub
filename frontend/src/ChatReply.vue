<script setup lang="ts">
import { computed } from 'vue'
import ChatActivity from './ChatActivity.vue'
import type { ChatStep } from '../../packages/shared/chatActivity'
import ChatTool from './ChatTool.vue'
import ChatText from './ChatText.vue'
import ChatPicture from './ChatPicture.vue'
import { hasLayout, layoutBody, type ChatLayout } from '../../packages/shared/chatLayout'

const props = defineProps<{ steps?: ChatStep[]; text: string; plain?: boolean; notebook?: boolean; images?: string[]; liveImages?: ChatLayout['liveImages']; pendingSince?: number; total?: number }>()
const emit = defineEmits<{ imageLoad: []; picture: [url: string, src: string] }>()

const output = computed(() => {
  const rich = !props.plain && hasLayout(props.text)
  // Tool offsets refer to the streamed source. Replacing image references can
  // move those offsets into a JSON block, so keep rich answers intact.
  let offset = 0
  const blocks = (props.steps ?? []).filter(step => step.type === 'tool').map(step => {
    const before = rich ? '' : props.text.slice(offset, step.offset)
    if (!rich) offset = step.offset
    return { step, before }
  })
  const rest = rich && props.images?.length
    ? layoutBody({ text: props.text, images: props.images, liveImages: props.liveImages })
    : props.text.slice(offset)
  return { blocks, rest, rich }
})
</script>

<template>
  <div class="chat-output">
    <ChatActivity :steps="steps ?? []" :pending-since="pendingSince" :total="total" :generating="!!text && !plain" />
    <template v-for="({ step, before }, i) in output.blocks" :key="i">
      <ChatText v-if="before" :text="before" :plain="plain" :notebook />
      <ChatTool :name="step.name" :detail="step.detail" :state="step.state" />
    </template>
    <slot />
    <ChatText v-if="output.rest" :text="output.rest" :plain="plain" :notebook="notebook || output.rich"
      :pending="!!pendingSince" @picture="(url, src) => emit('picture', url, src)" @image-load="emit('imageLoad')" />
    <template v-if="!output.rich">
      <ChatPicture v-for="(src, index) in images" :key="src" :src :index @load="emit('imageLoad')" />
    </template>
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
.chat-output .written-title { font-size: 1.45em; line-height: 1.35; margin: .8em 0 .55em }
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
