<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ChevronLeft, ChevronRight, Diamond, GitPullRequest, Plus } from 'lucide-vue-next'
import { dayKey, offset } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { days, period, saveTask, shiftDate, type Project, type Task } from './project'
import { fail } from '../../packages/sdk/desk'

const { rows, project } = defineProps<{ rows: Task[]; project: Project }>()
const emit = defineEmits<{ edit: [task: Task] }>()
const scroll = ref<HTMLElement>()
const focus = ref(dayKey())
const small = ref(false)
const unit = computed(() => small.value ? 23 : 39)
const first = computed(() => offset(focus.value || dayKey(), -35))
const dates = computed(() => Array.from({ length: 100 }, (_, i) => {
  const date = offset(first.value, i)
  const day = new Date(date + 'T12:00:00').getDay()
  return { date, day, number: Number(date.slice(8)), month: Number(date.slice(5,7)) }
}))
const preview = ref<Task>()
const lanes = computed(() => rows.map(t => {
  const task = t.id === preview.value?.id ? preview.value : t
  const { first: start, last } = period(task)
  const from = start ? days(first.value, start) : 0
  const until = last ? days(first.value, last) : 0
  const color = project.columns.find(c => c.id === task.column)!.color
  return { task, start, last, from, until, color, before: until < 0, after: from > 99 }
}))
const showArrows = ref(true)
const rowHeight = 48
const dependencies = computed(() => {
  const byId = new Map(lanes.value.map((lane, i) => [lane.task.id, { ...lane, i }]))
  return lanes.value.flatMap((to, i) => to.task.depends.flatMap(key => {
    const from = byId.get(key)
    if (!from?.start || !to.start || from.before || from.after || to.before || to.after) return []
    const x1 = (from.until + 1) * unit.value - 2, x2 = to.from * unit.value + 2
    const y1 = (from.i + .5) * rowHeight, y2 = (i + .5) * rowHeight
    const bend = y1 + Math.sign(y2 - y1) * rowHeight / 2
    const turn = x2 - x1 > 24 ? ['H', (x1 + x2) / 2] : ['H', x1 + 9, 'V', bend, 'H', x2 - 12]
    return [{ key: key + ':' + to.task.id, overlap: from.until >= to.from,
      d: ['M', x1, y1, ...turn, 'V', y2, 'H', x2 - 2, 'l-4 -3', 'm4 3', 'l-4 3'].join(' ') }]
  }))
})
let drag: { x: number; task: Task; mode: 'move' | 'start' | 'due'; delta: number } | undefined
function reveal(date: string) {
  focus.value = date || dayKey()
  nextTick(() => {
    if (scroll.value) scroll.value.scrollLeft = 35 * unit.value - (scroll.value.clientWidth - 182) * .3
  })
}
function start(e: PointerEvent, task: Task) {
  if (!e.isPrimary || e.button) return
  const bar = e.currentTarget as HTMLElement
  bar.setPointerCapture(e.pointerId)
  const mode = (e.target as HTMLElement).dataset.mode
  drag = { task, mode: mode === 'start' || mode === 'due' ? mode : 'move', x: e.clientX, delta: 0 }
}
function move(e: PointerEvent) {
  if (!drag) return
  const delta = Math.round((e.clientX - drag.x) / unit.value)
  if (delta === drag.delta) return
  drag.delta = delta
  preview.value = shiftDate(drag.task, drag.mode, delta)
}
function cancel() { drag = undefined; preview.value = undefined }
function finish() {
  if (!drag) return
  try {
    if (preview.value && drag.delta) saveTask(project, preview.value)
    else emit('edit', drag.task)
  } catch (e) { fail(e) } finally { cancel() }
}
function assign(e: MouseEvent, t: Task) {
  const x = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left
  const date = offset(first.value, Math.floor(x / unit.value))
  emit('edit', { ...t, start: date, due: date })
}
onMounted(() => reveal(focus.value))
</script>

