<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, FileText, NotebookPen, Sparkles } from 'lucide-vue-next'
import { dayKey, offset, week, weekdays } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DatePicker from '../plan/DatePicker.vue'
import { cover } from './art'
import { label, plain, type Folder, type Note } from './book'
import { activityByDay, monthDays, shiftDate, yearGrid, type CalendarMode } from './calendar'

const props = defineProps<{ notes: Note[]; folders: Map<string, Folder>; encrypted: boolean }>()
const date = defineModel<string>('date', { required: true })
const mode = defineModel<CalendarMode>('mode', { required: true })
const emit = defineEmits<{ open: [id: string]; daily: [date: string]; annual: [year: number] }>()
const modes = { month: '月历', week: '周历', year: '年度热力图' }
const units = { month: '月', week: '周', year: '年' }
const today = ref(dayKey())
const content = ref<HTMLElement>()
const splitYear = ref(false)
const resize = new ResizeObserver(([entry]) => { splitYear.value = entry.contentRect.width < 730 })
const refresh = () => { today.value = dayKey() }
let timer: number
onMounted(() => {
  resize.observe(content.value!)
  timer = window.setInterval(refresh, 60000)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  resize.disconnect()
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
})
const index = computed(() => activityByDay(props.notes))
const selected = computed(() => index.value.get(date.value))
const year = computed(() => Number(date.value.slice(0, 4)))
const heat = computed(() => yearGrid(year.value, splitYear.value))
const days = computed(() => mode.value === 'week' ? week(date.value) : monthDays(date.value))
const activeDays = computed(() => heat.value.days.filter(d => count(d.date)).length)
const fullDate = computed(() => new Date(date.value + 'T12:00:00').toLocaleDateString('zh-CN', {
  month: 'long', day: 'numeric', weekday: 'long',
}))
const grid = ref<HTMLElement>()
const hover = ref('')
function count(key: string) {
  return index.value.get(key)?.entries.length ?? 0
}
function intensity(key: string) {
  const n = count(key)
  return n < 3 ? n : n < 5 ? 3 : 4
}
function description(key: string) {
  return key + '，' + count(key) + ' 篇' + (index.value.get(key)?.daily ? '，有每日笔记' : '')
}
function change(step: number) {
  date.value = shiftDate(date.value, mode.value, step)
}
function navigate(event: KeyboardEvent) {
  const vertical = mode.value === 'year'
  const step = { ArrowLeft: vertical ? -7 : -1, ArrowRight: vertical ? 7 : 1,
    ArrowUp: vertical ? -1 : -7, ArrowDown: vertical ? 1 : 7 }[event.key]
  if (!step) return
  event.preventDefault()
  date.value = offset(date.value, step)
  nextTick(() => grid.value?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus())
}
watch([date, mode], () => { hover.value = '' })
function summary(note: Note) {
  const folder = note.day ? '每日笔记' : props.encrypted ? '加密文件夹' : props.folders.get(note.folder)?.name || '其他'
  const text = plain(note.body).trim().slice(0, 90)
  return text ? folder + ' · ' + text : folder
}
</script>

