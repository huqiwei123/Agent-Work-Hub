<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import ZoomControls from '../../packages/ui/ZoomControls.vue'

const props = defineProps<{ sources: string[]; start: number }>()
defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const photo = ref<HTMLImageElement>()
const index = ref(props.start)
const failed = ref(false)
function step(delta: number) {
  const count = props.sources.length
  if (count < 2) return
  failed.value = false
  index.value = (index.value + delta + count) % count
}
onMounted(() => dialog.value!.showModal())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="photo-preview" aria-label="图片预览" closedby="any" data-awh-preview="true"
      @close="$emit('close')" @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)">
      <div class="photo-tools">
        <template v-if="sources.length > 1">
          <button title="上一张" @click="step(-1)"><ChevronLeft /></button>
          <span aria-live="polite">{{ index + 1 }} / {{ sources.length }}</span>
          <button title="下一张" @click="step(1)"><ChevronRight /></button>
        </template>
        <div class="space"></div>
        <ZoomControls v-if="!failed" :photo />
        <button title="关闭预览" autofocus @click="dialog?.close()"><X /></button>
      </div>
      <div class="stage">
        <span v-if="failed" role="status">图片加载失败</span>
        <img v-else :key="index" ref="photo" :src="sources[index]" :alt="'正文图片 ' + (index + 1)"
          draggable="false" @error="failed = true" />
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.photo-preview:modal {
  color-scheme: dark;
  color: #f4f6fc;
  background-color: #10141deb;
  width: min(1280px, 96vw);
  height: 94vh;
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  user-select: none;
}
.photo-tools { display: flex; align-items: center; gap: 2px; padding: 8px 0 }
.photo-tools span { font-variant-numeric: tabular-nums; padding: 0 4px }
.space { flex: 1 }
.photo-tools :deep(button) {
  color: inherit;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
}
.photo-tools :deep(button:enabled:hover) { background: #ffffff20 }
.photo-tools :deep(svg) { width: 18px; height: 18px }
.stage {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  background: #090b1099;
  border-radius: 12px;
}
.stage img { max-width: 100%; max-height: 100% }
</style>
