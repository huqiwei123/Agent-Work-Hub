<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Item } from '../../packages/shared/model'
import { clock, minutes } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import { resetCard, tiltCard } from './cardEffects'
import { adjustTask, displayTime, isOverdue, layoutDay, newSlot, timelineScale, type DragMode, type TimedTask } from './dayTimeline'
import { useHub } from './store'

const props = defineProps<{
  date: string; tasks: TimedTask[]; minute: string; saving: boolean; todo?: Item
  todoTarget: (event: PointerEvent) => { name: string; id?: Item['priority'] } | undefined
}>()
const emit = defineEmits<{
  toggle: [task: TimedTask]
  reschedule: [task: TimedTask]
  unschedule: [task: TimedTask, priority: Item['priority']]
}>()
const s = useHub()
const viewport = ref<HTMLElement>()
const scale = ref<HTMLElement>()
const edges = ['time', 'end'] as const
const drag = ref<{
  pointer: number; mode: DragMode; x: number; origin: number; task: TimedTask; preview?: TimedTask
  outside?: { x: number; y: number; target?: string }
}>()
const incoming = ref<TimedTask>()
watch(() => props.todo, () => { incoming.value = undefined })
const now = computed(() => props.minute ? minutes(props.minute) : undefined)
const scheduled = computed(() => layoutDay(props.tasks))
const axis = computed(() => timelineScale(scheduled.value, now.value, s.timelineFolded.home))
const nowY = computed(() => now.value === undefined ? undefined : axis.value.yAt(now.value))
const blocks = computed(() => {
  const preview = drag.value?.preview
  const rows = incoming.value ? layoutDay([...props.tasks, incoming.value])
    : preview ? layoutDay(props.tasks.map(t => t.id === preview.id ? preview : t)) : scheduled.value
  return rows.map(block => {
    const top = axis.value.yAt(block.start)
    const height = Math.max(30, axis.value.yAt(block.start + block.height) - top)
    return { ...block, top, height }
  })
})
const edgeTime = computed(() => {
  if (incoming.value) return incoming.value.time
  const d = drag.value
  return d?.preview?.[d.mode === 'end' ? 'end' : 'time']
})
const edgeY = computed(() => edgeTime.value ? axis.value.yAt(minutes(edgeTime.value)) : undefined)
const colors = ['#477af2', '#12a78c', '#9265e6', '#e58937', '#db5e97']
const next = computed(() => {
  if (!props.minute) return
  return blocks.value.find(({ task }) => !task.done && !isOverdue(task, s.today, props.minute))
})
const countdown = computed(() => {
  if (!next.value || now.value === undefined) return ''
  const remaining = next.value.start - now.value
  return remaining <= 0 ? '进行中' : remaining < 60 ? remaining + ' 分钟后' : '接下来'
})
function time(value: string) {
  return displayTime(value, s.general.clock12)
}