<template>
  <div class="page-scroll notebook-calendar">
    <section ref="content" class="calendar-content" aria-label="日历视图">
      <div class="calendar-head">
        <h1 v-if="mode === 'year'">{{ year }} 年</h1>
        <DatePicker v-else v-model="date" />
        <div class="date-nav">
          <button class="square" :title="'上一' + units[mode]" @click="change(-1)"><ChevronLeft :size="17" /></button>
          <button class="today" @click="date = dayKey()">今天</button>
          <button class="square" :title="'下一' + units[mode]" @click="change(1)"><ChevronRight :size="17" /></button>
        </div>
        <GlassTrack class="calendar-modes" aria-label="日历范围">
          <button v-for="(text, key) in modes" :key="key" :aria-pressed="mode === key" @click="mode = key">{{ text }}</button>
        </GlassTrack>
      </div>
      <div v-if="mode !== 'year'" ref="grid" class="calendar-grid" :class="{ weekly: mode === 'week' }" @keydown="navigate">
        <div v-for="d in weekdays" :key="d" class="weekday">{{ d }}</div>
        <button v-for="key in days" :key="key" :data-date="key" :data-count="count(key)"
          :class="{ outside: mode === 'month' && key.slice(0, 7) !== date.slice(0, 7) }"
          :aria-label="description(key)" :aria-pressed="key === date" :aria-current="key === today ? 'date' : undefined"
          :tabindex="key === date ? 0 : -1" @click="date = key">
          <span class="day-number">{{ mode === 'week' ? +key.slice(5, 7) + '/' : '' }}{{ +key.slice(-2) }}</span>
          <BookOpen v-if="index.get(key)?.daily" class="daily-icon" :size="14" />
          <span v-if="count(key)" class="day-total"><i :data-level="intensity(key)"></i>{{ count(key) }}<span>篇</span></span>
        </button>
      </div>
      <div v-else class="heatmap">
        <div class="heat-heading">
          <strong>{{ activeDays }}</strong> 天有创作记录
          <button v-if="!encrypted" @click="emit('annual', year)"><Sparkles :size="14" />查看年度笔记</button>
        </div>
        <div ref="grid" class="heat-scroll" @keydown="navigate" @mouseleave="hover = ''">
          <div class="heat-grid" :style="{ '--columns': heat.columns }">
            <span v-for="m in heat.months" :key="m.month" class="heat-month" :style="{ gridColumn: m.column + 1, gridRow: m.row }">{{ m.month }}月</span>
            <div v-if="splitYear" class="heat-gap"></div>
            <template v-for="row in splitYear ? [2, 11] : [2]" :key="row">
              <span v-for="(d, i) in weekdays" :key="d" class="heat-weekday" :style="{ gridColumn: 1, gridRow: i + row }">{{ i % 2 ? '' : d }}</span>
            </template>
            <button v-for="cell in heat.days" :key="cell.date" :data-date="cell.date" :data-level="intensity(cell.date)"
              :style="{ gridColumn: cell.column + 1, gridRow: cell.row + 1 }" :aria-label="description(cell.date)"
              :aria-pressed="date === cell.date" :tabindex="date === cell.date ? 0 : -1"
              :aria-current="cell.date === today ? 'date' : undefined" @mouseenter="hover = cell.date" @click="date = cell.date" />
          </div>
        </div>
        <div class="heat-info">
          <span>{{ description(hover || date) }}</span>
          <div>少<i v-for="level in 5" :key="level" :data-level="level - 1"></i>多</div>
        </div>
      </div>
      <div class="activity-head">
        <h2>{{ fullDate }}</h2><small>{{ count(date) }} 篇</small>
        <button v-if="!encrypted" @click="emit('daily', date)">
          <NotebookPen :size="15" />{{ selected?.daily ? '打开每日笔记' : '写每日笔记' }}
        </button>
      </div>
      <div v-if="!selected?.entries.length" class="no-entries">
        <CalendarDays :size="23" />这一天没有创建或编辑记录
      </div>
      <div v-else class="calendar-results">
        <button v-for="{note, created} in selected.entries" :key="note.id" class="activity-entry" @click="emit('open', note.id)">
          <img v-if="cover(note.cover)" :src="cover(note.cover)" alt="" loading="lazy" />
          <span v-else class="empty-cover"><FileText :size="20" /></span>
          <span class="entry-text">
            <strong class="cut">{{ label(note) }}</strong>
            <small class="cut">{{ summary(note) }}</small>
          </span>
          <span class="entry-badge" :class="{ created }">{{ created ? '新建' : '编辑' }}</span>
          <ChevronRight :size="15" />
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.calendar-content {
  width: min(1040px, 100% - clamp(28px, 7cqw, 76px)); margin: 0 auto; padding: 16px 0 70px;
  --wash: color-mix(in srgb, var(--blue) 9%, var(--paper));
  --green: light-dark(#138169, #67dabd);
}
.calendar-head, .date-nav, .activity-head, .activity-head button, .heat-heading, .heat-heading button,
.heat-info, .heat-info div, .activity-entry, .no-entries { display: flex; align-items: center }
.calendar-head { gap: 14px; margin-bottom: 22px; flex-wrap: wrap }
.calendar-head h1, .calendar-head :deep(.trigger) { font-size: clamp(20px, 3.8cqw, 26px); line-height: 1.2; font-weight: 680; margin: 0 }
.calendar-head :deep(.trigger:hover) { color: var(--blue) }
.date-nav { color: var(--muted); gap: 2px }
.date-nav button { font-size: 13px; border-radius: 8px }
.today { padding: 6px 8px; color: var(--ink) }
.today:hover, .activity-entry:hover { background: var(--hover) }
.calendar-modes {
  margin-left: auto; gap: 2px; background: var(--bar); padding: 3px; border-radius: 12px;
  color: var(--muted); --glass-radius: 9px;
}
.calendar-modes button { border-radius: 9px; padding: 7px 13px; font-size: 13px; font-weight: 530 }
.calendar-modes button[aria-pressed=true] { color: var(--blue); background: var(--paper); box-shadow: 0 1px 4px var(--shade) }
.calendar-grid {
  --grid-radius: 16px;
  display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); background: var(--border);
  gap: 1px; border: 1px solid var(--border); border-radius: var(--grid-radius); overflow: clip;
}
.weekday { background: var(--bar); color: var(--muted); text-align: center; line-height: 34px; font-size: 12px }
.calendar-grid button {
  height: clamp(58px, min(10cqw, 10vh), 86px); background: var(--paper); position: relative;
  padding: 6px; font-size: 14px; font-variant-numeric: tabular-nums;
}
.calendar-grid button.outside { color: var(--muted); background: color-mix(in srgb, var(--bar) 53%, var(--paper)) }
.calendar-grid button:hover { background: var(--wash) }
.calendar-grid button[aria-pressed=true] { color: var(--blue); background: var(--wash); box-shadow: inset 0 0 0 2px var(--blue); border-radius: 10px }
.calendar-grid button[aria-pressed=true]:nth-last-child(7) { border-bottom-left-radius: calc(var(--grid-radius) - 1px) }
.calendar-grid button[aria-pressed=true]:last-child { border-bottom-right-radius: calc(var(--grid-radius) - 1px) }
.day-number { position: absolute; top: 6px; left: 7px; min-width: 26px; height: 26px; display: grid; place-items: center; font-weight: 540 }
[aria-current=date] .day-number { border-radius: 15px; background: var(--blue); color: var(--paper); font-weight: 650 }
.daily-icon { position: absolute; right: 10px; top: 12px; color: var(--blue) }
.day-total { position: absolute; bottom: 8px; left: 14px; display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--green) }
.day-total i { width: 7px; height: 7px; border-radius: 50%; margin-right: 2px }
.weekly button { height: 94px }
.weekly .day-number { left: 50%; transform: translateX(-50%); top: 15px; padding: 0 8px; font-size: 15px }
.weekly .day-total { left: 50%; transform: translateX(-50%); white-space: nowrap; bottom: 16px }
.weekly .daily-icon { top: 47px; right: calc(50% - 7px); width: 12px }
.heatmap { padding: clamp(12px, 2.6cqw, 26px); border: 1px solid var(--border); border-radius: 16px }
.heat-heading { gap: 6px; font-size: 13px; margin-bottom: 18px }
.heat-heading strong { font-size: 20px; font-weight: 630; color: var(--green) }
.heat-heading button, .activity-head button { margin-left: auto; color: var(--blue); gap: 6px; font-size: 13px }
.heat-scroll { overflow-x: auto; scrollbar-width: thin; overscroll-behavior: contain }
.heat-grid {
  display: grid; grid-template-columns: 18px repeat(var(--columns), minmax(0, 1fr));
  gap: 3px; padding: 4px 5px 8px 0; color: var(--muted); font-size: 11px; align-items: center;
}
.heat-month { width: max-content; margin-bottom: 5px }
.heat-gap { grid-row: 9; grid-column: 1 / -1; height: 10px }
.heat-weekday { line-height: 1 }
.heat-grid button { aspect-ratio: 1; border-radius: 3px; width: 100%; min-width: 0; padding: 0 }
[data-level="0"] { background: light-dark(#eef1f4, #343840) }
[data-level="1"] { background: light-dark(#a4ebd6, #205d56) }
[data-level="2"] { background: light-dark(#50cfac, #248b78) }
[data-level="3"] { background: light-dark(#21ab8c, #44bfa2) }
[data-level="4"] { background: light-dark(#07826a, #85e9ca) }
.heat-grid button:is(:hover, [aria-pressed=true]) { outline: 2px solid var(--blue); outline-offset: 1px }
.heat-info { color: var(--muted); font-size: 12px; justify-content: space-between; margin-top: 12px; flex-wrap: wrap; gap: 8px }
.heat-info div { gap: 4px }
.heat-info i { width: 11px; height: 11px; border-radius: 3px }
.activity-head { margin: 26px 0 8px; gap: 10px; flex-wrap: wrap }
.activity-head h2 { font-size: 17px; font-weight: 630; margin: 0 }
.activity-head button { padding: 7px 10px; border-radius: 9px; background: var(--wash) }
.activity-head button:hover { background: color-mix(in srgb, var(--blue) 15%, var(--paper)) }
.activity-entry { width: 100%; gap: 12px; text-align: left; padding: 11px 10px; border-radius: 12px; color: var(--muted) }
.activity-entry img, .empty-cover { width: 48px; height: 44px; object-fit: cover; border-radius: 8px; flex: none }
.empty-cover { display: grid; place-items: center; background: var(--bar) }
.entry-text { flex: 1; min-width: 0; display: grid; gap: 4px }
.entry-text strong { font-size: 15px; font-weight: 550; color: var(--ink) }
.entry-badge { color: var(--blue); font-size: 12px; background: var(--wash); border-radius: 6px; padding: 3px 7px }
.entry-badge.created { color: var(--green); background: color-mix(in srgb, var(--green) 10%, transparent) }
.no-entries { color: var(--muted); font-size: 13px; justify-content: center; padding: 34px 0; gap: 9px }
@container (max-width: 560px) {
  .heat-grid { gap: 2px; font-size: 10px }
  .heat-grid button { border-radius: 2px }
  .calendar-head { gap: 10px; margin-bottom: 14px }
  .date-nav { margin-left: auto }
  .calendar-modes { width: 100%; justify-content: center }
  .calendar-modes button { flex: 1 0 auto; padding: 6px }
  .day-number { left: 3px; top: 3px; min-width: 23px; height: 23px; font-size: 13px }
  .weekly .day-number { font-size: 12px; padding: 0 3px }
  .day-total { left: 9px; font-size: 11px }
  .day-total span { display: none }
  .daily-icon { top: 8px; right: 4px; width: 11px }
  .activity-head { gap: 6px }
  .activity-head h2 { font-size: 15px }
  .activity-entry { padding-inline: 2px; gap: 9px }
}
</style>
