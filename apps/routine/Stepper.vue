<script setup lang="ts">
const n = defineModel<number>({ required: true })
defineProps<{ label: string; max?: number; fraction?: boolean; unit?: string }>()
</script>

<template>
  <div class="r stepper">
    <button type="button" aria-label="减少" :disabled="n <= 1" @click="n--">−</button>
    <input v-model="n" type="number" :step="fraction ? 'any' : 1" :min="fraction ? 0.001 : 1" :max="max" :aria-label="label" required />
    <span>{{ unit }}</span>
    <button type="button" aria-label="增加" :disabled="max !== undefined && n >= max" @click="n++">＋</button>
  </div>
</template>

<style scoped>
.stepper { flex: 1; min-width: 0; gap: 8px; }
.stepper button { border-radius: 9px; width: 36px; height: 34px; text-align: center; font-size: 20px; color: var(--blue); background: var(--wash); }
.stepper input[type=number] { width: 48px; flex: 1; text-align: center; padding: 7px 0; }
input::-webkit-inner-spin-button { appearance: none; }
</style>
