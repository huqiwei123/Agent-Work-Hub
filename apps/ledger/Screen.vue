<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Archive, ArrowDownLeft, ArrowRightLeft, ArrowUpRight, CalendarCheck, ChartColumn, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleCheck, CircleDollarSign, CloudOff, Download, Eye, EyeOff, FileDown, FileUp,
  Landmark, ListFilter, PenLine, PiggyBank, Plus, ReceiptText, RefreshCw, Search, SkipForward, Tags,
  Trash2, Upload, WalletCards, X,
} from 'lucide-vue-next'
import { dayKey } from '../../packages/shared/model'
import { confirmAction, copyOf, editingText, exportAs, fail, notify, pickFiles, readText } from '../../packages/sdk/desk'
import Desk from '../../packages/ui/Desk.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import Reconcile from './Reconcile.vue'
import EntryEditor from './EntryEditor.vue'
import Budgets from './Budgets.vue'
import Reports from './Reports.vue'
import Manage from './Manage.vue'
import ImportSheet from './ImportSheet.vue'
import CategoryIcon from './CategoryIcon.vue'
import { balance, checkBackup, currency, isChecked, setChecked, key, kinds, monthOf, newEntry, paint, processSchedule, shiftMonth,
  type Book, type Entry, type Schedule, type Wallet } from './book'
import { readTables, sheet } from './csv'

