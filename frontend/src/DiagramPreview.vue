<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { Maximize, Minus, Plus, X } from 'lucide-vue-next'
import { useHub } from './store'

const props = defineProps<{ title: string; width: number; height: number }>()
const hub = useHub()
const dialog = ref<HTMLDialogElement>()
const viewport = ref<HTMLDivElement>()
const id = useId()
const scale = ref(1)

async function open() {
  if (hub.modal || hub.diagramId) return
  scale.value = 1
  hub.diagramId = id
  await nextTick()
  dialog.value?.showModal()
}
function close() {
  if (hub.diagramId !== id) return
  dialog.value?.close()
  hub.diagramId = ''
}
watch(() => hub.modal || hub.page, value => { if (value) close() })
onBeforeUnmount(close)
defineExpose({ open })

async function zoom(value: number) {
  const el = viewport.value!
  const x = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth
  const y = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight
  scale.value = Math.min(4, Math.max(.1, value))
  await nextTick()
  el.scrollTo(x * el.scrollWidth - el.clientWidth / 2, y * el.scrollHeight - el.clientHeight / 2)
}
function fit() {
  const el = viewport.value!
  scale.value = Math.min(el.clientWidth / props.width, el.clientHeight / props.height, 4)
}
</script>

<template>
  <slot />
  <Teleport v-if="hub.diagramId === id" to="body">
    <dialog ref="dialog" class="diagram-preview" :aria-label="title + '预览'" @keydown.stop @cancel.prevent="close" @click.self="close">
      <div class="bar r">
        <strong class="sp cut" :title="title">{{ title }}</strong>
        <button title="缩小" :disabled="scale <= .1" @click="zoom(scale / 1.25)"><Minus /></button>
        <button class="scale" title="恢复原始大小" @click="zoom(1)">{{ Math.round(scale * 100) }}%</button>
        <button title="放大" :disabled="scale >= 4" @click="zoom(scale * 1.25)"><Plus /></button>
        <button title="查看全图" @click="fit"><Maximize /></button>
        <button class="close" title="关闭预览" @click="close"><X /></button>
      </div>
      <div ref="viewport" class="viewport scroll" tabindex="0" autofocus aria-label="图形预览">
        <div class="canvas" :style="{ width: width * scale + 'px', height: height * scale + 'px' }"><slot /></div>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.diagram-preview:modal {
  display: flex;
  flex-direction: column;
  width: 92vw;
  height: 90vh;
  max-height: 90vh;
  overflow: hidden;
}
.bar {
  flex: none;
  padding: 10px 16px;
  gap: 4px;
}
.bar strong { min-width: 0; font-size: 16px; }
.bar button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
}
.bar button:hover { background: var(--menu-hover); }
.bar svg { width: 17px; height: 17px; }
.bar .scale { width: 52px; font-size: 13px; font-variant-numeric: tabular-nums; }
.bar .close { margin-left: 12px; }
.viewport {
  display: flex;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  margin: 0 12px 12px;
  border-radius: 12px;
  outline-offset: -2px;
  background: radial-gradient(light-dark(#d6deec, #394357) 1px, transparent 1px) center / 16px 16px
    light-dark(#fbfcff, #171e2b);
}
.canvas { margin: auto; flex: none; }
.canvas :slotted(svg), .canvas :deep(svg.mind-drawing) { display: block; width: 100%; height: 100%; }
</style>
