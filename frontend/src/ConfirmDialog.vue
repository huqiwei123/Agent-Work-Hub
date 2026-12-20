<script setup lang="ts">
import { nextTick, ref } from 'vue'

const dialog = ref<HTMLDialogElement>()
const action = ref('')
const message = ref('')

async function ask(label: string, text: string) {
  action.value = label
  message.value = text
  await nextTick()
  const el = dialog.value!
  el.returnValue = ''
  el.showModal()
  return new Promise<boolean>((resolve) => {
    el.addEventListener('close', () => resolve(el.returnValue === 'accept'), { once: true })
  })
}
defineExpose({ ask })
</script>

<template>
  <dialog ref="dialog" :aria-label="action" @keydown.stop>
    <form method="dialog" class="modal">
      <h2>{{ action }}</h2>
      <p>{{ message }}</p>
      <div class="r fields">
        <span class="sp"></span>
        <button class="btn" autofocus>取消</button>
        <button class="btn primary" value="accept">{{ action }}</button>
      </div>
    </form>
  </dialog>
</template>
