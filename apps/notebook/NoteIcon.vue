<script setup lang="ts">
import I from '../../packages/ui/Icon.vue'
defineProps<{ name: string; size?: number }>()
const paths: Record<string, string> = {
  archive: 'M3 4h18v5H3zM5 9v10q0 1 1 1h12q1 0 1-1V9M10 13h4',
  calendarGrid: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M7 14h1m4 0h1m4 0h.1M7 17.5h1m4 0h1',
  graph: 'M12 3a3 3 0 1 0 .01 0 M5 15a3 3 0 1 0 .01 0 M19 15a3 3 0 1 0 .01 0 M10.5 8.6l-4 6.8 M13.5 8.6l4 6.8 M8 18h8',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14M10 10v7m4-7v7',
  brush: 'm9 14 9-11q3-2 3 2L11 16m0 0q0 5-9 5c4-2 0-8 7-7z',
  image: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 4-5 5 6M9 8a1 1 0 1 0 .01 0',
  cards: 'M7 17H4q-2 0-2-2V5q0-2 2-2h11q2 0 2 2v2M9 8h11q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2M11 13h7m-7 4h4',
  board: 'M3 4h18v13H3zM12 17v4m-4 0h8M7 12l3-3 3 3 4-5',
  undo: 'M4 11h11a5 5 0 0 1 0 10h-4M4 11l5-5m-5 5 5 5',
  redo: 'M20 11H9a5 5 0 0 0 0 10h4m7-10-5-5m5 5-5 5',
  marker: 'M3 21h13m-9-4 6-6 4 4-6 6H7zM13 11l-1-1 7-7 3 3-6 8',
}
</script>

<template>
  <svg v-if="paths[name]" :width="size || 18" :height="size || 18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.75" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
  <I v-else :name="name" :size="size" />
</template>
