<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  alignments,
  columns,
  height,
  moveWidget,
  occupies,
  type Placement,
  type WidgetId,
} from '../../packages/shared/widgets'
import I from '../../packages/ui/Icon.vue'
import { catalog } from './widgetCatalog'
import WidgetCard from './WidgetCard.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import { resetCard, tiltCard } from './cardEffects'
import { useHub } from './store'

const s = useHub()
const draft = ref<Placement[]>()
const widgetGrid = ref<HTMLElement>()
const source = ref<WidgetId>()
const target = ref<Placement>()
const saving = ref(false)
const library = computed(() => new Map(catalog(s.apps).map((widget) => [widget.id, widget])))
const visible = computed(() =>
  (draft.value ?? s.widgets).flatMap((placement) => {
    const widget = library.value.get(placement.id)
    return widget ? [{ ...placement, widget }] : []
  })
)
const free = computed(() => {
  if (!draft.value) return []
  const end = Math.max(0, ...visible.value.map((w) => Math.floor(w.slot / 2) + height(w.id)))
  return Array.from({ length: (end + 1) * 2 }, (_, i) => i).filter(
    (i) => !visible.value.some((w) => occupies(w, i))
  )
})
function position(slot: number, id?: WidgetId) {
  return { '--col': 1 + (slot % 2), '--row': Math.floor(slot / 2) + 1,
    '--rows': id ? height(id) : 1, '--cols': id ? columns(id) : 1 }
}
function finishDrag() {
  source.value = undefined
  target.value = undefined
}
function cancel() {
  draft.value = undefined
  finishDrag()
}
function edit() {
  draft.value = s.widgets.slice()
}
function remove(id: WidgetId) {
  if (!draft.value || saving.value) return
  draft.value = draft.value.filter((item) => item.id !== id)
  widgetGrid.value?.focus({ preventScroll: true })
}
function escape(event: KeyboardEvent) {
  if (!draft.value || saving.value) return
  event.stopPropagation()
  cancel()
}
watch(() => s.widgets, cancel)
function drag(event: DragEvent, id: WidgetId) {
  if (!event.dataTransfer || saving.value) return
  source.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', id)
}
function destination(event: DragEvent, slot: number): Placement | undefined {
  const id = source.value
  if (!id) return
  if (columns(id) === 2) return { id, slot: slot - slot % 2 }
  if (library.value.get(id)?.size !== 'small') return { id, slot }
  const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const x = (event.clientX - left) / width
  return { id, slot, align: x < 1 / 3 ? 'start' : x < 2 / 3 ? 'center' : 'end' }
}
function drop(event: DragEvent, slot: number) {
  const to = destination(event, slot)
  if (draft.value && to && !saving.value)
    draft.value = moveWidget(draft.value, to.id, to.slot, to.align)
  finishDrag()
}
function keyboard(e: KeyboardEvent, item: Placement) {
  if (!draft.value || saving.value) return
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }
  if (!Object.hasOwn(steps, e.key)) return
  e.preventDefault()
  const grid = (e.currentTarget as HTMLElement).closest('.widget-grid')!
  const compact = getComputedStyle(grid).gridTemplateColumns.split(' ').length === 1
  const step = steps[e.key]
  if (!compact && columns(item.id) === 2 && Math.abs(step) === 1) return
  if (Math.abs(step) === 1 && library.value.get(item.id)?.size === 'small') {
    const align = alignments[alignments.indexOf(item.align ?? 'start') + step]
    if (align) draft.value = moveWidget(draft.value, item.id, item.slot, align)
    else if (!compact && (item.slot % 2 === 0 ? step > 0 : step < 0))
      draft.value = moveWidget(draft.value, item.id, item.slot + step, step > 0 ? 'start' : 'end')
    return
  }
  if (compact) {
    const index = visible.value.findIndex((w) => w.id === item.id)
    const neighbor = visible.value[index + Math.sign(step)]
    if (neighbor) draft.value = moveWidget(draft.value, item.id, neighbor.slot)
    return
  }
  if (
    (e.key === 'ArrowLeft' && item.slot % 2 === 0) ||
    (e.key === 'ArrowRight' && item.slot % 2 === 1)
  )
    return
  draft.value = moveWidget(draft.value, item.id, item.slot + step)
}
async function save() {
  if (saving.value || !draft.value) return
  saving.value = true
  try {
    await s.saveWidgets(draft.value)
    cancel()
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="surface board" @keydown.esc="escape">
    <WorkspaceHeader compact>
      <div class="sp"></div>
      <template v-if="draft">
        <button class="btn" :disabled="saving" @click="cancel">取消</button>
        <button class="btn primary" :disabled="saving" @click="save">保存</button>
      </template>
      <template v-else-if="visible.length">
        <button class="r action" title="添加组件" aria-haspopup="dialog" @click="s.show('widgets')">
          <I name="plus" :size="16" />添加组件
        </button>
        <button class="r action" title="编辑" @click="edit"><I name="edit" :size="16" />编辑</button>
      </template>
    </WorkspaceHeader>
    <div v-if="s.widgetError" class="r empty-board" role="alert">
      {{ s.widgetError }}<button class="btn" @click="s.loadWidgets">重试</button>
    </div>
    <div v-else-if="!draft && !visible.length" class="empty-board">
      <button class="btn" aria-haspopup="dialog" @click="s.show('widgets')"><I name="plus" />添加组件</button>
    </div>
    <div
      v-else
      ref="widgetGrid"
      class="widget-grid scroll"
      :class="{ editing: !!draft, 'small-drop': target?.align }"
      :style="{ '--drop-align': target?.align }"
      role="region"
      aria-label="我的组件"
      tabindex="0"
    >
      <div
        v-for="item in visible"
        :key="item.id"
        :data-widget="item.id"
        class="tile"
        :style="position(item.slot, item.id)"
        :class="{ over: target && occupies(target, item.slot) && (source !== item.id || target.align) }"
        @dragover.prevent="target = destination($event, item.slot)"
        @drop.prevent="drop($event, item.slot)"
      >
        <div
          class="frame"
          :class="{
            'card-slot': !draft,
            compact: item.widget.size === 'small',
            moving: source === item.id,
          }"
          :style="{ justifySelf: item.align }"
          @pointermove="!draft && tiltCard($event)"
          @pointerleave="resetCard"
          @pointercancel="resetCard"
        >
          <WidgetCard :widget="item.widget" :inert="!!draft" />
          <button
            v-if="draft"
            class="handle"
            draggable="true"
            :disabled="saving"
            :aria-label="'移动' + item.widget.title"
            title="拖动或使用方向键移动"
            @dragstart="drag($event, item.id)"
            @dragend="finishDrag"
            @keydown="keyboard($event, item)"
          >
            <span class="r"
              ><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <circle
                  v-for="i in 6"
                  :key="i"
                  :cx="i % 2 ? 5 : 11"
                  :cy="2 + Math.floor((i - 1) / 2) * 6"
                  r="1.6"
                  fill="currentColor"
                /></svg
              >{{ item.widget.title }}</span
            >
          </button>
          <button
            v-if="draft"
            class="remove"
            :disabled="saving"
            :aria-label="'移除' + item.widget.title"
            title="从组件台移除"
            @click="remove(item.id)"
          >
            <I name="close" :size="16" />
          </button>
        </div>
      </div>
      <div
        v-for="slot in free"
        :key="slot"
        class="vacant"
        :style="position(slot)"
        :data-slot="slot"
        :class="{ over: target && occupies(target, slot) }"
        @dragover.prevent="target = destination($event, slot)"
        @drop.prevent="drop($event, slot)"
      />
    </div>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  overflow: clip;
  padding: 0 var(--pad);
  isolation: isolate;
  container-type: inline-size;
}
.action {
  height: 36px;
  padding-inline: 14px;
  gap: 6px;
  border-radius: 12px;
  font-weight: 500;
}
.empty-board {
  margin-top: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 42px 10px;
  border: 1px dashed var(--border);
  border-radius: 24px;
  gap: 12px;
}
.widget-grid {
  --gap: 22px;
  --row-height: clamp(209px, 23cqw, 255px);
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overscroll-behavior-y: contain;
  margin-inline: calc(-1 * var(--pad));
  padding: 18px 0 36px var(--pad);
  display: grid;
  /* Keep the cards aligned with the toolbar even when the scrollbar appears. */
  grid-template-columns: repeat(2, calc((100cqw - var(--gap)) / 2));
  grid-auto-rows: var(--row-height);
  gap: var(--gap);
}
.tile,
.vacant {
  grid-column: var(--col) / span var(--cols);
  grid-row: var(--row) / span var(--rows);
  display: grid;
  grid-template: 100% / 100%;
  min-width: 0;
  border-radius: 28px;
}
.frame {
  grid-area: 1 / 1;
  min-width: 0;
  position: relative;
  border-radius: inherit;
}
.frame.compact,
.small-drop .over::after {
  justify-self: start;
  height: var(--row-height);
  aspect-ratio: 1;
  max-width: 100%;
}
.editing .tile:has(> .frame.compact) {
  outline: 1px dashed color-mix(in srgb, var(--secondary) 32%, transparent);
}
.handle {
  position: absolute;
  inset: 0;
  cursor: grab;
  border-radius: inherit;
  background: color-mix(in srgb, var(--paper) 22%, transparent);
  border: 1px dashed var(--blue);
  display: grid;
  place-items: center;
}
.handle span {
  padding: 9px 16px;
  gap: 7px;
  border-radius: 22px;
  background: var(--paper);
  box-shadow: 0 4px 16px #172d5524;
  font-weight: 600;
  max-width: 90%;
  overflow-wrap: anywhere;
}
.remove {
  position: absolute;
  top: -5px;
  right: -5px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--paper);
  box-shadow: 0 2px 8px #172d5524;
}
.remove:is(:hover, :focus-visible) {
  background: #c13b36;
  color: white;
}
.moving {
  opacity: 0.45;
}
.vacant {
  background: var(--bar);
  border: 1.5px dashed color-mix(in srgb, var(--secondary) 32%, transparent);
}
.widget-grid:not(.small-drop) .over,
.small-drop .over::after {
  outline: 3px solid var(--blue);
  outline-offset: 3px;
  background: var(--tint);
}
.small-drop .over::after {
  content: '';
  grid-area: 1 / 1;
  justify-self: var(--drop-align);
  z-index: 1;
  pointer-events: none;
  border-radius: inherit;
  background: color-mix(in srgb, var(--blue) 12%, transparent);
}
@container (max-width:735px) {
  .widget-grid {
    grid-template-columns: 100cqw;
    --row-height: clamp(205px, 48cqw, 262px);
  }
  .tile {
    grid-column: 1;
    grid-row: auto / span var(--rows);
  }
  .vacant {
    display: none;
  }
}
@media (max-width: 1100px) {
  .action {
    width: 34px;
    height: 34px;
    padding: 0;
    gap: 0;
    font-size: 0;
    justify-content: center;
    border-radius: 11px;
  }
}
</style>
