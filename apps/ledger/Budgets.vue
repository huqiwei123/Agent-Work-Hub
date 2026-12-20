<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Pencil, Plus } from 'lucide-vue-next'
import { confirmAction, messageOf, notify } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { categorySum, cents, currency, decimal, shiftMonth, type Book, type Budget, type Category, type Entry } from './book'
import CategoryIcon from './CategoryIcon.vue'

const { book, month, entries } = defineProps<{ book: Book; month: string; entries: Entry[] }>()
const emit = defineEmits<{ detail: [category: string] }>()
const value = ref('')
const editing = ref<Category>()
const error = ref('')
const rows = computed(() => book.categories.filter(c => c.type === '支出').map(c => {
  const budget = book.budgets.find(b => b.month === month && b.category === c.id)?.cents || 0
  const spent = categorySum(entries, c.id)
  return { c, budget, spent, ratio: budget ? spent / budget : 0 }
}).sort((a,b) => Number(!!b.budget) - Number(!!a.budget) || b.ratio - a.ratio))
const total = computed(() => rows.value.reduce((n, r) => n + r.budget,0))
const used = computed(() => rows.value.reduce((n, r) => n + r.spent,0))
const money = (n: number) => currency(n, book.mask)
function edit(c: Category, n: number) {
  editing.value = c
  value.value = n ? decimal(n) : ''
  error.value = ''
}
function save() {
  try {
    const category = editing.value!.id
    const n = cents(value.value || '0')
    const items: Budget[] = book.budgets.filter(b => b.month !== month || b.category !== category)
    if (n) items.push({ month, category, cents: n })
    book.budgets = items
    editing.value = undefined
  } catch (e) { error.value = messageOf(e) }
}
async function reuse() {
  const items = book.budgets.filter(b => b.month === shiftMonth(month,-1)).map(b => ({ ...b, month }))
  if (!items.length) return notify('上个月没有设置预算')
  if (total.value && !await confirmAction('用上月预算覆盖当前月份？', '', '覆盖')) return
  book.budgets = [...book.budgets.filter(b => b.month !== month), ...items]
}
</script>

<template>
  <div class="stack">
    <section class="tile box">
      <div class="line"><h3 class="grow">月度预算</h3><button class="action" @click="reuse"><Copy />沿用上月</button></div>
      <div class="budget-stats">
        <div><small>计划总额</small><b>{{ money(total) }}</b></div>
        <div><small>本月支出</small><b>{{ money(used) }}</b></div>
        <div><small>{{ total && total < used ? '超出预算' : '预算剩余' }}</small><b :class="{ warn: total && total < used }">{{ total ? money(Math.abs(total - used)) : '—' }}</b></div>
      </div>
      <small class="subtle">预算剩余按所有分类的实际支出计算。</small>
    </section>
    <section class="tile box stack">
      <div v-for="{ c,budget,spent,ratio } in rows" :key="c.id" class="line budget-line">
        <CategoryIcon :category="c" />
        <button class="grow" @click="emit('detail',c.id)">
          <div class="line wrap"><b class="grow cut">{{ c.name }}</b><small class="subtle">{{ money(spent) }} / {{ budget ? money(budget) : '未设置' }}</small></div>
          <div class="budget-meter"><i :style="{ width: Math.min(100,ratio * 100) + '%', background: ratio > 1 ? 'var(--danger)' : c.color }" /></div>
        </button>
        <span class="num level" :class="{ warn: ratio > 1 }">{{ budget ? Math.round(ratio * 100) + '%' : '—' }}</span>
        <button class="icon-btn" :title="'设置' + c.name + '预算'" @click="edit(c,budget)"><Pencil v-if="budget" /><Plus v-else /></button>
      </div>
    </section>
  </div>
  <DeskDialog v-if="editing" :title="editing.name + '预算 · ' + month" submit="保存" @close="editing = undefined" @submit="save">
    <input v-model="value" inputmode="decimal" placeholder="每月金额" aria-label="预算金额" autofocus />
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
    <template #footer><button v-if="value" type="button" class="warn" @click="value = ''; save()">移除预算</button></template>
  </DeskDialog>
</template>

<style scoped>
.box { padding: 22px 24px }
.budget-stats { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 14px; margin: 20px 0 }
.budget-stats b { display: block; margin-top: 4px; font-size: 23px }
.budget-stats small { color: var(--muted) }
.budget-meter { height: 6px; border-radius: 8px; margin-top: 7px; overflow: hidden; background: var(--soft) }
.budget-meter i { display: block; height: 100%; border-radius: inherit }
.budget-line { gap: 15px }
.level { min-width: 52px; text-align: right; font-size: 12px }
</style>
