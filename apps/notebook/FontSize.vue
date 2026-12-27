<script setup lang="ts">
import { fontSizes } from './book'

defineProps<{ label: string; reset: string; canReset: boolean }>()
const size = defineModel<number>({ required: true })
const emit = defineEmits<{ commit: []; reset: [] }>()
</script>

<template>
  <div class="note-size">
    <input v-model.number="size" type="range" :aria-label="label" :aria-valuetext="size + ' px'"
      :min="fontSizes.min" :max="fontSizes.max" @keydown.up.stop @keydown.down.stop @change="emit('commit')" />
    <output>{{ size }} px</output>
    <button type="button" :disabled="!canReset" @click="emit('reset')">{{ reset }}</button>
  </div>
</template>

<style scoped>
.note-size { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 400; white-space: nowrap }
.note-size input { flex: 1; width: 0; margin: 0; padding: 0; border: 0; background: none; accent-color: var(--blue); cursor: pointer }
output { font-variant-numeric: tabular-nums }
button { color: var(--blue); padding: 5px 0 }
button:disabled { color: var(--muted); opacity: 1 }
</style>
