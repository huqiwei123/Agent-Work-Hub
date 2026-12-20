<script setup lang="ts">
import { computed } from 'vue'
import { scenes, type Habit } from '../shared/routine'

const props = defineProps<{ habit: Pick<Habit, 'icon' | 'color' | 'scene'> }>()
const byIcon = ['海浪', '山林', '晨光', '山林', '花园', '星夜', '旋律', '山林', '晨光'] as const
const scene = computed(() => props.habit.scene ?? (typeof props.habit.icon === 'number' ? byIcon[props.habit.icon] : undefined))
const position = computed(() => {
  // Two columns, three rows. Inset each crop slightly to avoid bleeding at fractional scales.
  const i = scenes.indexOf(scene.value!)
  return (i % 2 ? '98.6%' : '1.4%') + ' ' + ['0.75%', '50%', '99.25%'][Math.floor(i / 2)]
})
</script>

<template>
  <div v-if="scene" aria-hidden="true" class="habit-art" :data-scene="scene"
    :style="{ '--art-color': habit.color, '--art-position': position }" />
</template>

<style scoped>
.habit-art {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
  background: linear-gradient(105deg, transparent 4%, color-mix(in srgb, var(--art-color) 11%, transparent));
}
.habit-art::after {
  content: '';
  position: absolute;
  right: var(--art-offset, 0);
  height: 100%;
  aspect-ratio: 3;
  background: url('./routine-scenes.webp') var(--art-position) / 206% 309% no-repeat;
  mask: linear-gradient(90deg, transparent 7%, black 75%, var(--art-edge, black));
}
</style>
