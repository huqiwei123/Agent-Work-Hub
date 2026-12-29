<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { periods, sourceNames, summarizeUsage, type TokenSource, type UsageReport } from '../../packages/shared/tokenUsage'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { dayKey } from '../../packages/shared/model'
import { call, useHub } from './store'

const s = useHub()
const report = shallowRef<UsageReport>()
const error = ref(false)
const provider = ref('')
const period = ref(1)
const help = ref(false)
const rows = computed(() => report.value ? summarizeUsage(report.value, s.connections) : [])
const selected = computed(() => rows.value.find(row => row.id === (provider.value || s.model.id)) ?? rows.value[0])
const current = computed(() => selected.value?.periods[period.value])
const sources = Object.keys(sourceNames) as TokenSource[]
const fmt = (value: number) => value.toLocaleString('zh-CN')
const display = (item: { total: number; calls: number; missing: number }) =>
  item.calls && item.calls === item.missing ? '—' : fmt(item.total)
const other = (item: { total: number; input: number; output: number }) => item.total - item.input - item.output
const axis = computed(() => {
  const peak = Math.max(1, ...current.value.bars.map(bar => bar.total))
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(peak / 4)))
  return Math.ceil(peak / 4 / unit) * unit
})
const dateRange = computed(() => {
  const start = current.value.start
  if (period.value === 0) return start
  if (period.value === 2) return start.slice(0, 7)
  const end = new Date(start + 'T12:00:00')
  end.setDate(end.getDate() + 6)
  return start + ' 至 ' + dayKey(end)
})
function label(i: number) {
  if (period.value === 0) return String(i).padStart(2, '0') + ':00'
  return period.value === 1 ? '周' + '一二三四五六日'[i] : i + 1 + '日'
}
function choose(id: string, index: number) {
  provider.value = id
  period.value = index
}
let timer: ReturnType<typeof setInterval>
let loading = false
async function refresh() {
  if (loading) return
  loading = true
  try {
    report.value = await call('tokenUsage')
    error.value = false
  } catch {
    error.value = true
  } finally { loading = false }
}
onMounted(() => {
  void refresh()
  timer = setInterval(() => { if (!document.hidden) void refresh() }, 15000)
  window.addEventListener('focus', refresh)
})
onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('focus', refresh)
})
</script>

