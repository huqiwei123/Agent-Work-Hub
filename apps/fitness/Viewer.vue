<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { setViewerOpen } from './loop'

defineProps<{ title: string; src: string; image?: boolean }>()
defineEmits<{ close: [] }>()
const video = ref<HTMLVideoElement>()
const failed = ref(false)
onMounted(() => setViewerOpen(true))
onUnmounted(() => setViewerOpen(false))

function seek(event: KeyboardEvent) {
  const player = video.value
  if (!player) return
  event.preventDefault()
  player.currentTime = Math.max(0, Math.min(player.duration || Infinity, player.currentTime + (event.key === 'ArrowLeft' ? -5 : 5)))
}
</script>

<template>
  <DeskDialog :title :width="900" @close="$emit('close')">
    <img v-if="image" :src :alt="title" />
    <p v-else-if="failed" role="alert">无法播放视频，请检查文件或更换视频编码。</p>
    <video v-else ref="video" :src controls autoplay playsinline autofocus
      @keydown.left="seek" @keydown.right="seek" @error="failed = true" />
  </DeskDialog>
</template>

<style scoped>
video, img { width: 100%; max-height: 75vh; object-fit: contain; border-radius: 12px }
video { background: black }
</style>
