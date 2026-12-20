<script setup lang="ts">
import { computed, ref } from 'vue'
import { summarize } from '../../packages/shared/activity'
import { useHub, icon } from './store'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ details: [] }>()
const s = useHub()
const year = ref(s.today.slice(0, 4)),
  appId = ref(''),
  mode = ref(0)
const years = computed(() =>
  Array.from(
    new Set([
      s.today.slice(0, 4),
      ...s.usage.apps.flatMap((a) => Object.keys(a.days).map((d) => d.slice(0, 4))),
    ])
  )
    .sort()
    .reverse()
)
const stats = computed(() => summarize(s.usage, s.today, year.value, appId.value))
const bars = computed(() =>
  stats.value.weeks.map((w) => ({
    ...w,
    value: w.from > s.today ? 0 : mode.value === 1 ? w.count : w.total,
  }))
)
const max = computed(() => Math.max(1, ...bars.value.map((b) => b.value)))
function label(cell: { date: string; level: number; value: number }) {
  return cell.level === -1
    ? ''
    : cell.date + ' · ' + (cell.level === -2 ? '未记录' : cell.value + ' 次')
}
</script>
<template>
  <div class="usage" :class="{ summary: compact }">
    <p v-if="s.usageError" role="alert">{{ s.usageError }}</p>
    <template v-else>
      <template v-if="!compact">
        <div class="flex">
          <select aria-label="年份" v-model="year">
            <option v-for="y in years" :key="y" :value="y">{{ y }} 年</option>
          </select>
          <select aria-label="应用范围" v-model="appId">
            <option value="">全部应用</option>
            <option v-for="a in s.usage.apps" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
          <small v-if="s.usage.paused" class="right">已暂停统计</small>
        </div>
        <div class="metrics">
          <div>
            <p>使用次数</p>
            <strong>{{ stats.total }}</strong> 次
          </div>
          <div>
            <p>活跃天数</p>
            <strong>{{ stats.active }}</strong> 天
          </div>
          <div>
            <p>使用过的应用</p>
            <strong>{{ stats.ranking.length }}</strong> 个
          </div>
        </div>
      </template>
      <div class="between">
        <h2>{{ compact ? '使用活动' : '使用趋势' }}</h2>
        <button v-if="compact" class="blue" @click="emit('details')">
          查看详情 <I name="right" :size="14" />
        </button>
        <GlassTrack v-else class="segments modes" aria-label="使用趋势">
          <button
            v-for="(name, index) in ['每天', '每周', '累计总量']"
            :key="name"
            :aria-pressed="mode === index"
            @click="mode = index"
          >
            {{ name }}
          </button>
        </GlassTrack>
      </div>
      <div class="diagram" :style="{ '--weeks': stats.weeks.length }">
        <div
          v-if="mode === 0"
          class="heat"
          role="img"
          :aria-label="year + ' 年活跃 ' + stats.active + ' 天，使用 ' + stats.total + ' 次'"
        >
          <b v-for="d in stats.cells" :key="d.date" :class="'v' + d.level" :title="label(d)"></b>
        </div>
        <div v-else class="bars">
          <b
            v-for="b in bars"
            :key="b.from"
            :style="{ height: (b.value / max) * 100 + '%' }"
            :title="b.from + ' 至 ' + b.to + ' · ' + b.value + ' 次'"
          ></b>
        </div>
        <div class="months">
          <small
            v-for="m in stats.months"
            :key="m.label"
            :style="{ gridColumn: m.column + ' / span 3' }"
            >{{ m.label }}</small
          >
        </div>
      </div>
      <div class="between">
        <small v-if="compact"
          >{{ s.usage.paused ? '已暂停统计 · ' : '' }}今年活跃 {{ stats.active }} 天 · 使用
          {{ stats.total }} 次</small
        >
        <small v-else
          >{{ year }}-01-01 至 {{ year === s.today.slice(0, 4) ? s.today : year + '-12-31' }}</small
        >
        <div v-if="!mode" class="legend">
          <b class="v-2"></b>未记录　少<b
            v-for="(t, k) in ['0', '1–2', '3–4', '5–7', '8+']"
            :key="t"
            :title="t + ' 次'"
            :class="'v' + k"
          ></b
          >多
        </div>
        <small v-else>最高 {{ max === 1 && !stats.total ? 0 : max }} 次</small>
      </div>
      <template v-if="!compact">
        <h2>各应用使用频次</h2>
        <table v-if="stats.total">
          <thead>
            <tr>
              <th>应用名称</th>
              <th>使用占比</th>
              <th>使用次数 ↓</th>
              <th>活跃天数</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in stats.ranking" :key="a.id">
              <td>
                <div class="flex">
                  <img class="app-icon" :src="icon(a.id)" width="26" alt="" /><span class="cut" :title="a.name">{{
                    a.name
                  }}</span>
                </div>
              </td>
              <td>
                <div class="flex">
                  <span class="track"
                    ><b :style="{ width: (a.count / stats.total) * 100 + '%' }"></b></span
                  ><small>{{ ((a.count / stats.total) * 100).toFixed(1) }}%</small>
                </div>
              </td>
              <td>{{ a.count }} 次</td>
              <td>{{ a.active }} 天</td>
            </tr>
          </tbody>
        </table>
        <p v-else>
          暂无使用记录。{{
            s.usage.paused
              ? '可在数据管理中恢复统计。'
              : '打开工作规划或其他应用后，这里会显示使用情况。'
          }}
        </p>
        <p>打开或切回应用记 1 次。重复点击、后台刷新和从设置返回不计入。</p>
      </template>
    </template>
  </div>
