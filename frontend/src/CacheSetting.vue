<script setup lang="ts">
defineProps<{ bytes: number; label: string; busy?: boolean }>()
defineEmits<{ clear: [] }>()

function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}
</script>

<template>
  <div class="setting">
    <span>缓存大小<small><slot /></small></span>
    <div class="flex">
      <output :aria-label="label">{{ size(bytes) }}</output>
      <button class="btn danger" :disabled="!bytes && !busy" @click="$emit('clear')">清除所有缓存</button>
    </div>
  </div>
</template>