<template>
  <div class="token-usage">
    <div class="between intro">
      <span>本机 · 当前工作空间　同一提供商下的所有模型合并统计</span>
      <button class="explain" :aria-expanded="help" @click="help = !help"><I name="help" :size="16" />统计说明</button>
    </div>
    <p v-if="help" class="details">
      每条提供商连接单独统计。仅计算 AWH 发起的调用，不含连接测试。按本机时间统计，周一为每周第一天。
      未返回用量的调用不计入合计，全部缺失时显示「—」。其他来源包括翻译、笔记生成等独立请求。
      <template v-if="report">自 {{ report.since }} 开始记录。</template>
    </p>
    <p v-if="error" role="alert">无法刷新用量。<button class="blue" @click="refresh">重试</button></p>
    <p v-if="report?.incomplete" role="alert">部分用量未能保存，统计可能不完整。</p>
    <p v-if="!report && !error">正在读取用量…</p>
    <p v-else-if="report && !rows.length">暂无提供商。添加模型连接并使用智能体后，即可在此查看用量。</p>
    <template v-if="selected && report">
      <div class="overview">
        <table aria-label="各提供商 Token 用量">
          <thead><tr><th>提供商</th><th v-for="name in periods" :key="name">{{ name }}</th></tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" :class="{ selected: selected.id === row.id }">
              <th scope="row">
                <button class="provider" :title="row.name" @click="choose(row.id, period)">
                  <span :class="row.kind"><I :name="row.kind === 'codex' ? 'code' : row.kind === 'claude' ? 'spark' : 'device'" :size="19" /></span>
                  <span class="cut">{{ row.name }}</span><small v-if="row.removed">已移除</small>
                </button>
              </th>
              <td v-for="(item, i) in row.periods" :key="i">
                <button :aria-pressed="selected.id === row.id && period === i" @click="choose(row.id, i)"
                  :aria-label="row.name + ' ' + periods[i] + ' ' + display(item) + ' Token，未返回用量 ' + item.missing + ' 次'">
                  <I v-if="selected.id === row.id && period === i" name="check" :size="15" />
                  {{ display(item) }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="between trend">
        <h2 class="cut">{{ selected.name }} · 用量趋势</h2>
        <GlassTrack class="segments" aria-label="统计周期">
          <button v-for="(name, i) in ['日', '周', '月']" :key="name" :aria-pressed="period === i"
            @click="period = i">{{ name }}</button>
        </GlassTrack>
      </div>
      <div class="panel">
        <div class="between summary">
          <span><b>{{ display(current) }}</b> Token</span>
          <span><I name="calendar" :size="16" /> {{ dateRange }}</span>
        </div>
        <div v-if="current.calls > current.missing" class="legend">
          <span><i class="input" />输入 <b>{{ fmt(current.input) }}</b></span>
          <span><i class="output" />输出 <b>{{ fmt(current.output) }}</b></span>
          <span v-if="other(current)"><i class="unknown" />未拆分 <b>{{ fmt(other(current)) }}</b></span>
        </div>
        <div v-if="current.total" class="plot">
          <div v-for="i in 5" :key="i" class="tick" :style="{ bottom: (i - 1) * 25 + '%' }">
            <span>{{ fmt((i - 1) * axis) }}</span>
          </div>
          <div v-for="(bar, i) in current.bars" :key="i" class="column" :tabindex="bar.calls ? 0 : undefined">
            <div v-if="bar.total" class="bar input" :style="{ height: bar.total / (4 * axis) * 100 + '%' }">
              <div class="unknown" :style="{ height: other(bar) / bar.total * 100 + '%' }" />
              <div class="output" :style="{ height: bar.output / bar.total * 100 + '%' }" />
            </div>
            <span v-else-if="bar.missing">—</span>
            <span v-if="period === 1 || i % (period === 0 ? 3 : 5) === 0" class="label">{{ label(i) }}</span>
            <div v-if="bar.calls" class="tooltip" :class="{ reverse: i >= current.bars.length / 2 }">
              <b>{{ label(i) }} · {{ display(bar) }} Token</b>
              <div v-if="bar.calls > bar.missing">输入 {{ fmt(bar.input) }}　输出 {{ fmt(bar.output) }}</div>
              <div v-if="other(bar)">未拆分 {{ fmt(other(bar)) }}</div>
              <div v-if="bar.missing">{{ bar.missing }} 次未返回用量</div>
            </div>
          </div>
        </div>
        <div v-else class="empty">{{ !current.calls ? '该时段暂无调用' : current.calls === current.missing ? '提供商未返回用量' : '该时段已知用量为 0' }}</div>
        <div class="between foot">
          <span>共 {{ current.calls }} 次调用<span v-if="current.missing">，其中 {{ current.missing }} 次未返回用量</span></span>
          <span v-if="current.start < report.since">自 {{ report.since }} 起统计</span>
          <span v-else>已统计 {{ current.calls - current.missing }} 次</span>
        </div>
      </div>
      <template v-if="current.total">
        <div class="between origin"><h2>用量来源</h2><small class="cut">{{ selected.name }} · {{ periods[period] }}</small></div>
        <div class="distribution">
          <i v-for="key of sources" :key="key" :class="'source-' + key"
            :style="{ flex: current.sources[key], display: current.sources[key] ? undefined : 'none' }" />
        </div>
        <div class="legend breakdown">
          <span v-for="key of sources" :key="key" :title="fmt(current.sources[key]) + ' Token'">
            <i :class="'source-' + key" />{{ sourceNames[key] }} <b>{{ +(100 * current.sources[key] / current.total).toFixed(1) }}%</b>
          </span>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.token-usage { font-variant-numeric: tabular-nums; container-type: inline-size; --accent: var(--blue) }
:global(.night .token-usage) { --accent: #98baff; --amount: #edf1fc }
.intro, .summary, .legend, .foot, .empty, .plot, thead { color: var(--secondary); font-size: 13px }
.intro { margin: -20px 0 21px }
.explain, .provider, .summary span, .legend span { display: flex; align-items: center; gap: 7px }
.explain { flex: none }
.explain:hover { color: var(--accent) }
.details { padding: 12px; background: var(--bar); border-radius: 9px; margin-bottom: 14px }
.panel, .overview { border: 1px solid var(--border); border-radius: 14px }
.overview { max-height: 320px; overflow: auto }
table { border-collapse: separate; border-spacing: 0; width: 100%; table-layout: fixed }
th, td { padding: 6px 4px; text-align: right; font-weight: 500 }
th:first-child { width: 33%; text-align: left; padding-left: 20px }
thead th { background: var(--bar); position: sticky; top: 0; z-index: 1; height: 39px; padding-right: 20px }
thead th:last-child { padding-right: 30px }
td:last-child { padding-right: 14px }
tbody :is(th, td) { border-top: 1px solid var(--border) }
.selected { background: color-mix(in srgb, var(--tint) 60%, var(--paper)) }
.selected th { color: var(--accent) }
.provider { max-width: 100%; gap: 11px; font-size: 15px; font-weight: 600 }
.provider small { flex: none; font-size: 11px }
.provider > span:first-child { display: grid; place-items: center; flex: none; width: 31px; height: 31px; border-radius: 9px; background: var(--tint); color: var(--accent) }
.provider > span.claude { background: #d6783820; color: #d77940 }
td button { display: flex; justify-content: flex-end; align-items: center; gap: 5px; width: 100%; height: 42px; padding: 0 16px 0 4px; font-size: clamp(14px, 2.1cqw, 17px); font-weight: 600; border-radius: 8px }
td button svg { margin-right: auto; margin-left: 7px }
td button:hover { background: var(--tint); color: var(--accent) }
td button[aria-pressed=true] { background: var(--blue); color: white }
.trend { margin: 25px 0 10px }
.segments { flex: none }
.segments > button { min-height: 30px; padding: 0 17px }
.panel { padding: 16px 22px 0 }
.summary, .foot { flex-wrap: wrap }
.summary b { font-size: 27px; font-weight: 650; color: var(--amount, #1d2331); line-height: 1.3 }
.legend { display: flex; flex-wrap: wrap; gap: 6px 20px; margin-top: 10px }
.legend i { width: 10px; height: 10px; border-radius: 3px }
.input, .source-chat { background: #4678f3 }
.output, .source-app { background: #21ad9a }
.unknown { background: #99a4b7 }
.source-workshop { background: #9880dc }
.source-other { background: #eeab4a }
.plot { position: relative; display: flex; margin: 25px 4px 40px 64px; height: clamp(125px, 18vh, 185px) }
.tick { position: absolute; inset-inline: 0; border-top: 1px dashed var(--border) }
.tick:first-child { border-top-style: solid }
.tick span { position: absolute; right: calc(100% + 9px); transform: translateY(-50%); font-size: 12px }
.column { position: relative; flex: 1; display: flex; align-items: flex-end; justify-content: center }
.column[tabindex]:is(:hover, :focus-visible) { background: var(--tint) }
.bar { width: 49%; max-width: 42px; min-height: 2px; border-radius: 5px 5px 0 0; overflow: hidden }
.label { position: absolute; top: calc(100% + 7px); font-size: 12px; white-space: nowrap }
.tooltip { display: none; position: absolute; top: 0; left: 75%; z-index: 1; width: max-content; pointer-events: none; background: var(--paper); border: 1px solid var(--border); border-radius: 10px; box-shadow: 0 4px 15px #13223b1c; padding: 10px 14px }
.tooltip.reverse { left: auto; right: 75% }
.column:is(:hover, :focus-visible) .tooltip { display: block }
.foot { border-top: 1px solid var(--border); padding: 12px 0 }
.origin { margin-top: 22px }
.origin h2 { flex: none }
.distribution { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; margin-top: 12px }
.breakdown { justify-content: space-between }
.empty { display: grid; place-items: center; height: 150px }
@container (max-width: 680px) {
  .intro { flex-wrap: wrap }
  .panel { padding-inline: 12px }
  .provider > span:first-child, td button svg { display: none }
  th:first-child { width: 30%; padding-left: 9px }
  td button, thead th, thead th:last-child, td:last-child { padding-right: 5px }
  .plot { margin-right: 10px; margin-left: 55px }
}
</style>