</template>
<style scoped>
.usage select {
  min-width: 112px;
}
.summary {
  border-top: 1px solid var(--border);
  padding-top: 24px;
  margin-top: 26px;
}
.metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin: 24px 0;
  border-bottom: 1px solid var(--border);
  padding-bottom: 21px;
  font-size: 13px;
}
.metrics > div + div {
  border-left: 1px solid var(--border);
  padding-left: 15%;
}
.metrics strong {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.3;
}
.diagram {
  /* Keep the hover outline inside the scrollport without shifting the grid. */
  margin: 15px -3px 10px;
  padding: 3px 3px 0;
  overflow-x: auto;
}
.heat,
.months,
.bars {
  display: grid;
  grid-template-columns: repeat(var(--weeks), minmax(0, 1fr));
  gap: clamp(2px, 0.25vw, 4px);
  min-width: 520px;
}
.heat {
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 1fr);
}
.heat b,
.legend b {
  aspect-ratio: 1;
  border-radius: 3px;
}
.heat b:hover:not(.v-1) {
  outline: 1px solid var(--blue);
  outline-offset: 1px;
}
.v-2 {
  border: 1px solid var(--border);
}
.v0 {
  background: var(--border);
}
.v1 {
  background: #c8dcff;
}
.v2 {
  background: #8ab4ff;
}
.v3 {
  background: #5284fa;
}
.v4 {
  background: #2451dc;
}
.months {
  margin-top: 8px;
}
.months small,
.legend {
  font-size: 12px;
  white-space: nowrap;
  color: var(--secondary);
}
.legend {
  display: flex;
  align-items: center;
  gap: 5px;
}
.legend b {
  width: 12px;
}
.bars {
  align-items: end;
  height: 105px;
  border-bottom: 1px solid var(--border);
  background: repeating-linear-gradient(var(--border) 0px 1px, transparent 1px 26px);
}
.bars b {
  background: var(--blue);
  border-radius: 3px 3px 0 0;
}
.modes {
  color: var(--secondary);
}
table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  margin: 6px 0 15px;
  font-variant-numeric: tabular-nums;
}
td,
th {
  text-align: left;
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}
th {
  font-weight: 400;
  font-size: 13px;
  color: var(--secondary);
}
:is(td, th):nth-child(n + 3) {
  width: 16%;
  text-align: right;
}
td:nth-child(1) {
  padding-right: 18px;
}
td small {
  width: 46px;
  text-align: right;
}
.track {
  height: 7px;
  border-radius: 5px;
  background: var(--border);
  flex: 1;
}
.track b {
  display: block;
  background: var(--blue);
  height: 100%;
  border-radius: inherit;
}
</style>
