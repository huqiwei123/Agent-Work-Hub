<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAgent } from './agent'

const a = useAgent()
const props = defineProps<{ chat: typeof a.selected }>()
const emit = defineEmits<{ close: [] }>()
const input = ref<HTMLInputElement>()
const name = ref(props.chat.title)
onMounted(() => input.value?.select())

function save() {
  const title = name.value.trim()
  if (title && title !== props.chat.title) a.updateChat(props.chat, { title })
  emit('close')
}
function leave(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) emit('close')
}
</script>

<template>
  <div class="r title-editor" @focusout="leave" @keydown.esc.stop="!$event.isComposing && emit('close')">
    <input
      ref="input"
      v-model="name"
      aria-label="对话标题"
      maxlength="60"
      @keydown.enter="!$event.isComposing && save()"
    />
    <button class="blue" @click="save">保存</button>
  </div>
</template>

<style scoped>
.title-editor {
  min-width: 0;
  width: min(100%, 360px);
  gap: 8px;
}
.title-editor input {
  flex: 1;
  height: 32px;
  padding: 0 9px;
  outline-offset: -2px;
}
.title-editor button {
  flex: none;
  min-height: 32px;
  padding: 0 4px;
}
</style>
