<script setup lang="ts">
import { computed, ref } from 'vue'
import { dayKey } from '../../packages/shared/model'
import { fail, notify } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { cents, changeIn, currency, isChecked, lastDay, monthOf, reconcile, validDate, type Book, type Wallet } from './book'

const { book, account, month } = defineProps<{ book: Book; account: Wallet; month: string }>()
const emit = defineEmits<{ close: [] }>()
const through = ref(month === monthOf() ? dayKey() : lastDay(month))
const statement = ref('')
const selected = ref(new Set<string>())
const rows = computed(() => book.entries.filter(t => t.date <= through.value && changeIn(t, account.id)))
const previous = computed(() => rows.value.reduce((sum, t) => sum + (isChecked(t, account.id) ? changeIn(t, account.id) : 0), account.initial))
const pending = computed(() => rows.value.filter(t => !isChecked(t, account.id)).sort((a,b) => b.date.localeCompare(a.date)))
const marked = computed(() => pending.value.filter(t => selected.value.has(t.id)))
const cleared = computed(() => marked.value.reduce((sum, t) => sum + changeIn(t, account.id), previous.value))
const expected = computed(() => {
  try { return cents(statement.value, true) } catch { return undefined }
})
const gap = computed(() => expected.value === undefined ? undefined : expected.value - cleared.value)
const all = computed(() => !!pending.value.length && marked.value.length === pending.value.length)
function save() {
  if (expected.value === undefined) return
  try {
    const count = marked.value.length
    reconcile(book, account, through.value, expected.value, selected.value)
    notify('余额相符，已核对 ' + count + ' 笔')
    emit('close')
  } catch (e) { fail(e) }
}
</script>

<template>
  <DeskDialog :title="account.name + ' · 对账'" :width="580" submit="确认对账" :disabled="gap !== 0 || !validDate(through) || !marked.length"
    @close="emit('close')" @submit="save">
    <div class="form-grid">
      <DateTimeField v-model="through" type="date" label="账单截止日" required />
      <label class="field"><span>账单期末余额</span><input v-model="statement" inputmode="decimal" placeholder="0.00" autofocus required /></label>
    </div>
    <div class="summary">
      <span>已核对余额<b>{{ currency(previous, book.mask) }}</b></span>
      <span>勾选后余额<b>{{ currency(cleared, book.mask) }}</b></span>
      <span>差额<b :class="{ warn: gap, accent: gap === 0 }">{{ gap === undefined ? '—' : currency(gap, book.mask) }}</b></span>
    </div>
    <small v-if="statement && gap === undefined" class="warn">请输入有效余额，最多保留两位小数。</small>
    <template v-if="pending.length">
      <label class="line"><input type="checkbox" :checked="all" aria-label="全选未核对流水"
        @change="selected = all ? new Set() : new Set(pending.map(t => t.id))" />未核对流水 · {{ marked.length }} / {{ pending.length }}</label>
      <div class="scroll entries">
        <label v-for="t in pending" :key="t.id" class="line">
          <input v-model="selected" type="checkbox" :value="t.id" /><small class="subtle">{{ t.date }}</small>
          <span class="cut grow">{{ t.payee || t.note || (t.kind === '转账' ? t.to === account.id ? '转入' : '转出' : t.kind) }}</span>
          <b class="num">{{ currency(changeIn(t, account.id),book.mask) }}</b>
        </label>
      </div>
    </template>
    <p v-else>{{ gap === 0 ? '余额相符，当前流水已全部核对。' : '截止日前没有未核对流水。' }}</p>
  </DeskDialog>
</template>

<style scoped>
.summary { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; background: var(--soft); border-radius: 13px; padding: 14px }
.summary span { color: var(--muted); font-size: 12px; overflow-wrap: anywhere }
.summary b { display: block; font-size: 16px; font-variant-numeric: tabular-nums; margin-top: 4px; color: var(--ink) }
.summary .accent { color: var(--blue) }
.summary .warn { color: var(--danger, #d85652) }
.entries { max-height: 32vh }
.entries label { border-top: 1px solid var(--hair); padding: 11px 6px }
label:has(input[type=checkbox]) { cursor: pointer }
</style>
