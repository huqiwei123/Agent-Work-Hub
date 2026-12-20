<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Plus, Split, Trash2, X } from 'lucide-vue-next'
import { confirmAction, copyOf, messageOf } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { cents, currency, decimal, isChecked, setChecked, kinds, saveEntry, type Book, type Entry, type Kind, type Repeat } from './book'
import CategoryIcon from './CategoryIcon.vue'

const { book, row } = defineProps<{ book: Book; row: Entry }>()
const emit = defineEmits<{ close: []; saved: [row: Entry]; duplicate: [row: Entry] }>()
const existing = book.entries.some(t => t.id === row.id)
const amount = ref(row.cents ? decimal(row.cents) : '')
const repeat = ref<Repeat>()
const parts = ref(row.splits.map(s => ({ category: s.category, value: s.cents ? decimal(s.cents) : '' })))
const split = ref(parts.value.length > 1)
const error = ref('')
const choices = computed(() => book.categories.filter(c => c.type === row.kind))
const payees = computed(() => [...new Set(book.entries.filter(t => t.kind === row.kind).map(t => t.payee).filter(Boolean))].slice(0,200))
const wallets = computed(() => book.accounts.filter(a => !a.archived || a.id === row.account || a.id === row.to))
function amountOf(value: string) {
  try { return cents(value) } catch { return 0 }
}
const left = computed(() => amountOf(amount.value) - parts.value.reduce((s,p) => s + amountOf(p.value),0))
function change(k: Kind) {
  if (row.kind === k) return
  row.kind = k
  split.value = false
  parts.value = k === '转账' ? [] : [{ category: choices.value[0].id, value: '' }]
  row.to = k === '转账' ? wallets.value.find(w => w.id !== row.account)?.id || '' : ''
  error.value = ''
}
function addPart() {
  const c = choices.value.find(c => !parts.value.some(p => p.category === c.id))
  parts.value.push({ category: (c || choices.value[0]).id, value: left.value > 0 ? decimal(left.value) : '' })
}
function toggleSplit() {
  split.value = !split.value
  if (split.value && parts.value.length === 1) {
    parts.value[0].value = ''
    addPart()
    parts.value[1].value = ''
  }
}
function save() {
  try {
    const n = cents(amount.value)
    const item = {
      ...row, cents: n, note: row.note.trim(), payee: row.kind === '转账' ? '' : row.payee.trim(),
      splits: row.kind === '转账' ? [] : split.value
        ? parts.value.map(p => ({ category: p.category, cents: cents(p.value) }))
        : [{ category: parts.value[0].category, cents: n }],
    }
    saveEntry(book, item, repeat.value)
    emit('saved', item)
  } catch (e) { error.value = messageOf(e) }
}
async function remove() {
  if (!await confirmAction('删除这笔' + row.kind + '？', '账户余额与本月统计会随之更新。')) return
  book.entries = book.entries.filter(i => i.id !== row.id)
  emit('close')
}
</script>

