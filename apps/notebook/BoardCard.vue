<script setup lang="ts">
import { computed } from 'vue'
import type { BoardReference } from '../../packages/shared/creative'
import { bounds, resolved } from '../whiteboard/scene'
import ShapeView from '../whiteboard/ShapeView.vue'
import I from './NoteIcon.vue'

const { board, status } = defineProps<{ board?: BoardReference; status: string }>()
const items = computed(() => resolved(board?.elements ?? []))
const viewBox = computed(() => {
  const b = bounds(items.value)
  return [b.x - 32, b.y - 32, b.w + 64, b.h + 64].join(' ')
})
function open() {
  if (board) window.awh.request('open-whiteboard', board.id)
}
</script>

<template>
  <div class="board-card">
    <div class="r heading">
      <I name="board" class="blue" />
      <strong class="sp cut">{{ board ? board.name : status }}</strong>
      <button v-if="board" class="blue" @click="open">打开白板 <span aria-hidden="true">↗</span></button>
    </div>
    <svg v-if="items.length" class="drawing" :viewBox="viewBox" role="img" :aria-label="board?.name">
      <ShapeView v-for="el in items" :key="el.id" :el="el" />
    </svg>
    <div v-else-if="board" class="empty muted">空白画布</div>
  </div>
</template>

<style scoped>
.board-card {
  border-radius: 14px;
  border: 1px solid var(--border);
  overflow: hidden;
  background: var(--paper);
  user-select: none;
  cursor: default;
}
.heading { gap: 9px; padding: 9px 15px; font: 14px/1.6 system-ui, sans-serif }
.heading button { font-size: 13px; white-space: nowrap }
.heading button:hover { text-decoration: underline }
.drawing, .empty {
  border-top: 1px solid var(--border);
  background: radial-gradient(light-dark(#ced5e3, #394357) 1px, transparent 1px) center / 18px 18px
    light-dark(#fbfcff, #171e2b);
}
.drawing { display: block; width: 100%; min-height: 130px; max-height: min(48vh, 420px); pointer-events: none }
.empty { text-align: center; font-size: 14px; padding: 32px }
</style>
