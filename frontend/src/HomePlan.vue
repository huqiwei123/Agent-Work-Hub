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
const todos = computed(() => s.items.plan.filter(t => !t.time))
const groups = computed(() => {
  const active = priorities.map(group => ({
    ...group, tasks: todos.value.filter(t => !t.done && priorityOf(t) === group.id),
  }))
  const done = todos.value.filter(t => t.done)
  return done.length ? [...active, { id: 'done' as const, name: '已完成', tasks: done }] : active
})
type Group = Priority | 'done'
const collapsed = ref(new Set<Group>(['done']))
function toggleGroup(id: Group) {
  if (collapsed.value.has(id)) collapsed.value.delete(id)
  else collapsed.value.add(id)
}
const draggedId = ref('')
const draggedTodo = computed(() => todos.value.find(t => t.id === draggedId.value))
const drop = ref<{ group: Priority; before?: string }>()
function dragTodo(event: DragEvent, task: Item) {
  if (!event.dataTransfer || saving.value) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-todo', task.id)
  draggedId.value = task.id
}
function endDrag() {
  draggedId.value = ''
  drop.value = undefined
}
function setPriority(task: Item, priority: Priority, before?: string) {
  if (!task.done) collapsed.value.delete(priority)
  return save({ ...task, priority, important: priority === 'important' }, before)
}
function moveToGroup(event: DragEvent, group: Group) {
  const task = draggedTodo.value
  if (!task || task.done || saving.value || group === 'done') return
  event.preventDefault()
  const rows = (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-task-id]')
  const before = Array.from(rows).find(row => {
    const { top, height } = row.getBoundingClientRect()
    return row.dataset.taskId !== task.id && event.clientY < top + height / 2
  })?.dataset.taskId
  if (event.type === 'dragover') {
    drop.value = { group, before }
    return
  }
  endDrag()
  if (priorityOf(task) === group) {
    const index = Array.from(rows).findIndex(row => row.dataset.taskId === task.id)
    if (rows[index + 1]?.dataset.taskId === before) return
  }
  setPriority(task, group, before)
}
function leaveGroup(event: DragEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null))
    drop.value = undefined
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
  if (task.done && !task.time) collapsed.value.delete(priorityOf(task))
  return save({ ...task, done: !task.done })
}
async function save(task: Item, before?: string) {
  if (saving.value) return
  saving.value = true
  try {
    if (before) {
      const rows = s.items.plan.filter(t => t.id !== task.id)
      rows.splice(rows.findIndex(t => t.id === before), 0, { ...task, changed: Date.now() })
      await s.put('plan', rows)
    } else await s.update('plan', task)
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
          <button class="r add-todo" @click="collapsed.delete('normal'); s.edit('plan', { time: '' }, 'newTodo')">
            <I name="plus" :size="16" />添加待办
          </button>
        </div>
        <div class="todo-groups scroll">
          <section v-for="group in groups" :key="group.id" class="todo-group" :data-priority="group.id"
            :aria-label="group.name" :class="{ receiving: drop?.group === group.id, empty: !group.tasks.length,
              append: drop?.group === group.id && !drop.before }"
            @dragover="moveToGroup($event, group.id)" @drop="moveToGroup($event, group.id)" @dragleave="leaveGroup">
            <h3>
              <button class="r" :aria-expanded="!collapsed.has(group.id)" @click="toggleGroup(group.id)">
                {{ group.name }}<I name="down" :size="15" />
              </button>
            </h3>
            <div v-for="task in collapsed.has(group.id) ? [] : group.tasks" :key="task.id"
              class="r plan-row" :data-task-id="task.id"
              :class="{ finished: task.done, dragging: task.id === draggedId, insert: task.id === drop?.before }"
              :draggable="!saving" @dragstart="dragTodo($event, task)" @dragend="endDrag">
              <button class="tick" role="checkbox" :aria-label="task.title" :aria-checked="!!task.done"
                :disabled="saving" @click="toggle(task)">
                <span><I v-if="task.done" name="check" :size="13" /></span>
              </button>
              <button class="r label sp" @click="s.edit('plan', task)">
                <span class="cut" :title="task.title">{{ task.title }}</span>
              </button>
              <select v-if="!task.done" class="priority" :value="group.id" :aria-label="task.title + '的优先级'"
                :disabled="saving" @change="setPriority(task, ($event.target as HTMLSelectElement).value as Priority)">
                <option v-for="level in priorities" :key="level.id" :value="level.id">{{ level.name }}</option>
              </select>
            </div>
          </section>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.home-plan {
  container-type: size;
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
  height: 100%;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 7%;
  --row: clamp(48px, 5.6vh, 58px);
}
.agenda,
.todos {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.heading,
.days {
  flex: none;
  margin-bottom: 14px;
}
.heading {
  gap: 10px;
  height: 28px;
}
.heading h2 {
  font-size: 17px;
  font-weight: 600;
}
.add-todo {
  margin-left: auto;
  height: 100%;
  gap: 5px;
  font-size: 13px;
  color: var(--secondary);
}
.todo-groups {
  margin-inline: -10px;
  padding-inline: 10px;
  overflow-x: hidden;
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
.todo-group h3 button {
  width: 100%;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
}
.todo-group h3 button::before {
  content: '';
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--tone);
}
.todo-group h3 svg {
  margin-left: auto;
  color: var(--secondary);
}
.todo-group [aria-expanded="false"] svg {
  transform: rotate(-90deg);
}
.todo-group.empty:not(.receiving, :hover) h3 {
  --opacity: 26%;
  color: var(--secondary);
}
.plan-row.insert {
  box-shadow: 0 -2px var(--tone);
}
.append .plan-row:last-child {
  box-shadow: 0 2px var(--tone);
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
  padding: 3px;
  border-radius: 15px;
  user-select: none;
  touch-action: pan-y;
}
.days,
.todo-group h3 button {
  background:
    linear-gradient(165deg, light-dark(#45669b12, #050b1933), transparent 65%, #ffffff0f),
    color-mix(in srgb, var(--track) var(--opacity, 42%), transparent);
  backdrop-filter: blur(6px) saturate(120%);
  box-shadow:
    inset 1px 1px 2px light-dark(#203b6945, #0206178c),
    inset 3px 4px 9px -2px light-dark(#28497e38, #030a1970),
    inset -1px -1px 2px light-dark(#ffffffd9, #d6e6ff38),
    0 1px 1px light-dark(#ffffffad, #d6e6ff24);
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
.plan-row .priority {
  width: 96px;
  height: 32px;
  font-size: 13px;
  border: none;
  background: transparent;
  padding: 0 12px;
  color: var(--secondary);
}
.plan-row:not(:hover, :focus-within) .priority:not(:open) {
  opacity: 0;
}
@container (max-height: 220px) {
  .heading,
  .days {
    margin-bottom: 6px;
  }
  .days button {
    padding-block: 2px;
  }
}
@container (max-width: 640px) and (min-height: 360px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1.3fr) minmax(0, 1fr);
    gap: 26px;
  }
}
</style>
