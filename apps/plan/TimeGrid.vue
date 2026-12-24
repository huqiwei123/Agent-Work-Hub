<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { weekdays, type Item } from '../../packages/shared/model'
import { clock, minutes } from '../../packages/shared/planActions'
import { adjustTask, layoutDay, newSlot, timelineScale, type TimedTask } from '../../packages/shared/timeline'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { timeLabel, timeRange, type Settings } from './calendar'

const p = defineProps<{
  days: string[]; settings: Settings; items: Item[]; now: Date; today: string; saving: boolean
  dragging?: { task: Item; grab: number }
}>()
const date = defineModel<string>({ required: true })
const folded = defineModel<boolean>('folded', { required: true })
const emit = defineEmits<{
  start: [event: DragEvent, task: Item, grab: number]
  update: [task: Item]
  toggle: [task: Item]
  edit: [task: Item]
}>()
const viewport = ref<HTMLElement>()
const grid = ref<HTMLElement>()
const preview = ref<TimedTask>()
const resize = ref<{ task: TimedTask; edge: 'time' | 'end'; origin: number }>()
const minute = computed(() => p.now.getHours() * 60 + p.now.getMinutes())
const columns = computed(() => p.days.map(day => {
  const tasks = p.items.filter((t): t is TimedTask => t.date === day && !!t.time)
  return { day, blocks: layoutDay(tasks), label: weekdays[(new Date(day + 'T12:00:00').getDay() + 6) % 7] }
}))
// All visible days share one scale. Keep it stable while a task is being dragged.
const axis = computed(() => timelineScale(columns.value.flatMap(c => c.blocks), undefined, folded.value))
const hours = computed(() => axis.value.rows.filter(row => !row.folded))
const gaps = computed(() => axis.value.rows.filter(row => row.folded))
const toggleLabel = computed(() => folded.value ? '展开空闲时段' : '折叠空闲时段')
async function toggleGaps(event: MouseEvent) {
  const el = viewport.value!
  const y = event.detail ? event.clientY : el.getBoundingClientRect().top + el.clientHeight / 2
  const offset = y - grid.value!.getBoundingClientRect().top
  const anchor = axis.value.minuteAt(offset)
  const scroll = el.scrollTop
  folded.value = !folded.value
  await nextTick()
  el.scrollTop = scroll + axis.value.yAt(anchor) - offset
}
const hues = ['#5797ff', '#36c4b1', '#a284ef']
function tone(task: TimedTask) {
  if (task.done) return '#91a2b8'
  const category = p.settings.categories.findIndex(c => c.id === task.tag)
  const index = category < 0 ? [...task.id].reduce((n, c) => n + c.charCodeAt(0), 0) : category
  return hues[index % hues.length]
}
function position(task: TimedTask) {
  const top = axis.value.yAt(minutes(task.time))
  const height = task.end ? axis.value.yAt(minutes(task.end)) - top : 0
  return { top: top + 'px', height: Math.max(30, height) - 2 + 'px' }
}
function focusHours() {
  const el = viewport.value!
  const first = Math.min(...columns.value.map(c => c.blocks[0]?.start ?? 1440))
  let start = Math.min(minutes(p.settings.start), first)
  if (p.days.includes(p.today) && minute.value < minutes(p.settings.end) && minute.value > start)
    start = Math.max(start, minute.value - el.clientHeight * .68)
  el.scrollTop = axis.value.yAt(Math.floor(start / 60) * 60)
  const chosen = el.querySelector<HTMLElement>('[aria-pressed="true"]')
  if (chosen) el.scrollLeft = chosen.offsetLeft - (el.clientWidth - chosen.offsetWidth) / 2
}
// The host can mount an app before assigning its window bounds.
const initialSize = new ResizeObserver(() => {
  if (!viewport.value?.clientHeight) return
  initialSize.disconnect()
  focusHours()
})
onMounted(() => initialSize.observe(viewport.value!))
onUnmounted(() => initialSize.disconnect())
watch([() => p.days[0], () => p.days.length, () => p.settings.start], focusHours, { flush: 'post' })
function at(e: MouseEvent) {
  return axis.value.minuteAt(e.clientY - grid.value!.getBoundingClientRect().top)
}
function create(e: MouseEvent, day: string) {
  date.value = day
  window.awh.request('timelineTask', { date: day, ...newSlot(at(e), p.settings.duration) })
}
function move(e: DragEvent, day: string) {
  if (!p.dragging || p.saving) return
  e.preventDefault()
  const { task, grab } = p.dragging
  const time = task.time
    ? adjustTask(task as TimedTask, 'move', at(e) - grab - minutes(task.time))
    : { ...task, ...newSlot(at(e), p.settings.duration) }
  const result = { ...time, date: day }
  if (e.type === 'dragover') preview.value = result
  else {
    preview.value = undefined
    if (task.date !== day || task.time !== result.time) emit('update', result)
    date.value = day
  }
}
function begin(e: PointerEvent, task: TimedTask, edge: 'time' | 'end') {
  if (p.saving || e.button !== 0 || !e.isPrimary) return
  viewport.value!.focus({ preventScroll: true })
  viewport.value!.setPointerCapture(e.pointerId)
  resize.value = { task, edge, origin: at(e) }
}
function stretch(e: PointerEvent) {
  const r = resize.value
  if (!r) return
  const el = viewport.value!
  const rect = el.getBoundingClientRect()
  if (e.clientY < rect.top + 72) el.scrollTop -= 6
  if (e.clientY > rect.bottom - 12) el.scrollTop += 6
  preview.value = adjustTask(r.task, r.edge, at(e) - r.origin)
}
function reset() {
  resize.value = undefined
  preview.value = undefined
}
function finish() {
  if (resize.value && preview.value && preview.value !== resize.value.task) emit('update', preview.value)
  reset()
}
watch([() => p.dragging, () => p.items], reset)
</script>