const { data } = defineProps<{ data: Book }>()
const pages = { '收支流水': ReceiptText, '月度预算': PiggyBank, '统计报表': ChartColumn, '周期账单': RefreshCw }
const view = ref('收支流水')
const month = ref(monthOf())
const year = ref(Number(month.value.slice(0,4)))
const query = ref('')
const walletId = ref('')
const category = ref('')
const kind = ref('')
const status = ref('')
const from = ref('')
const through = ref('')
const limit = ref(100)
const filters = ref(false)
const showClosed = ref(false)
const modal = ref('')
const wallet = ref<Wallet>()
const editing = ref<Entry>()
const importing = ref<Awaited<ReturnType<typeof readTables>>>()
const active = computed(() => data.accounts.find(a => a.id === walletId.value))
const items = computed(() => data.entries.filter(t => t.date.startsWith(month.value)))
const all = computed(() => from.value || through.value ? data.entries.filter(t => (!from.value || t.date >= from.value) && (!through.value || t.date <= through.value)) : items.value)
const amounts = computed(() => new Map(data.accounts.map(a => [a.id, balance(data,a)])))
const total = computed(() => [...amounts.value.values()].reduce((a,b) => a+b,0))
const byCategory = computed(() => new Map(data.categories.map(c => [c.id, c])))
const byAccount = computed(() => new Map(data.accounts.map(a => [a.id, a.name])))
const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  return all.value.filter(t => {
    if (walletId.value && t.account !== walletId.value && t.to !== walletId.value) return false
    if (kind.value && kind.value !== t.kind) return false
    if (category.value && !t.splits.some(s => s.category === category.value)) return false
    if (status.value && isChecked(t, walletId.value) !== (status.value === '已核对')) return false
    return !q || [t.payee,t.note,t.date,describe(t),byAccount.value.get(t.account)].join(' ').toLowerCase().includes(q)
  }).sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created)
})
const sections = computed(() => {
  const grouped = new Map<string,Entry[]>()
  for (const t of rows.value.slice(0,limit.value)) {
    if (!grouped.has(t.date)) grouped.set(t.date,[])
    grouped.get(t.date)!.push(t)
  }
  return [...grouped.entries()]
})
const summary = computed(() => {
  const income = selectedVolume('收入')
  const expense = selectedVolume('支出')
  return { income, expense, net: income - expense }
})
const due = computed(() => data.schedules.filter(s => s.next <= dayKey()))
const scheduleList = computed(() => [...data.schedules].sort((a,b) => a.next.localeCompare(b.next)))
const openAccounts = computed(() => data.accounts.filter(i => !i.archived))
const money = (n: number) => currency(n,data.mask)
function value(t: Entry) {
  if (!category.value) return t.cents
  return t.splits.reduce((sum,p) => sum + (p.category === category.value ? p.cents : 0),0)
}
function selectedVolume(k: string) {
  return rows.value.reduce((n, t) => n + (t.kind === k ? value(t) : 0),0)
}
function describe(t: Entry) {
  return t.kind === '转账' ? byAccount.value.get(t.account) + ' → ' + byAccount.value.get(t.to) :
    t.splits.map(s => byCategory.value.get(s.category)?.name).join('、')
}
function reset() {
  query.value = walletId.value = category.value = kind.value = status.value = from.value = through.value = ''
  filters.value = false
  limit.value = 100
}
usePageHistory(() => [view.value, month.value, walletId.value, category.value], ([target, date, account, group]) => {
  navigate(target, account)
  month.value = date
  category.value = group
  filters.value = !!group
}, { valid: ([, , id, group]) => (!id || data.accounts.some(a => a.id === id)) && (!group || byCategory.value.has(group)) })
function navigate(target: string, account = '') {
  reset()
  view.value = target
  walletId.value = account
}
function selectMonth(target: string) {
  month.value = target
  from.value = through.value = ''
  modal.value = ''
}
function detail(id: string) {
  navigate('收支流水')
  category.value = id
  filters.value = true
}
function write() {
  const inMonth = month.value === monthOf() ? dayKey() : month.value + '-01'
  editing.value = newEntry(data, active.value?.archived ? undefined : walletId.value, view.value === '周期账单' ? dayKey() : inMonth)
}
function saved(row: Entry) {
  editing.value = undefined
  if (view.value === '收支流水' && !rows.value.some(i => i.id === row.id)) {
    reset()
    selectMonth(monthOf(row.date))
  }
  notify('账单已保存')
}
function duplicate(row: Entry) {
  editing.value = { ...row, checked: false, toChecked: false, id: key(), created: Date.now(), date: dayKey() }
}
function account(a?: Wallet) {
  wallet.value = a ? copyOf(a) : { id: key(), name: '', color: paint[data.accounts.length % paint.length], type: '银行卡', initial: 0, archived: false }
  modal.value = '管理'
}
async function schedule(rule: Schedule, skip = false) {
  if (skip && !await confirmAction('跳过本期账单？', rule.next + ' 不会入账。', '跳过')) return
  try {
    const date = rule.next
    processSchedule(data,rule,skip)
    notify(skip ? '已跳过' : date + ' 已入账')
  } catch (e) { fail(e) }
}
async function stop(rule: Schedule) {
  if (!await confirmAction('结束周期账单？', '已入账的流水会保留。', '结束')) return
  data.schedules = data.schedules.filter(s => s.id !== rule.id)
}
async function load() {
  const [file] = await pickFiles('.csv,.xlsx,.json')
  if (!file) return
  try {
    if (/\.json$/i.test(file.name)) {
      const raw = await readText(file, 96)
      if (raw.length > 32 * 1024 ** 2) throw Error('账本备份超出容量限制')
      const book = checkBackup(JSON.parse(raw))
      if (!await confirmAction('用备份替换当前账本？',
        '备份内含 ' + book.accounts.length + ' 个账户和 ' + book.entries.length + ' 笔账单。当前账户、流水、预算及周期账单将被覆盖。', '恢复备份')) return
      Object.assign(data,book)
      navigate('收支流水')
      selectMonth(monthOf(book.entries.map(t => t.date).sort().at(-1)))
      notify('已恢复账本')
    } else {
      importing.value = await readTables(file)
      modal.value = ''
    }
  } catch (e) { fail(e) }
}
function imported(entries: Entry[]) {
  if (JSON.stringify(data).length + JSON.stringify(entries).length > 32 * 1024 ** 2)
    return notify('导入后将超出账本容量，未写入数据', true)
  data.entries = [...entries, ...data.entries]
  importing.value = undefined
  navigate('收支流水')
  selectMonth(monthOf(entries.map(t => t.date).sort().at(-1)))
  notify('已导入 ' + entries.length + ' 笔账单')
}
function shortcuts(e: KeyboardEvent) {
  if (editingText(e.target) || e.ctrlKey || e.metaKey || e.isComposing || document.querySelector('dialog:modal')) return
  if (e.key === 'n') write()
}
watch([rows,month], () => limit.value = 100)
onMounted(() => window.addEventListener('keydown', shortcuts))
onUnmounted(() => window.removeEventListener('keydown', shortcuts))
onWidget(({ action }) => {
  navigate(action === 'budget' ? '月度预算' : '收支流水')
  selectMonth(monthOf())
  if (action === '支出' || action === '收入') editing.value = newEntry(data, undefined, dayKey(), action)
})
</script>

