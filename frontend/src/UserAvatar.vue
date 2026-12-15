<script setup lang="ts">
import { computed } from 'vue'
import { avatarInitial, presets } from './avatars'

const props = defineProps<{ name: string; avatar: string }>()
const preset = computed(() => presets.get(props.avatar))
</script>
<template>
  <span v-if="preset" aria-hidden="true" class="avatar preset" :data-preset="preset.id">
    <img src="/avatars.png" :style="{ transform: preset.position }" alt="" draggable="false" />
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
  top: 0;
  left: 0;
  width: 400%;
  height: 400%;
}
</style>
