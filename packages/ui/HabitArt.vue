<script setup lang="ts">
import { computed } from 'vue'
import { habitScene, scenes, type Habit } from '../shared/routine'
import HabitIcon from './HabitIcon.vue'

const props = defineProps<{ habit: Habit }>()
const scene = computed(() => habitScene(props.habit))
const index = computed(() => scenes.indexOf(scene.value))
const position = computed(() => {
  // Two columns, three rows. Inset each crop slightly to avoid bleeding at fractional scales.
  const i = index.value % 6
  return (i % 2 ? '98.6%' : '1.4%') + ' ' + ['0.75%', '50%', '99.25%'][Math.floor(i / 2)]
})
</script>

<template>
  <div aria-hidden="true" class="habit-art" :data-scene="scene" :data-sheet="Math.floor(index / 6)"
    :style="{ '--art-color': habit.color, '--art-position': position }">
    <span v-if="scene === '主题图标'" class="subject">
      <HabitIcon :icon="habit.icon" :color="habit.color" :size="54" />
    </span>
  </div>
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
.habit-art::after, .subject {
  position: absolute;
  right: var(--art-offset, 0);
  height: 100%;
  aspect-ratio: 3;
  mask: linear-gradient(90deg, transparent 6%, black 52% 79%, var(--art-edge, black));
}
.habit-art:not([data-scene="主题图标"])::after {
  content: '';
  background: url('./routine-scenes.webp') var(--art-position) / 206% 309% no-repeat;
}
.habit-art[data-sheet="1"]::after { background-image: url('./routine-health.webp'); }
.habit-art[data-sheet="2"]::after { background-image: url('./routine-daily.webp'); }
.habit-art[data-sheet="3"]::after { background-image: url('./routine-focus.webp'); }
.habit-art[data-sheet="4"]::after { background-image: url('./routine-movement.webp'); }
.subject {
  display: grid;
  place-items: center;
  background: radial-gradient(ellipse at 70% 125%, var(--art-color), transparent 70%);
}
.subject .habit-icon { margin-left: 34%; transform: rotate(-10deg); }
</style>