<template>
  <div ref="viewport" class="time-grid" :class="{ resizing: resize, dragging }" tabindex="-1"
    role="region" aria-label="日程时间轴" @dragover.prevent @dragleave="!viewport?.contains($event.relatedTarget as Node | null) && reset()"
    @pointermove="stretch" @pointerup="finish" @pointercancel="reset" @lostpointercapture.self="reset"
    @keydown.esc="reset" @blur.self="reset">
    <div class="canvas" :style="{ '--days': days.length, '--gutter': settings.clock12 ? '77px' : '58px' }">
      <div class="dates">
        <GlassTrack class="week" liquid aria-label="选择日期">
          <button v-for="c in columns" :key="c.day" :class="{ 'glass-marker': c.day === today }"
            :aria-current="c.day === today ? 'date' : undefined" :aria-pressed="c.day === date"
            :aria-label="c.day" @click="date = c.day">
            周{{ c.label }}<b>{{ +c.day.slice(8) }}</b>
          </button>
        </GlassTrack>
      </div>
      <div ref="grid" class="grid" :style="{ height: axis.yAt(1440) + 'px' }">
        <button class="ruler" :aria-label="toggleLabel" :title="'双击' + toggleLabel"
          @dblclick="toggleGaps" @click="$event.detail === 0 && toggleGaps($event)">
          <span v-for="row in hours" :key="row.start" :style="{ top: row.top + 'px' }">
            {{ timeLabel(clock(row.start), settings.clock12) }}
          </span>
        </button>
        <div v-for="row in hours" :key="row.start" class="hour" :style="{ top: row.top + 'px' }" />
        <div v-for="c in columns" :key="c.day" class="column" :class="{ chosen: c.day === date }"
          :data-date="c.day" @dblclick.self="create($event, c.day)"
          @dragover="move($event, c.day)" @drop="move($event, c.day)">
          <div v-for="{ task, start, height, lane, columns: count } in c.blocks" :key="task.id"
            class="block" :class="{ done: task.done, short: height < 48, source: preview?.id === task.id,
              live: c.day === today && !task.done && start <= minute && (task.end ? minutes(task.end) > minute : start === minute) }"
            :style="{ ...position(task), left: 'calc(' + 100 * lane / count + '% + 3px)',
              width: 'calc(' + 100 / count + '% - 5px)', '--tone': tone(task) }">
            <button class="event" :draggable="!saving" :title="task.title + '  ' + timeRange(task, settings.clock12)"
              @dragstart="emit('start', $event, task, at($event) - start)" @click="emit('edit', task)">
              <strong class="cut">{{ task.title }}</strong>
              <span class="cut">{{ timeRange(task, settings.clock12) }}</span>
            </button>
            <button class="tick" :aria-label="task.title" role="checkbox" :aria-checked="!!task.done"
              :disabled="saving" @click="emit('toggle', task)"><I v-if="task.done" name="check" :size="12" /></button>
            <span class="edge top" @pointerdown.prevent="begin($event, task, 'time')" />
            <span class="edge bottom" @pointerdown.prevent="begin($event, task, 'end')" />
          </div>
          <div v-if="c.day === today" class="now" :style="{ top: axis.yAt(minute) + 'px' }" />
          <div v-if="preview?.date === c.day" class="block preview" :style="position(preview)">
            <strong>{{ timeRange(preview, settings.clock12) }}</strong>
            <span class="cut">{{ preview.title }}</span>
          </div>
        </div>
        <button v-for="row in gaps" :key="row.start" class="r gap" :title="'双击' + toggleLabel"
          :style="{ top: row.top + 'px', height: row.height + 'px' }"
          @dblclick="toggleGaps" @click="$event.detail === 0 && toggleGaps($event)">
          <span>{{ timeLabel(clock(row.start), settings.clock12) }} – {{ timeLabel(clock(row.end), settings.clock12) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.time-grid {
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  outline: none;
  user-select: none;
}
.canvas {
  min-width: calc(var(--gutter) + var(--days) * 90px);
  --line: light-dark(#20375821, #e1ebff1b);
  --head: light-dark(#f1f6fac9, #142036c7);
}
.dates {
  position: sticky;
  top: 0;
  z-index: 5;
  padding-left: var(--gutter);
  background: var(--head);
  backdrop-filter: blur(16px);
}
.time-grid .dates .week {
  padding: 0;
  margin: 0;
  gap: 0;
  display: grid;
  grid-template-columns: repeat(var(--days), minmax(0, 1fr));
  height: auto;
  --glass-radius: 8px;
}
.week > button {
  height: 58px;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
  border-left: 1px solid var(--line);
  border-radius: 0;
}
.dates .week button b {
  display: block;
  width: fit-content;
  min-width: 32px;
  margin: 2px auto 0;
  font-size: 17px;
  line-height: 23px;
  font-weight: 590;
  color: light-dark(#1d273a, #edf3ff);
  border-radius: 7px;
}
.dates .week button[aria-current][aria-pressed="false"] b { color: inherit }
.dates .week button[aria-current][aria-pressed="true"] b {
  background: #ffa657;
  color: #152338;
}
.grid {
  position: relative;
  display: grid;
  grid-template-columns: var(--gutter) repeat(var(--days), minmax(0, 1fr));
  margin: 20px 0 28px;
  border-bottom: 1px solid var(--line);
}
.hour, .gap {
  position: absolute;
  inset-inline: var(--gutter) 0;
}
.hour {
  border-top: 1px solid var(--line);
  pointer-events: none;
}
.gap, .ruler {
  cursor: ns-resize;
  color: var(--muted);
  font-size: 12px;
}
.gap {
  justify-content: center;
  gap: 10px;
}
.gap::before, .gap::after {
  content: '';
  flex: 1;
  border-top: 1px dashed var(--border);
}
.gap span {
  padding: 2px 8px;
  background: var(--head);
  border-radius: 6px;
}
.dragging .gap { pointer-events: none }
.ruler {
  position: sticky;
  left: 0;
  z-index: 4;
  background: var(--head);
  backdrop-filter: blur(12px);
}
.ruler span {
  position: absolute;
  left: 0;
  white-space: nowrap;
  padding: 1px 6px 1px 1px;
  transform: translateY(-50%);
}
.ruler span:hover, .gap:hover { color: var(--blue) }
.column {
  position: relative;
  border-left: 1px solid var(--line);
}
.column.chosen { background: color-mix(in srgb, var(--blue) 7%, transparent) }
.block {
  position: absolute;
  overflow: hidden;
  border-radius: 0 6px 6px 0;
  border-left: 4px solid var(--tone);
  color: light-dark(#14253b, #f3f8ff);
  background: color-mix(in srgb, var(--tone) 25%, light-dark(#fbfdffd9, #1d304cdc));
  box-shadow: inset 0 1px 0 #ffffff24;
  container-type: inline-size;
}
.block.live, .block.preview {
  --tone: #76baff !important;
  background: light-dark(#caddff, #2452a6);
}
.block.source { opacity: .35 }
.block.preview {
  inset-inline: 3px;
  padding: 4px;
  z-index: 3;
  font-size: 12px;
  pointer-events: none;
}
.event {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 5px 7px;
  cursor: grab;
  gap: 1px;
}
.block .event:hover { color: inherit }
.block strong { font-size: 14px; font-weight: 600 }
.block span:not(.edge) { display: block; font-size: 12px }
.block.short .event { flex-direction: row; align-items: center; gap: 8px }
.done strong { text-decoration: line-through; opacity: .68 }
.tick {
  position: absolute;
  top: 6px;
  right: 4px;
  border-radius: 50%;
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border: 1px solid currentColor;
  background: light-dark(#eaf1ff, #253b60);
}
.block:not(.done, :hover, :focus-within) .tick { opacity: 0 }
.block:is(.done, :hover, :focus-within) strong { padding-right: 15px }
.edge {
  position: absolute;
  left: 0;
  width: 100%;
  height: 5px;
  cursor: ns-resize;
  touch-action: none;
}
.top { top: 0 }
.bottom { bottom: 0 }
.resizing { cursor: ns-resize }
.now {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: #ff7065;
  pointer-events: none;
}
.now::before {
  content: '';
  position: absolute;
  height: 9px;
  width: 9px;
  top: -3px;
  left: -4px;
  border-radius: 50%;
  background: inherit;
}
@container (max-width: 124px) {
  .event { padding-inline: 5px }
  .event strong { font-size: 13px }
}
@container (max-width: 145px) {
  .short .event span { display: none !important }
}
</style>
