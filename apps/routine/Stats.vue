<script setup lang="ts">
import { computed, ref } from 'vue'
import { offset } from '../../packages/shared/model'
import { report, shortDate, type Habit } from '../../packages/shared/routine'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import HabitIcon from '../../packages/ui/HabitIcon.vue'
import I from '../../packages/ui/Icon.vue'

const props = defineProps<{ items: Habit[]; today: string }>()
const span = ref(7)
const page = ref(0)
const filter = ref('')
const year = computed(() => +props.today.slice(0, 4) - page.value)
const end = computed(() => span.value ? offset(props.today, -page.value * span.value) : page.value ? year.value + '-12-31' : props.today)
const start = computed(() => span.value ? offset(end.value, 1 - span.value) : year.value + '-01-01')
function label(d: string) {
  return (d.slice(0, 4) === props.today.slice(0, 4) ? '' : d.slice(0, 4) + '年') + shortDate(d)
}
const result = computed(() => {
  const dates: string[] = []
  for (let d = start.value; d <= end.value; d = offset(d, 1)) dates.push(d)
  return report(props.items.filter(h => !filter.value || filter.value === h.id), dates)
})
const bars = computed(() => {
  if (span.value) return result.value.daily.map(d => ({ label: +d.date.slice(-2), ...d }))
  return Array.from({ length: +end.value.slice(5, 7) }, (_, i) => {
    const month = result.value.daily.filter(d => +d.date.slice(5, 7) === i + 1)
    return { date: year.value + '年' + (i + 1) + '月', label: i + 1, done: month.reduce((n, d) => n + d.done, 0) }
  })
})
const max = computed(() => Math.max(1, ...bars.value.map(d => d.done)))
</script>

<template>
  <div class="r toolbar">
    <h2>{{ span ? label(start) + ' — ' + label(end) : year + '年' }}</h2>
    <GlassTrack actions>
      <button title="上一周期" @click="page++"><I name="left" /></button>
      <button title="下一周期" :disabled="!page" @click="page--"><I name="right" /></button>
    </GlassTrack>
    <div class="sp"></div>
    <GlassTrack class="track">
      <button v-for="n in [7, 30, 0]" :key="n" :aria-pressed="span === n" @click="span = n; page = 0">{{ n ? n + '天' : '全年' }}</button>
    </GlassTrack>
    <select v-model="filter" aria-label="统计习惯"><option value="">全部习惯</option>
      <option v-for="h in items" :key="h.id" :value="h.id">{{ h.title }}</option>
    </select>
  </div>
  <div class="art metrics">
    <div>完成率<b>{{ result.planned ? Math.round(result.done / result.planned * 100) + '%' : '—' }}</b></div>
    <div>完成项数<b>{{ result.done }} / {{ result.planned }}</b></div>
    <div>全部达标<b>{{ result.full }} 天</b></div>
  </div>
  <div class="charts">
    <section class="panel">
      <h2>{{ span ? '每日' : '每月' }}完成项数</h2>
      <div class="plot">
        <div v-for="(d,i) in bars" :key="d.date" :title="d.date + ' · ' + d.done + ' 项'">
          <b v-if="span !== 30">{{ d.done }}</b>
          <i :style="{ height: d.done / max * 82 + '%' }" />
          <small>{{ span !== 30 || i % 5 === 0 ? d.label : '' }}</small>
        </div>
      </div>
    </section>
    <section class="panel">
      <h2>各习惯完成率</h2>
      <p v-if="!result.rows.length" class="empty">这段时间没有安排习惯</p>
      <button v-for="r in result.rows" :key="r.h.id" class="r rank" :title="r.h.title + ' · ' + r.done + ' / ' + r.planned"
        @click="filter = filter ? '' : r.h.id">
        <HabitIcon :icon="r.h.icon" :color="r.h.color" :size="36" /><b class="cut">{{ r.h.title }}</b>
        <progress class="sp" :value="r.percent" max="100" :style="{ '--fill': r.h.color }" />
        <span>{{ r.percent }}%</span><I :name="filter ? 'back' : 'right'" :size="15" />
      </button>
    </section>
  </div>
</template>

<style scoped>
.toolbar { flex-wrap: wrap; }
.toolbar select { width: 130px; }
.metrics { display: flex; align-items: center; justify-content: space-evenly; padding-right: 27%; height: clamp(125px, 16vw, 200px); }
.metrics > div { font-weight: 600; }
.metrics b { display: block; font-size: clamp(20px, 3.1vw, 42px); margin-top: 8px; }
.charts { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px; margin-top: 16px; }
.rank { width: 100%; padding-block: 7px; border-bottom: 1px solid var(--border); }
.rank b { width: 24%; }
.rank span { width: 44px; text-align: right; }
.plot { height: 250px; display: flex; margin: 24px 0; background: repeating-linear-gradient(to top, var(--border) 0 1px, transparent 1px 20%); }
.plot div { position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: end; }
.plot i { width: 70%; max-width: 38px; background: linear-gradient(#79ceff,#3284ff); border-radius: 6px 6px 0 0; }
.plot small { position: absolute; top: 102%; color: var(--muted); }
@media (max-width: 720px) { .charts { grid-template-columns: 100%; } .metrics { padding-right: 28%; font-size: 12px; } }
</style>
