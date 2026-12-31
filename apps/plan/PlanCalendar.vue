<script setup lang="ts">
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { usePageHistory } from '../../packages/sdk/navigation'
import { computed, onUnmounted, ref, watch } from 'vue'
import { dayKey, weekdays, type Item } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { calendarDays, proposeSchedule, shift, views, timeLabel, timeRange, type Settings, type View } from './calendar'
import DatePicker from './DatePicker.vue'
import TimeGrid from './TimeGrid.vue'
import '../../packages/ui/dialog.css'

const p = defineProps<{
  items: Item[]; settings: Settings; saving: boolean; update: (changes: Item[]) => Promise<boolean>
}>()
const emit = defineEmits<{ edit: [task: Item]; toggle: [task: Item] }>()
const date = defineModel<string>({ required: true })
const view = ref<View>('周')
useAssistantPage(() => ({ view: view.value + '视图', selection: '选中日期 ' + date.value }))
const folded = ref(false)
function setFolded(value: boolean) {
  folded.value = value
  window.awh.request('plan-folded', value)
}
usePageHistory(() => [view.value, date.value], ([mode, day]) => {
  view.value = mode
  date.value = day
})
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
  window.awh.request('plan-drag', task.id)
}
function stop() {
  if (dragging.value?.task.time) window.awh.request('plan-drag', '')
  dragging.value = undefined
  hoverDay.value = ''
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'plan-settings') folded.value = payload.folded === true
  if (type !== 'plan-drag') return
  const task = p.items.find(t => t.id === payload && !t.time && !t.done)
  if (task) dragging.value = { task, grab: 0 }
  else stop()
}))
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

const dialog = ref<HTMLDialogElement>()
const draft = ref<Item[]>([])
const pending = ref<Item[]>([])
function plan(ids: string[]) {
  const included = new Set(ids)
  pending.value = p.items.filter(t => included.has(t.id) && !t.done && !t.time)
  draft.value = proposeSchedule(p.items, pending.value, range.value, p.settings, new Date())
  dialog.value!.showModal()
}
watch([() => p.items, () => p.settings], () => dialog.value?.close())
async function confirm() {
  const latest = proposeSchedule(p.items, pending.value, range.value, p.settings, new Date())
  if (latest.some((t, i) => draft.value[i]?.time !== t.time || draft.value[i].date !== t.date)
    || latest.length !== draft.value.length) {
    draft.value = latest
    return
  }
  if (await p.update(draft.value)) dialog.value?.close()
}
defineExpose({ plan })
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
      <TimeGrid v-else v-model="date" :folded="folded" @update:folded="setFolded" :days="days" :settings="settings" :items="items" :now="now" :today="today"
        :dragging="dragging" :saving="saving" @start="start" @update="update([$event])"
        @toggle="emit('toggle', $event)" @edit="emit('edit', $event)" />
    </section>
    <dialog ref="dialog" aria-label="智能排程" @close="draft = []">
      <div class="r heading">
        <h2>智能排程</h2><div class="sp"></div>
        <button title="关闭" @click="dialog?.close()"><I name="close" /></button>
      </div>
      <p v-if="!pending.length">当前没有待安排的任务。</p>
      <p v-else-if="!draft.length">所选日期内没有足够的空闲时间，请切换日期或调整工作习惯。</p>
      <template v-else>
        <div class="proposals">
          <div v-for="t in draft" :key="t.id" class="r proposal">
            <span class="cut sp" :title="t.title">{{ t.title }}</span>
            <span>{{ t.date.slice(5) }}　{{ timeRange(t, settings.clock12) }}</span>
          </div>
        </div>
        <p v-if="pending.length > draft.length">剩余 {{ pending.length - draft.length }} 项将保留在待安排中。</p>
      </template>
      <div class="r actions">
        <button class="btn" @click="dialog?.close()">{{ draft.length ? '取消' : '知道了' }}</button>
        <button v-if="draft.length" class="btn primary" :disabled="saving" @click="confirm">确认排程</button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.schedule {
  display: flex;
  flex: 1;
  min-height: 0;
  padding: 18px 0 22px;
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
.heading { height: var(--control-height); gap: 5px; flex: none }
.heading h2 { font-size: 19px; font-weight: 600 }
.heading button { width: 28px; text-align: center }
dialog {
  width: min(470px, 94vw);
  padding: 20px 24px;
  color: inherit;
}
dialog p { margin: 16px 0 }
.proposals { margin-top: 12px; max-height: 50vh; overflow-y: auto }
.proposal { gap: 14px; min-height: 42px; border-top: 1px solid var(--border) }
.proposal span + span { color: var(--muted); font-size: 13px }
.actions { justify-content: end; gap: 10px; margin-top: 18px }
@container (max-width: 490px) {
  .calendar-tools { flex-wrap: wrap; gap: 4px; font-size: 14px }
  .chevs > button { padding-inline: 4px }
  .viewtoggle button { width: 30px }
}
</style>
