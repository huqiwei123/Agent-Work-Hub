<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { dayKey, weekdays, type Item } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { calendarDays, shift, views, timeLabel, type Settings, type View } from './calendar'
import DatePicker from './DatePicker.vue'
import TimeGrid from './TimeGrid.vue'
import Backlog from './Backlog.vue'

const p = defineProps<{
  items: Item[]; settings: Settings; saving: boolean; update: (changes: Item[]) => Promise<boolean>
}>()
const emit = defineEmits<{ edit: [task: Item]; toggle: [task: Item] }>()
const date = defineModel<string>({ required: true })
const view = ref<View>('周')
const now = ref(new Date())
const today = computed(() => dayKey(now.value))
const tick = window.setInterval(() => { now.value = new Date() }, 15000)
onUnmounted(() => clearInterval(tick))
watch(today, (day, old) => { if (date.value === old) date.value = day })
const days = computed(() => calendarDays(date.value, view.value, p.settings.sunday))
const range = computed(() => view.value === '月'
  ? days.value.filter(day => day.slice(0, 7) === date.value.slice(0, 7)) : days.value)
const labels = computed(() => p.settings.sunday ? '日一二三四五六' : weekdays)
const events = computed(() => {
  const byDay = new Map<string, Item[]>()
  for (const task of p.items) {
    if (!task.time) continue
    if (!byDay.has(task.date)) byDay.set(task.date, [])
    byDay.get(task.date)!.push(task)
  }
  for (const list of byDay.values()) list.sort((a, b) => a.time!.localeCompare(b.time!))
  return byDay
})
const narrow = window.matchMedia('(max-width: 900px)')
const showBacklog = ref(!narrow.matches)
function fit() { showBacklog.value = !narrow.matches }
narrow.addEventListener('change', fit)
onUnmounted(() => narrow.removeEventListener('change', fit))
function openDay(day: string) {
  date.value = day
  view.value = '日'
}

const dragging = ref<{ task: Item; grab: number }>()
const hoverDay = ref('')
function start(event: DragEvent, task: Item, grab = 0) {
  if (p.saving || !event.dataTransfer) return event.preventDefault()
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-awh-plan', task.id)
  dragging.value = { task, grab }
}
function stop() {
  dragging.value = undefined
  hoverDay.value = ''
}
watch(() => p.items, stop)
function dropDay(event: DragEvent, day: string) {
  if (!dragging.value) return
  event.preventDefault()
  hoverDay.value = day
  if (event.type !== 'drop') return
  const { task } = dragging.value
  stop()
  if (task.time) {
    if (day !== task.date) p.update([{ ...task, date: day }])
  } else {
    // A month cell specifies a date only. Let the user choose a precise time.
    emit('edit', { ...task, date: day, time: p.settings.start })
  }
}
</script>

