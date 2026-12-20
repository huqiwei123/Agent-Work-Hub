<script setup lang="ts">
import { computed, reactive } from 'vue'
import type { Pomodoro } from '../../packages/shared/widgets'
import { call, useHub } from './store'

const props = defineProps<{ id: string; settings: Pomodoro }>()
const s = useHub()
const draft = reactive({ ...props.settings })
const fields = [
  { key: 'cycles', label: '每组循环', unit: '轮' },
  { key: 'short', label: '短休息', unit: '分钟' },
  { key: 'long', label: '长休息', unit: '分钟' },
] as const
const changed = computed(() => fields.some(({ key }) => draft[key] !== props.settings[key]))

function save() {
  call('tell', props.id, 'pomodoro', { ...draft }).catch(s.fail)
}
</script>

<template>
  <form aria-label="番茄时钟配置" @submit.prevent="save">
    <label v-for="field in fields" :key="field.key">
      {{ field.label }}
      <input
        v-model.number="draft[field.key]"
        type="number"
        required
        min="1"
        :max="field.key === 'cycles' ? Number.MAX_SAFE_INTEGER : 1440"
        :aria-label="field.label"
      />
      <span class="muted">{{ field.unit }}</span>
    </label>
    <button class="btn primary" :disabled="!changed">保存</button>
  </form>
</template>

<style scoped>
form {
  display: grid;
  gap: 18px;
  padding: 12px;
}
label {
  display: grid;
  grid-template-columns: 1fr 86px 2em;
  align-items: center;
  gap: 10px;
}
input {
  text-align: center;
  font-variant-numeric: tabular-nums;
}
button {
  justify-self: end;
}
</style>
