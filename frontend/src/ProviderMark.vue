<script setup lang="ts">
import type { Connection } from '../../packages/shared/agent'
import { Orbit } from 'lucide-vue-next'

defineProps<{ connection?: Connection }>()
</script>

<template>
  <svg v-if="connection?.kind === 'claude'" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path v-for="i in 12" :key="i" d="M11 12 11.4 1 13.5 1 13 12Z" :transform="'rotate(' + i * 30 + ' 12 12)'" fill="#d97757" />
  </svg>
  <svg v-else-if="connection?.kind === 'codex' || connection?.model.startsWith('gpt-')" viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
    <path v-for="i in 6" :key="i" d="M8.8 13.85V6.8a5.5 5.5 0 0 1 10.7-1.75" :transform="'rotate(' + i * 60 + ' 12 12)'"
      stroke="currentColor" stroke-width="1.45" stroke-linecap="round" fill="none" />
  </svg>
  <Orbit v-else :size="14" />
</template>