function minuteAt(event: MouseEvent) {
  return axis.value.minuteAt(event.clientY - scale.value!.getBoundingClientRect().top)
}
const toggleLabel = computed(() => s.timelineFolded.home ? '展开空闲时段' : '折叠空闲时段')
async function toggleGaps(event: MouseEvent) {
  const el = viewport.value!
  const y = event.detail ? event.clientY : el.getBoundingClientRect().top + el.clientHeight / 2
  const offset = y - scale.value!.getBoundingClientRect().top
  const anchor = axis.value.minuteAt(offset)
  const scroll = el.scrollTop
  s.setTimelineFolded('home', !s.timelineFolded.home)
  await nextTick()
  el.scrollTop = scroll + axis.value.yAt(anchor) - offset
}
function slotAt(event: MouseEvent) {
  return { date: props.date, ...newSlot(minuteAt(event), s.habits.duration) }
}
function dragTodo(event: DragEvent) {
  if (!props.todo || props.saving) return
  event.preventDefault()
  const task = { ...props.todo, ...slotAt(event) }
  if (event.type === 'drop') {
    incoming.value = undefined
    emit('reschedule', task)
  } else if (task.time !== incoming.value?.time) {
    incoming.value = task
  }
}
function leaveTodo(event: DragEvent) {
  if (!viewport.value?.contains(event.relatedTarget as Node | null)) incoming.value = undefined
}
function startDrag(event: PointerEvent, task: TimedTask, mode: DragMode) {
  if (props.saving || !event.isPrimary || event.button !== 0) return
  viewport.value!.focus({ preventScroll: true })
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  drag.value = { pointer: event.pointerId, mode, x: event.clientX, origin: minuteAt(event), task }
}
let scrollFrame = 0
function updateDrag(event: PointerEvent) {
  const d = drag.value
  const el = viewport.value
  if (!d || !el || d.pointer !== event.pointerId) return
  if (!d.preview && !d.outside) {
    if (Math.hypot(event.clientX - d.x, minuteAt(event) - d.origin) < 3) return
    // Transfer capture so releasing a drag won't click the task, even if it changes lanes.
    el.setPointerCapture(event.pointerId)
  }
  cancelAnimationFrame(scrollFrame)
  const { top, bottom, left, right } = el.getBoundingClientRect()
  if (d.mode === 'move') {
    const target = props.todoTarget(event)
    if (target || event.clientX < left || event.clientX > right) {
      d.preview = undefined
      d.outside = { x: event.clientX, y: event.clientY, target: target?.name }
      return
    }
    d.outside = undefined
  }
  const direction = event.clientY < top ? -1 : event.clientY > bottom ? 1 : 0
  if (direction) {
    const previous = el.scrollTop
    el.scrollTop += direction * 4
    if (el.scrollTop !== previous) scrollFrame = requestAnimationFrame(() => updateDrag(event))
  }
  d.preview = adjustTask(d.task, d.mode, minuteAt(event) - d.origin)
}
function cancelDrag() {
  cancelAnimationFrame(scrollFrame)
  drag.value = undefined
}
function finishDrag(event: PointerEvent) {
  const d = drag.value
  if (d?.pointer !== event.pointerId) return
  cancelDrag()
  const target = d.outside && props.todoTarget(event)
  if (target) emit('unschedule', d.task, target.id)
  else if (d.preview && d.preview !== d.task) emit('reschedule', d.preview)
}

// Start near now or the first appointment. A clock tick must not undo manual scrolling.
watch([viewport, () => !!props.minute], () => {
  const el = viewport.value
  if (!el) return
  const focus = now.value ?? blocks.value[0]?.start ?? minutes(s.habits.start)
  const lead = now.value === undefined ? 30 : el.clientHeight * 0.35
  el.scrollTop = Math.floor((axis.value.yAt(focus) - lead) / 60) * 60
}, { flush: 'post' })
</script>

<template>
  <div ref="viewport" class="timeline scroll"
    :class="{ twelve: s.general.clock12, moving: drag?.mode === 'move', resizing: drag && drag.mode !== 'move' }"
    @pointermove="updateDrag" @pointerup="finishDrag" @pointercancel="cancelDrag"
    @dragover="dragTodo" @dragleave="leaveTodo" @drop="dragTodo"
    @lostpointercapture.self="cancelDrag" @keydown.esc="cancelDrag" @blur.self="cancelDrag"
    role="region" aria-label="日程时间轴" tabindex="0">
    <div v-if="drag?.outside" class="r drag-task" :class="{ returning: drag.outside.target }"
      :style="{ left: drag.outside.x + 'px', top: drag.outside.y + 'px' }" aria-hidden="true">
      <strong class="cut">{{ drag.task.title }}</strong>
      <span v-if="drag.outside.target">松开移至{{ drag.outside.target }}</span>
    </div>
    <div ref="scale" class="scale" :style="{ minWidth: Math.max(1, ...blocks.map(b => b.columns)) * 130 + 'px' }">
      <button class="axis" :aria-label="toggleLabel" :title="'双击' + toggleLabel"
        @dblclick="toggleGaps" @click="$event.detail === 0 && toggleGaps($event)" />
      <template v-for="row in axis.rows" :key="row.start">
        <button v-if="row.folded" class="r gap" :style="{ height: row.height + 'px' }"
          :title="'双击' + toggleLabel" @dblclick="toggleGaps" @click="$event.detail === 0 && toggleGaps($event)">
          {{ time(clock(row.start)) }} – {{ time(clock(row.end)) }}
        </button>
        <div v-else class="hour" aria-hidden="true"
          @dblclick="s.edit('plan', slotAt($event), 'timelineTask')">
          <time v-if="(nowY === undefined || Math.abs(row.top - nowY) > 18) &&
            (edgeY === undefined || Math.abs(row.top - edgeY) > 18)"
            :title="'双击' + toggleLabel" @dblclick.stop="toggleGaps">{{ time(clock(row.start)) }}</time>
        </div>
      </template>
      <div v-for="(block, i) in blocks" :key="block.task.id" class="plan-row" :inert="block.task === incoming"
        @pointermove="!drag && !todo && tiltCard($event)" @pointerleave="resetCard" @pointercancel="resetCard"
        :class="{ 'card-slot': !drag && !todo, compact: block.height < 54, finished: block.task.done, upcoming: block === next }"
        :style="{
          top: block.top + 'px', height: block.height - 3 + 'px',
          left: block.lane / block.columns * 100 + '%', width: 'calc(' + 100 / block.columns + '% - 5px)',
          '--tone': block.task.done ? 'var(--muted)' : colors[i % colors.length],
        }">
        <span class="task-glass glass-marker tilt-card" aria-hidden="true"><span class="card-sheen"></span></span>
        <div class="task-content tilt-card">
          <button class="event" @click="s.edit('plan', block.task)"
            @pointerdown.prevent="startDrag($event, block.task, 'move')">
            <strong class="cut">{{ block.task.title }}</strong>
            <span class="hours cut">
              <time>{{ time(block.task.time) }}</time><template v-if="block.task.end"> – <time>{{ time(block.task.end) }}</time></template>
            </span>
            <span v-if="block === next" class="badge countdown">{{ countdown }}</span>
            <span v-else-if="isOverdue(block.task, s.today, minute)" class="badge overdue">已逾期</span>
          </button>
          <button class="tick" role="checkbox" :aria-label="block.task.title" :aria-checked="!!block.task.done"
            :disabled="saving" @click="emit('toggle', block.task)">
            <span><I v-if="block.task.done" name="check" :size="13" /></span>
          </button>
        </div>
        <span v-for="edge in edges" :key="edge" class="resize-edge"
          :class="[edge, { active: drag?.task.id === block.task.id && drag.mode === edge }]"
          @pointerdown.prevent="startDrag($event, block.task, edge)" />
      </div>
      <div v-if="nowY !== undefined" class="now" :style="{ top: nowY + 'px' }">
        <time v-if="edgeY === undefined || Math.abs(nowY - edgeY) > 22"
          :datetime="minute">{{ time(minute) }}</time>
      </div>
      <time v-if="edgeTime" class="edge-time" :style="{ top: edgeY + 'px' }">{{ time(edgeTime) }}</time>
    </div>
  </div>
