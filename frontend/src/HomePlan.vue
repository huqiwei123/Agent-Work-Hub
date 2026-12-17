<script setup lang="ts">
import { computed, ref } from 'vue'
import { week, weekdays, type Item } from '../../packages/shared/model'
import DayTimeline from './DayTimeline.vue'
import type { TimedTask } from './dayTimeline'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'

defineProps<{ minute: string }>()
const s = useHub()
const saving = ref(false)
const days = computed(() => week(s.today, s.habits.sunday))
const selected = computed(() => days.value.includes(s.date) ? s.date : s.today)
const labels = computed(() => s.habits.sunday ? '日一二三四五六' : weekdays)
const agenda = computed(() =>
  s.items.plan.filter((t): t is TimedTask => !!t.time && t.date === selected.value)
)
const todos = computed(() => s.tasks.filter((t) => !t.time))
const completed = computed(() => todos.value.filter((t) => t.done).length)
const draggedId = ref('')
const draggedTodo = computed(() => todos.value.find(t => t.id === draggedId.value))
function dragTodo(event: DragEvent, task: Item) {
  if (!event.dataTransfer || saving.value) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-todo', task.id)
  draggedId.value = task.id
}
function slide(event: PointerEvent) {
  const track = event.currentTarget as HTMLElement
  if (event.type === 'pointerdown' && event.button === 0) track.setPointerCapture(event.pointerId)
  if (!track.hasPointerCapture(event.pointerId)) return
  const { left, width } = track.getBoundingClientRect()
  const index = Math.floor((event.clientX - left) / width * 7)
  s.date = days.value[Math.max(0, Math.min(6, index))]
}
function toggle(task: Item, field: 'done' | 'important') {
  return save({ ...task, [field]: !task[field] })
}
async function save(task: Item) {
  if (saving.value) return
  saving.value = true
  try {
    await s.update('plan', task)
  } catch (error) {
    s.fail(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="content home-plan" aria-label="日程和待办">
    <div class="columns">
      <section class="agenda">
        <div class="r heading"><h2>本周日程</h2></div>
        <GlassTrack liquid class="days" aria-label="选择日期"
          @pointerdown="slide" @pointermove="slide">
          <button
            v-for="(day, i) in days" :key="day"
            :class="{ 'glass-marker': day === s.today }"
            :aria-label="day" :aria-current="day === s.today ? 'date' : undefined"
            :aria-pressed="day === selected" @click="s.date = day"
          >
            <span>周{{ labels[i] }}</span><b>{{ +day.slice(8) }}</b>
          </button>
        </GlassTrack>
        <DayTimeline :key="selected" :date="selected" :tasks="agenda" :minute="selected === s.today ? minute : ''"
          :todo="draggedTodo" :saving="saving" @toggle="toggle($event, 'done')" @reschedule="save" />
      </section>
      <section class="todos">
        <div class="r heading">
          <h2>待办清单</h2>
          <span v-if="todos.length" class="r progress" aria-live="polite">
            <span :style="{ '--progress': completed / todos.length * 100 + '%' }"></span>
            已完成 {{ completed }} / {{ todos.length }}
          </span>
        </div>
        <div v-for="task in todos" :key="task.id" class="r plan-row"
          :class="{ finished: task.done, dragging: task.id === draggedId }"
          :draggable="!saving" @dragstart="dragTodo($event, task)" @dragend="draggedId = ''">
          <button class="tick" role="checkbox" :aria-label="task.title" :aria-checked="!!task.done"
            :disabled="saving" @click="toggle(task, 'done')">
            <span><I v-if="task.done" name="check" :size="13" /></span>
          </button>
          <button class="r label sp" @click="s.edit('plan', task)">
            <span class="cut" :title="task.title">{{ task.title }}</span>
          </button>
          <button v-if="!task.done" class="flag" :aria-pressed="!!task.important"
            :title="task.important ? '取消重要标记' : '标为重要'"
            :disabled="saving" @click="toggle(task, 'important')">
            <I name="flag" :size="16" />
          </button>
        </div>
        <button class="r add-todo" @click="s.edit('plan', { time: '' })">
          <I name="plus" />添加待办
        </button>
      </section>
    </div>
  </section>
</template>

<style scoped>
.home-plan {
  container-type: inline-size;
  font-variant-numeric: tabular-nums;
  --accent: var(--blue);
  --track: color-mix(in srgb, var(--blue) 4%, var(--paper));
}
.night .home-plan {
  --accent: color-mix(in srgb, var(--blue), white 54%);
  --track: color-mix(in srgb, var(--border) 36%, var(--paper));
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 7%;
  --row: clamp(48px, 5.6vh, 58px);
}
.agenda {
  display: flex;
  flex-direction: column;
  height: clamp(380px, 100vh - 354px, 780px);
}
.heading {
  gap: 10px;
  height: 28px;
  margin-bottom: 14px;
}
.heading h2 {
  font-size: 17px;
  font-weight: 600;
}
.heading > span {
  font-size: 13px;
  color: var(--secondary);
  font-weight: 400;
}
.progress {
  margin-left: auto;
  gap: 7px;
}
.progress span {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: conic-gradient(var(--accent) var(--progress), var(--border) 0);
  mask: radial-gradient(closest-side, transparent 64%, black 69%);
}
.plan-row {
  height: var(--row);
  gap: 6px;
}
.plan-row[draggable="true"] .label {
  cursor: grab;
}
.plan-row.dragging {
  opacity: .5;
}
.days {
  --glass-radius: 12px;
  margin-bottom: 14px;
  padding: 3px;
  border-radius: 15px;
  background: var(--track);
  user-select: none;
  touch-action: pan-y;
}
.days button {
  flex: 1;
  font-size: 12px;
  padding: 7px 0;
  text-align: center;
}
.days button:not([aria-pressed='true'], [aria-current], :hover) span {
  color: var(--secondary);
}
.days b {
  display: block;
  font-size: 17px;
  line-height: 1.25;
  margin-top: 2px;
  font-weight: 550;
}
.days button:is([aria-pressed='true'], :hover), .add-todo:hover {
  color: var(--accent);
}
.tick {
  width: 30px;
  height: 100%;
  display: grid;
  place-items: center;
}
.tick span {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid color-mix(in srgb, var(--secondary) 60%, transparent);
}
.finished .tick span {
  background: var(--border);
  border-color: transparent;
}
.tick:hover span {
  border-color: var(--accent);
}
.label {
  min-width: 0;
  min-height: 38px;
  font-size: 15px;
  font-weight: 500;
  gap: 8px;
}
.finished {
  color: var(--muted);
}
.finished .label {
  text-decoration: line-through;
  font-weight: 400;
}
.todos .tick {
  margin-left: -6px;
}
.flag {
  width: 30px;
  height: 32px;
  text-align: center;
  color: var(--muted);
}
.flag[aria-pressed='true'] {
  color: #e47b58;
}
.plan-row:not(:hover, :focus-within) .flag[aria-pressed='false'] {
  opacity: 0;
}
.add-todo {
  color: var(--secondary);
  height: 38px;
  gap: 12px;
  margin-top: 8px;
}
@container (max-width: 640px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
}
</style>
