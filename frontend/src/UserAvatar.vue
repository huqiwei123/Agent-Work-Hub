<script setup lang="ts">
import { computed } from 'vue'
import { avatarInitial, avatarPreset } from './avatars'

const props = defineProps<{ name: string; avatar: string }>()
const preset = computed(() => avatarPreset(props.avatar))
</script>
<template>
  <span v-if="preset" aria-hidden="true" class="avatar preset" :data-preset="avatar">
    <img :src="preset.src" :style="preset.position" alt="" draggable="false" />
  </span>
  <img
    v-else-if="avatar.startsWith('data:image/png;base64,')"
    class="avatar"
    :src="avatar"
    alt=""
  />
  <span v-else class="avatar" aria-hidden="true">{{ avatarInitial(name) }}</span>
</template>
<style scoped>
.avatar.preset {
  position: relative;
  overflow: hidden;
  background: var(--bar);
}
.preset img {
  position: absolute;
  width: 400%;
}
</style>
