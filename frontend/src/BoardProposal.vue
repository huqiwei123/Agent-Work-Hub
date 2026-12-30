<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AppCall } from '../../packages/shared/model'
import { boardFromArgs } from '../../apps/whiteboard/draft'
import { bounds } from '../../apps/whiteboard/scene'
import ShapeView from '../../apps/whiteboard/ShapeView.vue'
import DiagramPreview from './DiagramPreview.vue'
import I from '../../packages/ui/Icon.vue'

const { args, busy } = defineProps<{ args: AppCall['args']; busy: boolean }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const board = computed(() => boardFromArgs(args))
const box = computed(() => bounds(board.value.elements))
const preview = ref<InstanceType<typeof DiagramPreview>>()
</script>

<template>
  <section class="chatcard board-proposal" aria-label="白板草稿">
    <div class="r">
      <strong class="sp cut" :title="board.name">{{ board.name }}</strong>
      <button v-if="board.elements.length" class="zoom" title="放大预览" aria-haspopup="dialog"
        @click="preview?.open()"><I name="expand" :size="16" /></button>
    </div>
    <div class="drawing">
      <DiagramPreview v-if="board.elements.length" ref="preview" :title="board.name" :width="box.w + 48" :height="box.h + 48">
        <svg :viewBox="[box.x - 24, box.y - 24, box.w + 48, box.h + 48].join(' ')" role="img" :aria-label="args.kind + '预览'">
          <ShapeView v-for="el in board.elements" :key="el.id" :el="el" />
        </svg>
      </DiagramPreview>
      <p v-else class="muted">空白画布</p>
    </div>
    <div class="r actions">
      <button class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="btn primary" :disabled="busy" @click="emit('confirm')">确认创建</button>
    </div>
  </section>
</template>

<style scoped>
.board-proposal { min-width: 0; padding: 12px }
.board-proposal .zoom { width: 28px; height: 28px; margin: 0; border-radius: 7px }
.zoom:hover { background: var(--tint); color: var(--blue) }
.drawing {
  background: radial-gradient(light-dark(#d6deec, #394357) 1px, transparent 1px) center / 16px 16px
    light-dark(#fbfcff, #171e2b);
  outline: 1px solid var(--border);
  border-radius: 10px;
  margin: 9px 0 12px;
  overflow: auto;
  max-height: min(46vh, 440px);
  text-align: center;
}
.drawing svg { display: block; width: 100%; max-height: inherit }
.drawing p { padding: 28px 0 }
.actions { gap: 8px; justify-content: end }
.actions .btn { margin: 0; width: auto }
</style>
