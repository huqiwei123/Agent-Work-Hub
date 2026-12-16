<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Author } from '../../packages/shared/feed'
const props = defineProps<{ author?: Author; size?: number }>()
const failed = ref(false)
watch(
  () => props.author?.avatar,
  () => (failed.value = false)
)
</script>
<template>
  <span
    class="portrait"
    :style="{ width: (size || 40) + 'px', fontSize: (size || 40) * 0.4 + 'px' }"
  >
    <img
      v-if="!failed && author?.avatar?.startsWith('https://pbs.twimg.com/')"
      :src="author.avatar"
      loading="lazy"
      referrerpolicy="no-referrer"
      alt=""
      @error="failed = true"
    />
    <template v-else>{{ Array.from(author?.name || 'X')[0] }}</template>
  </span>
</template>
<style scoped>
.portrait {
  border-radius: 50%;
  aspect-ratio: 1;
  display: inline-grid;
  place-items: center;
  flex: none;
  overflow: hidden;
  font-weight: 650;
  background: linear-gradient(135deg, #405daa, #152445);
  color: white;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