</template>

<style scoped>
.timeline {
  --gutter: 62px;
  flex: 1;
  padding: 14px 0 32px var(--gutter);
  overflow-anchor: none;
}
.twelve {
  --gutter: 88px;
}
.scale {
  position: relative;
  user-select: none;
}
.axis {
  position: absolute;
  right: 100%;
  width: var(--gutter);
  top: -14px;
  height: calc(100% + 14px);
}
.axis, .hour time, .gap {
  cursor: ns-resize;
}
.gap {
  width: 100%;
  justify-content: center;
  gap: 12px;
  color: var(--secondary);
  font-size: 12px;
}
.gap::before, .gap::after {
  content: '';
  flex: 1;
  border-top: 1px dashed var(--border);
}
.hour time:hover, .gap:hover {
  color: var(--blue);
}
.hour {
  height: 60px;
  border-top: 1px solid var(--border);
}
.hour::after {
  content: '';
  display: block;
  position: relative;
  top: 29px;
  border-top: 1px dashed color-mix(in srgb, var(--border) 55%, transparent);
}
.hour time, .now time, .edge-time {
  position: absolute;
  right: calc(100% + 14px);
  transform: translateY(-50%);
  white-space: nowrap;
  font-size: 12px;
  color: var(--secondary);
}
.now {
  --red: light-dark(#eb4356, #ff6578);
  position: absolute;
  inset-inline: 0;
  height: 2px;
  transform: translateY(-50%);
  background: var(--red);
  pointer-events: none;
}
.now::before {
  content: '';
  position: absolute;
  inset: -3px auto auto -4px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: inherit;
}
.now time, .edge-time {
  right: calc(100% + 11px);
  padding: 2px 6px;
  border-radius: 7px;
  color: white;
  font-weight: 600;
}
.now time {
  top: 50%;
  background: #dc354b;
}
.edge-time {
  background: var(--blue);
  pointer-events: none;
  z-index: 2;
}
.timeline:is(.moving, .resizing) {
  outline: none;
}
.moving, .moving .event {
  cursor: grabbing;
}
.drag-task {
  position: fixed;
  pointer-events: none;
  z-index: 10;
  width: max-content;
  translate: calc(-100% - 12px) 12px;
  gap: 12px;
  padding: 9px 13px;
  border-radius: 9px;
  background: var(--paper);
  box-shadow: 0 4px 16px #17284a33;
  font-size: 13px;
}
.drag-task strong {
  max-width: 180px;
}
.drag-task.returning {
  background: var(--blue);
  color: white;
}
.resize-edge, .resizing {
  cursor: ns-resize;
}
.resize-edge {
  position: absolute;
  inset-inline: 0;
  height: 6px;
  z-index: 2;
  touch-action: none;
}
.resize-edge.time {
  top: 0;
}
.resize-edge.end {
  bottom: 0;
}
.resize-edge:is(:hover, .active)::after {
  content: '';
  display: block;
  margin: 2px auto;
  width: 24px;
  height: 2px;
  border-radius: 1px;
  background: var(--tone);
}
.plan-row {
  --ink: color-mix(in srgb, var(--tone) 27%, light-dark(#0b1730, white));
  --fill: color-mix(in srgb, var(--tone) 26%, var(--paper));
  --face: var(--fill);
  --glass-radius: 0 9px 9px 0;
  position: absolute;
  container-type: inline-size;
  margin-left: 3px;
  border-radius: var(--glass-radius);
  background: color-mix(in srgb, var(--tone) 10%, transparent);
  color: var(--ink);
}
.task-glass, .task-content {
  --perspective: max(1150px, 500cqw);
  --pitch: 5deg;
  --yaw: -4deg;
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.task-glass {
  --blue: var(--tone);
  pointer-events: none;
  border-left: 4px solid var(--tone);
  background: color-mix(in srgb, var(--face) 76%, transparent);
}
/* Tilt both layers together, keeping the current-time line below the labels. */
.task-content {
  --glass-shadow: transparent;
  display: flex;
  z-index: 1;
}
.night .plan-row {
  --fill: color-mix(in srgb, var(--tone) 44%, #08152b);
}
.plan-row[inert] {
  opacity: .7;
}
.plan-row:is(:hover, :focus-within, .upcoming) {
  --face: color-mix(in srgb, var(--tone) 9%, var(--fill));
}
.event {
  cursor: grab;
  touch-action: none;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: start;
  min-width: 0;
  padding: 7px 0 0 16px;
  gap: 2px;
  border-radius: inherit;
}
.event strong {
  max-width: 100%;
  font-size: 14px;
  font-weight: 600;
}
/* Soften the current-time line only where it crosses text and controls. */
.event strong, .hours, .tick span, .badge {
  backdrop-filter: blur(2px);
  text-shadow: 0 1px 2px light-dark(#ffffffad, #071427aa);
}
.hours, .badge {
  font-size: 12px;
  white-space: nowrap;
  max-width: 100%;
}
.timeline .plan-row :is(.event, .tick):hover {
  color: inherit;
}
.badge {
  position: absolute;
  right: 38px;
  top: 8px;
  background: color-mix(in srgb, var(--tone) 14%, var(--face));
  padding: 1px 7px;
  border-radius: 6px;
  font-weight: 550;
}
.overdue {
  color: light-dark(#ac293e, #ffadb6);
  background: color-mix(in srgb, #e44259 13%, var(--face));
}
.plan-row:not(.compact) .event:has(.overdue) strong {
  max-width: calc(100% - 58px);
}
.upcoming:not(.compact) strong {
  max-width: calc(100% - 80px);
}
.compact .event {
  padding-top: 0;
  flex-direction: row;
  gap: 9px;
  align-items: center;
}
.compact .hours {
  margin-left: auto;
  flex: none;
}
.compact .badge {
  position: static;
  flex: none;
}
.tick {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  align-self: start;
  height: min(100%, 36px);
  border-radius: 8px;
}
.tick span {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
}
.finished {
  --ink: var(--secondary);
}
.finished strong {
  text-decoration: line-through;
}
@container (max-width: 300px) {
  .compact .countdown, .compact .event:has(.overdue) .hours {
    display: none;
  }
  .compact .overdue {
    margin-left: auto;
  }
}
@container (max-width: 208px) {
  .countdown {
    display: none;
  }
  .upcoming:not(.compact) strong {
    max-width: 100%;
  }
  .overdue {
    padding-inline: 0;
    background: var(--face);
    font-size: 11px;
  }
  .event:has(.overdue) {
    padding-left: 13px;
    column-gap: 5px;
  }
  .plan-row:not(.compact) .event:has(.overdue) strong {
    max-width: calc(100% - 40px);
  }
}
@container (max-width: 220px) {
  .compact .hours {
    display: none;
  }
}
</style>
