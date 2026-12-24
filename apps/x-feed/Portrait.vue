<script setup lang="ts">
import { computed } from 'vue'
import type { Author } from '../../packages/shared/feed'
import FeedPortrait from '../../packages/ui/FeedPortrait.vue'
import { avatarTiles } from './discovery'

const props = defineProps<{ author?: Pick<Author, 'name' | 'avatar'> & { handle?: string }; size?: number }>()
const position = computed(() => {
  const tile = avatarTiles.get(props.author?.handle?.toLowerCase() || '')
  if (tile === undefined) return
  return (tile % 16) * 100 / 15 + '% ' + Math.floor(tile / 16) * 100 / 15 + '%'
})
</script>

<template>
  <FeedPortrait :author="author" :size="size">
    <template v-if="position" #default>
      <span class="x-avatar" :style="{ backgroundPosition: position }" />
    </template>
  </FeedPortrait>
</template>

<style scoped>
.x-avatar {
  width: 100%;
  height: 100%;
  background-image: url('./avatars.webp');
  background-size: 1600% 1600%;
}
</style>
