<script setup lang="ts">
import { Dumbbell } from 'lucide-vue-next'
import { vLoop } from './loop'
import type { Entry } from './fitness'
defineProps<{ item: Entry; loop?: boolean }>()
</script>

<template>
  <span v-if="item.video && loop" :key="item.video" v-loop class="preview motion" :data-src="item.video" />
  <span v-else class="preview">
    <video v-if="item.video" :src="item.video + '#t=0.1'" preload="metadata" muted playsinline draggable="false" />
    <span v-else-if="item.poster != null" class="poster" :class="{ stretch: item.poster >= 4 }"
      :style="{ backgroundPosition: (item.poster % 2) * 100 + '% ' + Math.floor(item.poster / 2) % 2 * 100 + '%' }" />
    <img v-else-if="item.image" :src="item.image" alt="" draggable="false" />
    <Dumbbell v-else />
  </span>
</template>

<style scoped>
.preview {
  display: grid; place-items: center; overflow: hidden; aspect-ratio: 3 / 2; border-radius: 9px;
  background: var(--tint); color: var(--blue); flex: none;
}
.preview :deep(video), .preview :deep(canvas), .preview > :is(img, span) { width: 100%; height: 100%; min-height: 0; object-fit: contain }
.motion { background: var(--soft); grid-template: minmax(0, 1fr) / minmax(0, 1fr) }
.motion :deep(canvas), .motion :deep(video) { grid-area: 1 / 1 }
.preview :deep(video) { background: #101217; pointer-events: none }
.exercises .preview :deep(:is(video, canvas)), .library .detail .preview :deep(:is(video, canvas)) { object-fit: cover }
.poster { background: url('./exercises.webp') no-repeat; background-size: 200% 200% }
.poster.stretch { background-image: url('./stretch.webp') }
</style>