<template>
  <DeskDialog :title="existing ? '编辑账单' : '记一笔'" :width="570" submit="保存" :disabled="!amount.trim() || !row.date"
    @submit="save" @close="emit('close')">
    <template #head>
      <button v-if="existing" type="button" class="icon-btn" title="再记一笔" @click="emit('duplicate', copyOf(row))"><Copy /></button>
    </template>
    <GlassTrack class="toggle-set entry-types">
      <button v-for="k in kinds" :key="k" type="button" :aria-pressed="row.kind === k" @click="change(k)">{{ k }}</button>
    </GlassTrack>
    <label class="entry-amount line">
      <b>¥</b><input v-model="amount" class="grow num" aria-label="金额" inputmode="decimal" placeholder="0.00" required autofocus />
    </label>
    <template v-if="row.kind !== '转账'">
      <div class="line">
        <b class="grow">分类</b>
        <button type="button" class="line accent" @click="toggleSplit"><Split />{{ split ? '单一分类' : '分摊到多个分类' }}</button>
      </div>
      <template v-if="split">
        <div v-for="(part,index) in parts" :key="index" class="line">
          <select v-model="part.category" aria-label="分摊分类" class="grow"><option v-for="c in choices" :key="c.id" :value="c.id">{{ c.name }}</option></select>
          <input v-model="part.value" class="grow" required inputmode="decimal" placeholder="分摊金额" aria-label="分摊金额" />
          <button type="button" class="icon-btn" title="移除分摊" :disabled="parts.length <= 2" @click="parts.splice(index,1)"><X /></button>
        </div>
        <div class="line"><button type="button" class="action" @click="addPart"><Plus />添加分类</button><span class="grow" />
          <small :class="left ? 'warn' : 'accent'">{{ left ? '未分摊 ' + currency(left) : '金额已分摊' }}</small>
        </div>
      </template>
      <div v-else class="categories">
        <button v-for="c in choices" :key="c.id" type="button" :aria-pressed="parts[0].category === c.id" @click="parts[0].category = c.id">
          <CategoryIcon :category="c" /><span class="cut">{{ c.name }}</span>
        </button>
      </div>
    </template>
    <div class="form-grid">
      <label class="field"><span>{{ row.kind === '转账' ? '转出账户' : '账户' }}</span>
        <select v-model="row.account" @change="row.to === row.account && (row.to = '')">
          <option v-for="a in wallets" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
      </label>
      <label v-if="row.kind === '转账'" class="field"><span>转入账户</span>
        <select v-model="row.to" required><option value="" disabled>{{ wallets.length < 2 ? '请先添加第二个账户' : '选择账户' }}</option>
          <option v-for="a in wallets.filter(a => a.id !== row.account)" :key="a.id" :value="a.id">{{ a.name }}</option>
        </select>
      </label>
      <label v-else class="field"><span>{{ row.kind === '支出' ? '商家' : '付款方' }}</span><input v-model="row.payee" list="payees" maxlength="100" placeholder="名称" /></label>
      <datalist id="payees"><option v-for="s in payees" :key="s" :value="s" /></datalist>
      <DateTimeField v-model="row.date" type="date" label="日期" required />
      <label v-if="!existing" class="field"><span>重复</span><select v-model="repeat"><option :value="undefined">不重复</option>
        <option v-for="s in ['每周','每月','每年']" :key="s">{{ s }}</option>
      </select></label>
    </div>
    <input v-model="row.note" maxlength="1000" placeholder="备注" />
    <small v-if="repeat" class="subtle">下一期会出现在「周期账单」，确认后再入账。</small>
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
    <template #footer>
      <button v-if="existing" type="button" class="icon-btn warn" title="删除账单" @click="remove"><Trash2 /></button>
      <label class="line"><input type="checkbox" :checked="isChecked(row)" @change="setChecked(row, !isChecked(row))" />{{ row.kind === '转账' ? '两端已核对' : '已核对' }}</label>
    </template>
  </DeskDialog>
</template>

<style scoped>
.entry-types button { flex: 1 }
.entry-amount { font-size: 26px; background: var(--paper); padding: 2px 16px; border-radius: 13px; color: var(--blue) }
.entry-amount input:not([type=checkbox]) { background: transparent; font-size: 30px; font-weight: 650; border: none; padding: 8px 0; box-shadow: none }
.entry-amount:focus-within { box-shadow: 0 0 0 2px var(--blue) }
.categories { display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(76px, 1fr)) }
.categories button { display: grid; gap: 4px; justify-items: center; padding: 8px 2px; font-size: 12px; border-radius: 11px; min-width: 0 }
.categories .cut { max-width: 100% }
.categories button[aria-pressed=true] { color: var(--blue); background: var(--tint); box-shadow: inset 0 0 0 1px var(--blue) }
.categories button:hover { background: var(--hair) }
</style>