<template>
  <Desk name="个人记账" :icon="WalletCards" class="ledger">
    <template #nav="{ collapse }">
      <button v-for="(icon,title) in pages" :key="title" class="rail-link" :aria-current="view === title && !walletId" @click="navigate(title); collapse()">
        <component :is="icon" />{{ title }}<small v-if="title === '周期账单' && due.length">{{ due.length }}</small>
      </button>
      <div class="rail-label"><span class="grow">账户</span><button class="icon-btn small" title="新建账户" @click="account()"><Plus /></button></div>
      <div class="net">
        <small class="subtle">当前总余额</small><b class="num">{{ money(total) }}</b>
      </div>
      <div v-for="a in openAccounts" :key="a.id" class="line tight account-row">
        <button class="rail-link grow" :aria-current="walletId === a.id" @click="navigate('收支流水', a.id); collapse()">
          <i class="mini-dot" :style="{ background: a.color }" />
          <div class="grow"><div class="cut">{{ a.name }}</div><small class="num">{{ money(amounts.get(a.id)!) }}</small></div>
        </button>
        <button class="icon-btn small" :title="'编辑账户 ' + a.name" @click="account(a)"><PenLine /></button>
      </div>
      <button v-if="data.accounts.some(a => a.archived)" class="rail-link subtle" @click="showClosed = !showClosed"><Archive />归档账户<ChevronDown /></button>
      <template v-if="showClosed">
        <button v-for="a in data.accounts.filter(a => a.archived)" :key="a.id" class="rail-link" @click="account(a)">{{ a.name }}<small>{{ money(amounts.get(a.id)!) }}</small></button>
      </template>
    </template>
    <template #bottom>
      <button class="rail-link" @click="wallet = undefined; modal = '管理'"><Tags />管理分类</button>
      <button class="rail-link" @click="modal = '数据管理'"><FileDown />导入与导出</button>
    </template>
    <template #header>
      <h1 class="cut">{{ active?.name || view }}</h1>
      <button v-if="active" class="icon-btn" title="编辑账户" @click="account(active)"><PenLine /></button>
      <button v-if="active" class="action" title="账户对账" @click="modal = '对账'"><CircleCheck />对账</button>
      <button class="icon-btn quiet" :title="data.mask ? '显示金额' : '隐藏金额'" @click="data.mask = !data.mask"><EyeOff v-if="data.mask" /><Eye v-else /></button>
      <span class="grow" />
      <GlassTrack v-if="view !== '周期账单'" class="toggle-set months" actions>
        <button class="icon-btn" title="上个月" @click="selectMonth(shiftMonth(month,-1))"><ChevronLeft /></button>
        <button @click="year = Number(month.slice(0,4)); modal = '选择月份'">{{ from || through ? '自定日期' : month.slice(0,4) + '年' + Number(month.slice(5)) + '月' }}</button>
        <button class="icon-btn" title="下个月" @click="selectMonth(shiftMonth(month,1))"><ChevronRight /></button>
      </GlassTrack>
      <button class="action solid" @click="write"><Plus />记一笔</button>
    </template>
    <div class="book-scroll scroll grow num">
      <template v-if="view === '收支流水'">
        <div class="totals">
          <div class="net-card">
            <div class="line"><CircleDollarSign />{{ (filters || query || active || from || through) ? '收支结余' : '本月结余' }}</div>
            <strong>{{ money(summary.net) }}</strong>
          </div>
          <div class="tile income-tile"><div class="line"><ArrowDownLeft />收入</div><strong>{{ money(summary.income) }}</strong></div>
          <div class="tile expense-tile"><div class="line"><ArrowUpRight />支出</div><strong>{{ money(summary.expense) }}</strong></div>
        </div>
        <button v-if="due.length" class="line due-banner" @click="navigate('周期账单')">
          <CalendarCheck /><b class="grow">有 {{ due.length }} 笔周期账单待确认</b><ChevronRight />
        </button>
        <div class="line wrap entry-filters">
          <GlassTrack class="toggle-set">
            <button v-for="k in ['', ...kinds]" :key="k" :aria-pressed="kind === k" @click="kind = k; category = ''">{{ k || '全部' }}</button>
          </GlassTrack>
          <span class="grow" />
          <label class="find-box"><Search /><input v-model="query" type="search" placeholder="商家、分类或备注" /></label>
          <button class="icon-btn" title="筛选" :aria-pressed="filters" @click="filters = !filters"><ListFilter /></button>
          <button class="icon-btn" title="导出当前流水 CSV" :disabled="!rows.length" @click="exportAs('收支流水-' + month + '.csv', sheet(data, rows))"><Download /></button>
        </div>
        <div v-if="filters" class="line wrap detail-filter">
          <select v-model="category" aria-label="分类筛选">
            <option value="">全部分类</option><option v-for="c in data.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
          <select v-model="status" aria-label="核对状态"><option value="">全部状态</option><option>已核对</option><option>未核对</option></select>
          <DateTimeField v-model="from" type="date" label="从" /><DateTimeField v-model="through" type="date" label="至" />
          <button class="icon-btn" title="清空筛选" @click="reset"><X /></button>
        </div>
        <div v-if="sections.length" class="tile entry-table">
          <section v-for="[date,group] in sections" :key="date">
            <div class="line day-label"><b class="grow">{{ date === dayKey() ? '今天' : date }}</b>
              <small>{{ group.length }} 笔</small>
            </div>
            <div v-for="t in group" :key="t.id" class="entry-row line">
              <button class="grow line" @click="editing = copyOf(t)">
                <span v-if="t.kind === '转账'" class="transfer-icon"><ArrowRightLeft /></span>
                <CategoryIcon v-else :category="byCategory.get(t.splits[0].category)" />
                <div class="grow"><b class="cut">{{ t.payee || describe(t) }}</b>
                  <small class="subtle cut">{{ [t.payee ? describe(t) : '', t.kind !== '转账' ? byAccount.get(t.account) : '', t.note].filter(Boolean).join(' · ') }}</small>
                </div>
                <span v-if="t.splits.length > 1" class="lozenge optional-text">分摊</span>
                <b class="row-cash" :class="{ income: t.kind === '收入', accent: t.kind === '转账' }">
                  {{ t.kind === '转账' ? '' : t.kind === '收入' ? '+' : '−' }}{{ money(value(t)) }}
                </b>
              </button>
              <button class="icon-btn small reconcile" :aria-pressed="isChecked(t, walletId)" :title="isChecked(t, walletId) ? '取消核对' : '标记已核对'"
                @click="setChecked(t, !isChecked(t, walletId), walletId)"><CircleCheck /></button>
            </div>
          </section>
          <button v-if="rows.length > limit" class="rail-link" @click="limit += 100">加载更多</button>
        </div>
        <div v-else class="tile blank-slate no-money">
          <div class="wallet-art"><Landmark /></div>
          <h3>{{ data.entries.length ? '没有匹配的账单' : '记下第一笔收支' }}</h3>
          <p v-if="!data.entries.length">从一笔日常开销开始，或导入 CSV、XLSX 账单。</p>
          <div class="line wrap"><button class="action" @click="load"><Upload />导入账单</button><button class="action solid" @click="write"><Plus />记一笔</button></div>
        </div>
      </template>
      <Budgets v-else-if="view === '月度预算'" :book="data" :month="month" :entries="items" @detail="detail" />
      <Reports v-else-if="view === '统计报表'" :book="data" :month="month" :entries="items" @detail="detail" @select-month="selectMonth" />
      <div v-else class="stack">
        <div v-if="!scheduleList.length" class="blank-slate tile no-money">
          <RefreshCw /><h3>管理周期账单</h3><p>记账时选择每周、每月或每年重复，到期后在这里确认入账。</p>
          <button class="action solid" @click="write">记一笔</button>
        </div>
        <div v-for="s in scheduleList" :key="s.id" class="line wrap tile scheduled">
          <CalendarCheck /><div class="grow"><b>{{ s.origin.payee || describe(s.origin) }}</b>
            <p class="subtle">{{ s.period }} · {{ s.next }} · {{ s.origin.kind }} {{ money(s.origin.cents) }}</p>
          </div>
          <button class="action" @click="schedule(s,true)"><SkipForward />跳过本期</button>
          <button :disabled="s.next > dayKey()" class="action solid" @click="schedule(s)"><Check />确认入账</button>
          <button class="icon-btn warn" title="结束周期账单" @click="stop(s)"><Trash2 /></button>
        </div>
      </div>
    </div>
  </Desk>
  <DeskDialog v-if="modal === '选择月份'" :title="modal" :width="355" @close="modal = ''">
    <div class="line">
      <button type="button" class="icon-btn" title="上一年" @click="year--"><ChevronLeft /></button>
      <span class="grow" /><b>{{ year }} 年</b><span class="grow" />
      <button type="button" class="icon-btn" title="下一年" @click="year++"><ChevronRight /></button>
    </div>
    <GlassTrack class="toggle-set month-picker">
      <button v-for="n in 12" :key="n" type="button" :aria-pressed="year + '-' + String(n).padStart(2,'0') === month"
        @click="selectMonth(year + '-' + String(n).padStart(2,'0'))">{{ n }}月</button>
    </GlassTrack>
    <button type="button" class="action" @click="selectMonth(monthOf())">回到本月</button>
  </DeskDialog>
  <DeskDialog v-if="modal === '数据管理'" :title="modal" @close="modal = ''">
    <button type="button" class="rail-link" @click="load"><FileUp />导入 CSV、XLSX 或恢复 JSON 备份</button>
    <button type="button" class="rail-link" :disabled="!data.entries.length" @click="exportAs('全部流水.csv',sheet(data,data.entries))"><Download />导出全部流水 CSV</button>
    <button type="button" class="rail-link" @click="exportAs('个人账本-' + dayKey() + '.json',JSON.stringify({ format:'awh-ledger-1', book:data }))"><FileDown />备份整个账本 JSON</button>
    <small class="subtle line"><CloudOff />导出文件含完整金额和备注，请妥善保管。</small>
  </DeskDialog>
  <Reconcile v-if="modal === '对账' && active" :book="data" :account="active" :month="month" @close="modal = ''" />
  <Manage v-if="modal === '管理'" :book="data" :wallet="wallet" @close="modal = ''" @saved="modal = ''; reset()" />
  <ImportSheet v-if="importing" :tables="importing" :book="data" @close="importing = undefined" @apply="imported" />
  <EntryEditor v-if="editing" :key="editing.id" :book="data" :row="editing" @saved="saved" @close="editing = undefined" @duplicate="duplicate" />
</template>
<style scoped src="./ledger.css"></style>
