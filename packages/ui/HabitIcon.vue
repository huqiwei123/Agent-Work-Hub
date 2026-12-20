<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ icon: number | string; color?: string; size?: number }>()
// Atlas order preserves the nine original numeric IDs and the emoji stored by the assistant.
const glyphs = ['💧', '📖', '🌅', '👟', '🪷', '📓', '🎧', '🌱', '⭐',
  '🎸', '🪴', '⏰', '🏃', '🏊', '🧘', '🏋', '🚲', '☕']
const index = computed(() => typeof props.icon === 'number' ? props.icon : glyphs.indexOf([...props.icon][0]))
</script>

<template>
  <i v-if="index >= 0" aria-hidden="true" class="habit-icon" :class="{ 'activity-icon': index >= 9 }" :style="{
    width: (size ?? 46) + 'px',
    backgroundPosition: (index % 3 * 50) + '% ' + (Math.floor(index % 9 / 3) * 50) + '%',
  }" />
  <i v-else aria-hidden="true" class="habit-icon badge" :style="{
    width: (size ?? 46) + 'px', fontSize: (size ?? 46) * .68 + 'px', '--accent': color,
  }">{{ icon }}</i>
</template>

<style scoped>
.habit-icon {
  display: inline-block;
  flex: none;
  aspect-ratio: 1;
  background: url('./routine-icons.webp') no-repeat 0 0 / 300% 300%;
}
.activity-icon { background-image: url('./routine-activities.webp'); }
.badge {
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  font-style: normal;
  line-height: 1;
  background: color-mix(in srgb, var(--accent) 13%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 14%, transparent);
}
</style>