<template>
  <div class="schedule" @dragend="stop" @drop="stop">
    <section class="calendar-body" aria-label="日程">
      <div class="r calendar-tools">
        <DatePicker v-model="date" :sunday="settings.sunday" />
        <GlassTrack actions class="chevs" :aria-label="'切换' + view">
          <button :title="view === '日' ? '前一天' : '上' + view" @click="date = shift(date, view, -1)"><I name="left" :size="16" /></button>
          <button @click="date = today">今天</button>
          <button :title="view === '日' ? '后一天' : '下' + view" @click="date = shift(date, view, 1)"><I name="right" :size="16" /></button>
        </GlassTrack>
        <div class="sp"></div>
        <GlassTrack class="viewtoggle" aria-label="日程视图">
          <button v-for="mode in views" :key="mode" :aria-pressed="view === mode" @click="view = mode">{{ mode }}</button>
        </GlassTrack>
        <button class="backlog-toggle" title="待安排" :aria-expanded="showBacklog" @click="showBacklog = !showBacklog">
          <I name="panel" />
        </button>
      </div>
      <div v-if="view === '月'" class="month-grid">
        <div v-for="label in labels" :key="label" class="weekday">周{{ label }}</div>
        <div v-for="day in days" :key="day" class="cell"
          :class="{ outside: day.slice(0, 7) !== date.slice(0, 7), over: hoverDay === day }"
          @dragover="dropDay($event, day)" @drop="dropDay($event, day)" @dragleave.self="hoverDay = ''">
          <button class="day" :aria-label="day" :aria-current="day === today ? 'date' : undefined" @click="openDay(day)">
            {{ +day.slice(8) }}
          </button>
          <button v-for="t in events.get(day)?.slice(0, 3)" :key="t.id" class="month-item cut"
            :class="{ done: t.done }" :title="t.title" draggable="true" @dragstart="start($event, t)" @click="emit('edit', t)">
            {{ timeLabel(t.time!, settings.clock12) }} {{ t.title }}
          </button>
          <button v-if="(events.get(day)?.length ?? 0) > 3" class="more" @click="openDay(day)">
            还有 {{ events.get(day)!.length - 3 }} 项
          </button>
        </div>
      </div>
      <TimeGrid v-else v-model="date" :days="days" :settings="settings" :items="items" :now="now" :today="today"
        :dragging="dragging" :saving="saving" @start="start" @update="update([$event])"
        @toggle="emit('toggle', $event)" @edit="emit('edit', $event)" />
    </section>
    <Backlog v-show="showBacklog" :items="items" :days="range" :settings="settings" :saving="saving"
      :task="dragging?.task" :update="update" @start="start" @toggle="emit('toggle', $event)"
      @edit="emit('edit', $event)" @close="showBacklog = false" />
  </div>
</template>

<style scoped>
.schedule {
  display: flex;
  flex: 1;
  min-height: 0;
  padding: 18px 0 22px;
  gap: 18px;
  --control-height: 38px;
}
.calendar-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
}
.calendar-tools {
  flex: none;
  min-height: var(--control-height);
  gap: clamp(6px, 1.5vw, 22px);
  margin-bottom: 12px;
  font-size: 17px;
  font-weight: 600;
  white-space: nowrap;
}
.chevs, .viewtoggle {
  font-size: 14px;
  font-weight: 450;
  color: var(--muted);
}
.chevs { gap: 1px }
.chevs > button {
  padding: 6px 9px;
  border-radius: 8px;
}
.calendar-tools .viewtoggle {
  background: light-dark(#ffffff36, #101d3440);
  box-shadow: inset 0 0 0 1px var(--border);
}
.viewtoggle button {
  width: clamp(36px, 4.35vw, 68px);
  text-align: center;
}
.backlog-toggle {
  display: none;
  width: 28px;
  text-align: center;
}
.month-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-template-rows: 36px;
  grid-auto-rows: minmax(116px, 1fr);
  flex: 1;
  overflow: auto;
}
.weekday {
  position: sticky;
  top: 0;
  background: light-dark(#eff4fccc, #172338cc);
  backdrop-filter: blur(10px);
  color: var(--muted);
  text-align: center;
  line-height: 36px;
}
.cell {
  border-top: 1px solid var(--border);
  border-left: 1px solid var(--border);
  padding: 4px;
}
.cell:nth-child(7n+1) { border-left: 0 }
.outside, .done { color: var(--muted); opacity: .65 }
.done { text-decoration: line-through }
.over, .cell:hover { background: color-mix(in srgb, var(--blue) 10%, transparent) }
.day {
  width: 28px;
  height: 24px;
  text-align: center;
  border-radius: 7px;
  font-weight: 600;
}
.day[aria-current="date"] { background: #ffa657; color: #192337 }
.month-item {
  display: block;
  width: 100%;
  color: light-dark(#1e498e, #c7dfff);
  background: color-mix(in srgb, var(--blue) 15%, transparent);
  margin-top: 2px;
  border-radius: 4px;
  padding: 1px 4px;
  font-size: 12px;
}
.more { font-size: 12px; color: var(--blue) }
@media (max-width: 900px) {
  .schedule { gap: 10px; position: relative }
  .backlog-toggle { display: block }
}
@container (max-width: 490px) {
  .calendar-tools { flex-wrap: wrap; gap: 4px; font-size: 14px }
  .chevs > button { padding-inline: 4px }
  .viewtoggle button { width: 30px }
}
</style>
