<script setup lang="ts">
import { computed, ref } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { categorySum, currency, shiftMonth, volume, type Book, type Entry } from './book'
import CategoryIcon from './CategoryIcon.vue'
const { book, entries, month } = defineProps<{ book: Book; entries: Entry[]; month: string }>()
const emit = defineEmits<{ detail: [category: string]; selectMonth: [month: string] }>()
const kind = ref<'收入' | '支出'>('支出')
const money = (n: number) => currency(n,book.mask)
const months = computed(() => Array.from({ length: 6 }, (_, i) => {
  const key = shiftMonth(month,i-5)
  const rows = book.entries.filter(e => e.date.startsWith(key))
  return { key, income: volume(rows,'收入'), expense: volume(rows,'支出') }
}))
const max = computed(() => Math.max(1,...months.value.flatMap(m => [m.income,m.expense])))
const total = computed(() => volume(entries,kind.value))
const categories = computed(() => {
  let start = 0
  return book.categories.filter(c => c.type === kind.value).map(c => ({ c, n: categorySum(entries,c.id) }))
    .filter(i => i.n > 0).sort((a,b) => b.n - a.n).map(i => {
      const pct = i.n / total.value * 100
      const first = start
      start += pct
      return { ...i, pct, first, last: start }
    })
})
const donut = computed(() => {
  if (!categories.value.length) return 'var(--soft)'
  const stops = categories.value.flatMap(i => i.c.color + ' ' + i.first + '% ' + i.last + '%')
  return 'conic-gradient(' + stops.join(',') + ')'
})
</script>

<template>
  <div class="stack">
    <div class="tile report">
      <div class="line wrap"><h3 class="grow">近六个月收支</h3>
        <small class="line"><i class="mini-dot income" />收入</small><small class="line"><i class="mini-dot expense" />支出</small>
      </div>
      <div class="bars">
        <button v-for="m in months" :key="m.key" :aria-current="m.key === month"
          :title="m.key + ' 收入 ' + money(m.income) + ' · 支出 ' + money(m.expense)" @click="emit('selectMonth',m.key)">
          <span class="pair">
            <i class="income" :style="{ height: Math.max(1,m.income / max * 100) + '%' }" />
            <i class="expense" :style="{ height: Math.max(1,m.expense / max * 100) + '%' }" />
          </span>
          <small>{{ Number(m.key.slice(5)) }}月</small>
        </button>
      </div>
    </div>
    <div class="tile report">
      <div class="line"><h3 class="grow">分类构成</h3>
        <GlassTrack class="toggle-set"><button :aria-pressed="kind === '支出'" @click="kind = '支出'">支出</button><button :aria-pressed="kind === '收入'" @click="kind = '收入'">收入</button></GlassTrack>
      </div>
      <div class="composition">
        <div class="donut" :style="{ background: donut }"><div><small>{{ kind }}合计</small><b>{{ money(total) }}</b></div></div>
        <div class="stack rankings">
          <button v-for="{ c, n, pct } in categories" :key="c.id" class="line" @click="emit('detail',c.id)">
            <CategoryIcon :category="c" /><b class="grow cut">{{ c.name }}</b><small class="subtle">{{ pct.toFixed(1) }}%</small><span class="cash">{{ money(n) }}</span>
          </button>
          <p v-if="!categories.length" class="subtle">当月暂无{{ kind }}记录</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.report { padding: 22px 24px }
.bars { height: 205px; display: flex; gap: 8px; padding-top: 12px; margin-top: 16px; background: repeating-linear-gradient(to top, var(--hair) 0 1px, transparent 1px 25%) }
.bars button { display: flex; flex-direction: column; align-items: stretch; gap: 10px; flex: 1; padding-bottom: 6px; text-align: center; color: var(--muted) }
.bars button[aria-current=true] { color: var(--blue); font-weight: 600 }
.pair { flex: 1; display: flex; align-items: flex-end; justify-content: center; gap: 5px }
.pair i { border-radius: 6px 6px 2px 2px; width: 21%; max-width: 31px; min-height: 2px }
.income { background: #22ad8b }
.expense { background: #f19868 }
.composition { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 22px; margin-top: 24px }
.donut { margin-inline: auto; display: grid; place-items: center; width: 186px; height: 186px; border-radius: 50% }
.donut div { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 78%; height: 78%; border-radius: 50%; background: var(--paper) }
.donut small { color: var(--muted); margin-bottom: 4px }
.donut b { max-width: 120px; text-align: center; overflow-wrap: anywhere }
.rankings { min-width: min(100%,285px); width: 56%; margin-inline: auto }
.cash { text-align: right; min-width: 26%; font-weight: 550 }
</style>