<template>
  <div class="gantt tile">
    <div class="gantt-controls line wrap">
      <GlassTrack class="toggle-set" actions>
        <button class="icon-btn" title="上一周" @click="reveal(offset(focus, -7))"><ChevronLeft /></button>
        <button @click="reveal(dayKey())">今天</button>
        <button class="icon-btn" title="下一周" @click="reveal(offset(focus, 7))"><ChevronRight /></button>
      </GlassTrack>
      <DateTimeField v-model="focus" type="date" label="定位日期" required @update:model-value="reveal($event || dayKey())" />
      <span class="grow" />
      <button class="icon-btn" title="依赖连线" :aria-pressed="showArrows" @click="showArrows = !showArrows"><GitPullRequest /></button>
      <GlassTrack class="toggle-set">
        <button :aria-pressed="!small" @click="small = false; reveal(focus)">标准</button>
        <button :aria-pressed="small" @click="small = true; reveal(focus)">紧凑</button>
      </GlassTrack>
    </div>
    <div ref="scroll" class="scroll grow" :style="{ '--unit': unit + 'px', '--total': dates.length * unit + 'px' }">
      <div class="g-row ticks">
        <b class="g-title">任务 · {{ focus.slice(0, 7) }}</b>
        <div v-for="d in dates" :key="d.date" :class="{ today: dayKey() === d.date, weekend: d.day % 6 === 0 }" :title="d.date">
          <small>{{ d.number === 1 ? d.month + '月' : '日一二三四五六'[d.day] }}</small>{{ d.number }}
        </div>
      </div>
      <div v-if="project.milestones.length" class="g-row">
        <b class="g-title">里程碑</b>
        <div class="g-track">
          <span v-for="m in project.milestones.filter(m => m.due)" :key="m.id" class="g-node line" :style="{ left: days(first, m.due) * unit + 3 + 'px' }">
            <Diamond fill="currentColor" />{{ m.title }}
          </span>
        </div>
      </div>
      <div class="g-body" :style="{ '--lane': rowHeight + 'px' }">
        <div v-for="{ task, from, until, start: a, last, color, before, after } in lanes" :key="task.id" class="g-row">
          <button class="g-title cut" @click="emit('edit', task)">{{ task.title }}</button>
          <div class="g-track" @dblclick="!a && assign($event, task)">
            <button v-if="!a" class="g-empty line" @click="emit('edit', task)"><Plus />安排日期</button>
            <button v-else-if="before || after" class="g-empty line" @click="reveal(a)">{{ before ? '←' : '→' }} {{ a }}</button>
            <button v-else class="g-bar" :style="{ '--col': color, left: from * unit + 2 + 'px', width: (until - from + 1) * unit - 4 + 'px' }"
              :title="task.title + ' · ' + a + ' – ' + last" :aria-label="'调整 ' + task.title" @pointerdown.prevent="start($event, task)"
              @pointermove="move" @pointerup="finish" @pointercancel="cancel" @keydown.enter.prevent="emit('edit', task)">
              <span data-mode="start" /><b class="cut">{{ task.title }}</b><span data-mode="due" />
            </button>
            <div v-if="preview?.id === task.id" class="g-tip">{{ a }} – {{ last }}</div>
            <div class="g-now" :style="{ left: (days(first, dayKey()) + .5) * unit + 'px' }" />
          </div>
        </div>
        <svg v-if="showArrows" class="dependencies" aria-hidden="true">
          <path v-for="line in dependencies" :key="line.key" :d="line.d" :class="{ overlap: line.overlap }" />
        </svg>
      </div>
      <div v-if="!rows.length" class="g-title subtle">还没有任务</div>
    </div>
  </div>
</template>

<style scoped>
.gantt { display: flex; flex-direction: column; min-height: 0; flex: 1; overflow: hidden; margin: 0 var(--gutter) 20px; --colwidth: clamp(128px, 17vw, 202px) }
.gantt-controls { padding: 11px 16px }
.gantt-controls :deep(.wheel-field) { display: flex; align-items: center; gap: 9px }
.gantt-controls :deep(label) { font-size: 12px; color: var(--muted) }
.g-body { position: relative; width: calc(var(--total) + var(--colwidth)) }
.g-body .g-row { height: var(--lane) }
.dependencies {
  position: absolute; inset: 0 0 0 var(--colwidth); width: var(--total); height: 100%; pointer-events: none;
  fill: none; stroke: var(--muted); stroke-linecap: round; stroke-linejoin: round; stroke-width: 1.5;
}
.dependencies .overlap { stroke: #e07b42; stroke-dasharray: 4 3 }
.g-row { display: flex; width: calc(var(--total) + var(--colwidth)); border-bottom: 1px solid var(--border); position: relative }
.g-title { width: var(--colwidth); padding: 14px; background: var(--paper); position: sticky; left: 0; z-index: 2; border-right: 1px solid var(--border); font-size: 13px }
.ticks { position: sticky; top: 0; z-index: 4; background: var(--chrome); border-top: 1px solid var(--border) }
.ticks div { width: var(--unit); display: grid; place-items: center; font-size: 12px; padding: 5px 0; border-right: 1px solid var(--hair) }
.ticks small { color: var(--muted); font-size: 11px }
.weekend { background: var(--soft) }
.ticks .today, .today small { color: white; background: var(--accent) }
.g-track {
  position: relative; width: var(--total); overflow: clip;
  background: repeating-linear-gradient(90deg, transparent 0 calc(var(--unit) - 1px), var(--hair) calc(var(--unit) - 1px) var(--unit));
}
.g-bar {
  position: absolute; top: 11px; height: 26px; display: flex; touch-action: none; border-radius: 7px;
  background: color-mix(in srgb, var(--col) 23%, var(--paper)); color: var(--ink);
  box-shadow: inset 3px 0 var(--col); align-items: center; font-size: 12px; cursor: grab;
}
.g-bar:active { cursor: grabbing }
.g-bar b { flex: 1; pointer-events: none; font-weight: 500 }
.g-bar span { width: 8px; height: 100%; cursor: ew-resize }
.g-bar span:hover { background: var(--col); border-radius: 4px }
.g-node { position: absolute; top: 14px; white-space: nowrap; font-size: 12px; color: var(--blue) }
.g-node svg { width: 13px; height: 13px }
.g-now { position: absolute; inset-block: 0; width: 1px; background: #e4586c99; pointer-events: none }
.g-empty, .g-tip { display: inline-flex; position: sticky; left: calc(var(--colwidth) + 15px); height: 48px; font-size: 12px; color: var(--muted) }
.g-tip { background: var(--ink); color: var(--paper); padding: 3px 8px; border-radius: 8px; pointer-events: none; height: auto }
</style>
