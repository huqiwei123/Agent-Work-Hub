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
const todoList = ref<HTMLElement>()
type Priority = NonNullable<Item['priority']>
const priorities = [
  { id: 'urgent', name: '紧急' },
  { id: 'important', name: '重要' },
  { id: 'normal', name: '一般' },
] as const
function priorityOf(task: Item) {
  return task.priority ?? (task.important ? 'important' : 'normal')
}
const todos = computed(() => s.items.plan
  .filter(t => !t.time)
  .sort((a, b) => Number(!!a.done) - Number(!!b.done)))
const groups = computed(() => priorities.map(group => ({
  ...group, tasks: todos.value.filter(task => priorityOf(task) === group.id),
})))
const completed = computed(() => todos.value.filter((t) => t.done).length)
const draggedId = ref('')
const draggedTodo = computed(() => todos.value.find(t => t.id === draggedId.value))
const dropGroup = ref<Priority>()
function dragTodo(event: DragEvent, task: Item) {
  if (!event.dataTransfer || saving.value) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-todo', task.id)
  draggedId.value = task.id
}
function endDrag() {
  draggedId.value = ''
  dropGroup.value = undefined
}
function setPriority(task: Item, priority: Priority) {
  return save({ ...task, priority, important: priority === 'important' })
}
function moveToGroup(event: DragEvent, priority: Priority) {
  const task = draggedTodo.value
  if (!task || saving.value || priorityOf(task) === priority) return
  event.preventDefault()
  if (event.type === 'drop') {
    endDrag()
    setPriority(task, priority)
  } else dropGroup.value = priority
}
function leaveGroup(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    dropGroup.value = undefined
}
function todoTarget(event: PointerEvent) {
  const hit = document.elementFromPoint(event.clientX, event.clientY)
  if (!hit || !todoList.value?.contains(hit)) return
  const id = hit.closest<HTMLElement>('[data-priority]')?.dataset.priority
  return priorities.find(group => group.id === id) ?? { name: '待办' }
}
function unschedule(task: TimedTask, priority = priorityOf(task)) {
  return setPriority({ ...task, time: '', end: '' }, priority)
}
function slide(event: PointerEvent) {
  const track = event.currentTarget as HTMLElement
  if (event.type === 'pointerdown' && event.button === 0) track.setPointerCapture(event.pointerId)
  if (!track.hasPointerCapture(event.pointerId)) return
  const { left, width } = track.getBoundingClientRect()
  const index = Math.floor((event.clientX - left) / width * 7)
  s.date = days.value[Math.max(0, Math.min(6, index))]
}
function toggle(task: Item) {
  return save({ ...task, done: !task.done })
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
          :todo="draggedTodo" :todo-target="todoTarget" :saving="saving"
          @toggle="toggle" @reschedule="save" @unschedule="unschedule" />
      </section>
      <section ref="todoList" class="todos">
        <div class="r heading">
          <h2>待办清单</h2>
          <span v-if="todos.length" class="r progress" aria-live="polite">
            <span :style="{ '--progress': completed / todos.length * 100 + '%' }"></span>
            已完成 {{ completed }} / {{ todos.length }}
          </span>
        </div>
        <button class="r add-todo" @click="s.edit('plan', { time: '' }, 'newTodo')">
          <I name="plus" />添加待办
        </button>
        <section v-for="group in groups" :key="group.id" class="todo-group" :data-priority="group.id"
          :aria-label="group.name" :class="{ receiving: dropGroup === group.id }"
          @dragover="moveToGroup($event, group.id)" @drop="moveToGroup($event, group.id)" @dragleave="leaveGroup">
          <h3 class="r">{{ group.name }}<span>{{ group.tasks.length }}</span></h3>
          <div v-for="task in group.tasks" :key="task.id" class="r plan-row"
            :class="{ finished: task.done, dragging: task.id === draggedId }"
            :draggable="!saving" @dragstart="dragTodo($event, task)" @dragend="endDrag">
            <button class="tick" role="checkbox" :aria-label="task.title" :aria-checked="!!task.done"
              :disabled="saving" @click="toggle(task)">
              <span><I v-if="task.done" name="check" :size="13" /></span>
            </button>
            <button class="r label sp" @click="s.edit('plan', task)">
              <span class="cut" :title="task.title">{{ task.title }}</span>
            </button>
            <button v-if="!task.done" class="flag" :aria-pressed="group.id === 'important'"
              :title="group.id === 'important' ? '取消重要标记' : '标为重要'"
              :disabled="saving" @click="setPriority(task, group.id === 'important' ? 'normal' : 'important')">
              <I name="flag" :size="16" />
            </button>
          </div>
        </section>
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
.todo-group {
  --tone: var(--muted);
  margin: 0 -10px;
  padding: 8px 10px;
  border-radius: 12px;
}
.todo-group[data-priority="important"] {
  --tone: #eb9044;
}
.todo-group[data-priority="urgent"] {
  --tone: #ed5b6c;
}
.todo-group.receiving {
  background: color-mix(in srgb, var(--tone) 14%, transparent);
}
.todo-group h3 {
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  background: var(--track);
  font-size: 14px;
  font-weight: 600;
}
.todo-group h3::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tone);
}
.todo-group h3 span {
  color: var(--secondary);
  font-size: 12px;
  font-weight: 400;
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
  background:
    linear-gradient(165deg, light-dark(#45669b1c, #050b1966), transparent 65%, #ffffff0f),
    color-mix(in srgb, var(--track) 68%, transparent);
  backdrop-filter: blur(16px) saturate(135%);
  box-shadow:
    inset 1px 1px 2px light-dark(#203b6961, #020617bc),
    inset 3px 4px 9px -2px light-dark(#28497e45, #030a19a6),
    inset -1px -1px 2px light-dark(#ffffffd9, #d6e6ff38),
    0 1px 1px light-dark(#ffffffad, #d6e6ff24);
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
.flag {
  width: 30px;
  height: 32px;
  text-align: center;
  color: var(--muted);
}
.flag[aria-pressed='true'] {
  color: var(--tone);
}
.plan-row:not(:hover, :focus-within) .flag[aria-pressed='false'] {
  opacity: 0;
}
.add-todo {
  color: var(--secondary);
  height: 38px;
  gap: 12px;
  margin-bottom: 8px;
}
@container (max-width: 640px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 26px;
  }
}
</style>
