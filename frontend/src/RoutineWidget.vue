<script setup lang="ts">
import { computed, ref } from 'vue'
import { week, weekdays } from '../../packages/shared/model'
import { amount, clock, complete, due, record, report, scheduled, templates, total, type Habit } from '../../packages/shared/routine'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import I from '../../packages/ui/Icon.vue'
import CardIcon from './CardIcon.vue'
import { call, useHub } from './store'
import type { Widget } from './widgetCatalog'

const props = defineProps<{ size: Widget['size']; preview?: boolean }>()
const s = useHub()
const saving = ref(false)
const days = computed(() => week(s.today))
const habits = computed(() => {
  if (!props.preview) return s.routines
  return templates(days.value[0]).map((h, i) => {
    h.id = String(i)
    for (const d of days.value) {
      if (d > s.today) break
      const value = d < s.today ? (+d.slice(-2) + i) % 4 ? h.goal : 0 : [5, 20, 1, 3, 10, 0][i]
      if (value) h.logs[d] = [{ time: '08:00', value }]
    }
    return h
  })
})
const today = computed(() => due(habits.value, s.today)
  .sort((a,b) => +complete(a, s.today) - +complete(b, s.today)))
const count = computed(() => today.value.filter(h => complete(h, s.today)).length)
const summary = computed(() => report(habits.value, days.value.filter(d => d <= s.today)))
const shown = computed(() => props.size === 'large'
  ? habits.value.filter(h => days.value.some(d => scheduled(h, d) || h.logs[d]?.length))
  : today.value)
function open(h?: Habit, date?: string) {
  if (!props.preview) s.openRoutine(h || props.size === 'large' ? '记录' : '今日', h?.id, date).catch(s.fail)
}
async function quick(h: Habit) {
  if (props.preview || saving.value) return
  if (complete(h, s.today)) return open(h, s.today)
  if (h.mode === '计时') return s.openRoutine('今日', h.id, s.today, true).catch(s.fail)
  saving.value = true
  try {
    const changed = record(h, s.today, { time: clock(), value: 1 })
    const rows = s.routines.map(item => item.id === h.id ? changed : item)
    await call('put', 'routine', rows)
    s.routines = rows
  } catch (e) {
    s.fail(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button v-if="size === 'small'" class="progress-tile" @click="open()">
    <span class="r"><CardIcon app="routine" :size="24" />习惯进度</span>
    <b>{{ count }} / {{ today.length }}</b>
    <progress :value="count" :max="today.length || 1" />
    <span>{{ !today.length ? '暂无安排' : count === today.length ? '今日已完成' : '今日还剩 ' + (today.length-count) + ' 项' }}</span>
  </button>
  <div v-else class="tracker">
    <button class="r heading" @click="open()">
      <CardIcon app="routine" :size="24" />
      <strong class="sp">{{ size === 'medium' ? '今日打卡' : '每周习惯' }}</strong>
      <span>今日 {{ count }} / {{ today.length }}</span><I name="right" :size="16" />
    </button>
    <div v-if="size === 'large'" class="week-grid labels">
      <span>习惯</span>
      <span v-for="(d,i) in days" :key="d" :class="{ blue: d === s.today }">{{ weekdays[i] }}<br />{{ +d.slice(-2) }}</span>
    </div>
    <div v-if="shown.length" class="scroll">
      <template v-for="h in shown" :key="h.id">
        <div v-if="size === 'medium'" class="r entry">
          <button class="r sp" :title="h.title" @click="open(h, s.today)">
            <HabitIcon :icon="h.icon" :color="h.color" :size="32" /><b class="cut sp">{{ h.title }}</b>
            <span v-if="h.mode !== '打卡'">{{ amount(total(h, s.today)) }} / {{ h.goal }} {{ h.unit }}</span>
          </button>
          <button class="action" :aria-label="h.title + (complete(h, s.today) ? '记录' : '打卡')" :disabled="saving" @click="quick(h)">
            <I v-if="complete(h, s.today)" name="check" />
            <template v-else>{{ h.mode === '计时' ? h.timer ? '计时' : '开始' : h.mode === '计数' ? '+1' : '打卡' }}</template>
          </button>
        </div>
        <div v-else class="week-grid entry">
          <button class="r" :title="h.title" @click="open(h, s.today)"><HabitIcon :icon="h.icon" :color="h.color" :size="30" /><b class="cut">{{ h.title }}</b></button>
          <button v-for="d in days" :key="d" :disabled="d > s.today || (!scheduled(h,d) && !h.logs[d])"
            :aria-label="h.title + ' ' + d" @click="open(h,d)">
            <I v-if="complete(h,d)" name="check" :size="16" />
            <span v-else-if="total(h,d)" class="blue">◐</span>
            <span v-else>{{ d > s.today || !scheduled(h,d) ? '–' : '○' }}</span>
          </button>
        </div>
      </template>
    </div>
    <button v-else class="empty" @click="s.openRoutine('今日').catch(s.fail)">{{ habits.length ? '暂无安排' : '添加习惯' }} ›</button>
    <div v-if="size === 'large' && summary.planned" class="r totals">
      本周完成率 <progress :value="summary.done" :max="summary.planned" class="sp" />
      <b>{{ Math.round(summary.done / summary.planned * 100) }}%</b>
    </div>
  </div>
</template>

<style scoped>
.progress-tile, .tracker { display: flex; flex-direction: column; height: 100%; width: 100%; padding: 17px 5cqw; font-variant-numeric: tabular-nums; }
.progress-tile { padding: 10cqw; justify-content: space-between; align-items: start; }
.progress-tile b { font-size: 17cqw; line-height: 1.2; }
progress { appearance: none; width: 59%; height: 8px; }
progress::-webkit-progress-bar { background: var(--rule); border-radius: 6px; }
progress::-webkit-progress-value { background: var(--blue); border-radius: 6px; }
.totals { padding: 15px 0 3px; border-top: 1px solid var(--rule); gap: 14px; }
.progress-tile span:first-child, .heading { font-weight: 600; font-size: 16px; }
.r { min-width: 0; gap: 8px; }
.heading { padding-bottom: 10px; }
.heading span, .labels, .entry span { color: var(--secondary); font-size: 13px; }
.scroll { flex: 1; min-height: 0; overflow-y: auto; }
.entry { padding: 6px 0; min-height: 46px; border-top: 1px solid var(--rule); }
.entry b { font-weight: 550; }
.action { color: var(--ink); font-weight: 600; background: var(--tint); border-radius: 9px; min-width: 48px; padding: 5px; text-align: center; }
.entry .i { background: #32b981; color: white; border-radius: 50%; padding: 2px; }
.week-grid { display: grid; grid-template-columns: 30% repeat(7, 1fr); align-items: center; text-align: center; }
.week-grid button:not(:first-child) { text-align: center; height: 30px; }
.week-grid button:hover { background: var(--tint); border-radius: 8px; }
.week-grid .blue { color: var(--blue); font-weight: 650; }
.labels { margin: 6px 0 12px; }
.labels span:first-child { text-align: left; }
.empty { margin: auto; color: var(--ink); }
</style>
