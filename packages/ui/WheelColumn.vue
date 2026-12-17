<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ label: string; min: number; max: number; value: number }>()
const emit = defineEmits<{ choose: [value: number] }>()
const row = 32
const position = ref(props.value)
const center = computed(() => Math.round(position.value))
const dragging = ref(false)
const years = computed(() => props.label === '年')
const rows = computed(() => Array.from({ length: 7 }, (_, i) => center.value + i - 3)
  .filter(i => !years.value || (i >= props.min && i <= props.max)))
let origin = 0
let distance = 0
let lastWheel = 0

// Keep the row keys continuous when the visible numbers wrap from 59 to 00.
function numberAt(index: number) {
  if (years.value) return index
  const count = props.max - props.min + 1
  return props.min + ((index - props.min) % count + count) % count
}
watch(() => [props.value, props.max], () => {
  if (numberAt(center.value) !== props.value) position.value = props.value
})
function move(target: number) {
  if (years.value) target = Math.min(props.max, Math.max(props.min, target))
  const before = numberAt(center.value)
  position.value = target
  const after = numberAt(center.value)
  if (after !== before) emit('choose', after)
}
function wheel(event: WheelEvent) {
  if (event.timeStamp - lastWheel > 160 || Math.sign(distance) !== Math.sign(event.deltaY)) distance = 0
  lastWheel = event.timeStamp
  distance += event.deltaMode ? event.deltaY * row : event.deltaY
  if (Math.abs(distance) < row / 2) return
  move(center.value + Math.sign(distance))
  distance = 0
}
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  const el = event.currentTarget as HTMLElement
  el.focus({ preventScroll: true })
  el.setPointerCapture(event.pointerId)
  origin = event.clientY + center.value * row
}
function drag(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  if (!el.hasPointerCapture(event.pointerId)) return
  const target = (origin - event.clientY) / row
  if (!dragging.value && Math.abs(target - center.value) < 0.12) return
  dragging.value = true
  move(target)
}
function release(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement
  if (!el.hasPointerCapture(event.pointerId)) return
  const offset = Math.round((event.clientY - el.getBoundingClientRect().top) / row - 2.5)
  move(center.value + (dragging.value ? 0 : offset))
}
function snap() {
  dragging.value = false
  position.value = center.value
}
</script>

<template>
  <div class="wheel-column" :class="{ dragging }" role="spinbutton" tabindex="0"
    :aria-label="label" :aria-valuenow="value" :aria-valuemin="min" :aria-valuemax="max"
    :style="{ '--row': row + 'px' }"
    @wheel.prevent="wheel" @pointerdown.prevent="start" @pointermove="drag"
    @pointerup="release" @lostpointercapture="snap"
    @keydown.up.prevent="move(center + 1)" @keydown.down.prevent="move(center - 1)"
    @keydown.home.prevent="move(min)" @keydown.end.prevent="move(max)">
    <span v-for="i in rows" :key="i" aria-hidden="true" :style="{ '--offset': i - position }">
      {{ String(numberAt(i)).padStart(years ? 4 : 2, '0') }}<small v-if="min">{{ label }}</small>
    </span>
  </div>
</template>

<style scoped>
.wheel-column {
  position: relative;
  flex: 1;
  height: calc(5 * var(--row));
  overflow: hidden;
  cursor: grab;
  touch-action: none;
  border-radius: 10px;
  outline-offset: -2px;
  mask-image: linear-gradient(transparent, black 28% 72%, transparent);
}
.wheel-column[aria-label='年'] {
  flex: 1.35;
}
.wheel-column.dragging {
  cursor: grabbing;
}
.wheel-column span {
  position: absolute;
  inset: calc(2 * var(--row)) 0 auto;
  text-align: center;
  font-size: 20px;
  line-height: var(--row);
  font-weight: 450;
  pointer-events: none;
  opacity: max(0, 1 - abs(var(--offset)) * .30);
  transform: translateY(calc(var(--offset) * var(--row))) rotateX(calc(var(--offset) * -22deg));
}
.wheel-column[aria-valuemin='1'] span {
  font-size: 17px;
}
.wheel-column small {
  margin-left: 3px;
  font-size: 12px;
}
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-awh-reduce]) .wheel-column:not(.dragging) span {
    transition: transform 200ms cubic-bezier(.2, .84, .24, 1), opacity 180ms;
  }
}
</style>
