<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { profileImage, type Author } from '../shared/feed'

const props = defineProps<{ author?: Pick<Author, 'name' | 'avatar'>; size?: number }>()
const original = computed(() => profileImage(props.author?.avatar))
const src = ref<string>()
watch(
  original,
  (url) => {
    src.value = url?.replace(/_normal(?=\.[a-z]+(?:\?|$))/i, '_200x200')
  },
  { immediate: true }
)
function fallback() {
  src.value = src.value === original.value ? undefined : original.value
}
</script>
<template>
  <span
    class="portrait"
    :style="{ width: (size || 40) + 'px', fontSize: (size || 40) * 0.4 + 'px' }"
  >
    <img
      v-if="src"
      :key="src"
      :src="src"
      crossorigin="anonymous"
      loading="lazy"
      referrerpolicy="no-referrer"
      alt=""
      @error="fallback"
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
  min-width: 0;
  min-height: 0;
  object-fit: cover;
}
</style>
