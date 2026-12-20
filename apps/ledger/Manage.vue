<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { confirmAction, copyOf, messageOf } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { accountTypes, cents, decimal, key, paint, type Book, type Category, type Wallet } from './book'
import CategoryIcon from './CategoryIcon.vue'

const { book, wallet } = defineProps<{ book: Book; wallet?: Wallet }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const account = ref(wallet && copyOf(wallet))
const amount = ref(wallet ? decimal(wallet.initial) : '')
const type = ref<'收入' | '支出'>('支出')
const category = ref<Category>()
const error = ref('')
const existing = computed(() => account.value && book.accounts.some(i => i.id === account.value?.id))
const rows = computed(() => [...book.entries, ...book.schedules.map(r => r.origin)])
const names = ['餐饮','交通','购物','住房','娱乐','医疗','学习','旅行','人情','工资','奖金','兼职','理财','其他支出']
function pick(c?: Category) {
  category.value = c ? copyOf(c) : { id: key(), type: type.value, name: '', icon: '其他支出', color: paint[book.categories.length % paint.length] }
  error.value = ''
}
function save() {
  try {
    const a = account.value
    if (a) {
      a.name = a.name.trim()
      if (!a.name || book.accounts.some(i => i.name === a.name && i.id !== a.id)) throw Error('请填写不重复的账户名称')
      if (a.archived && !book.accounts.some(i => i.id !== a.id && !i.archived)) throw Error('请至少保留一个可用账户')
      a.initial = cents(amount.value || '0', true)
      const index = book.accounts.findIndex(w => w.id === a.id)
      if (index < 0) book.accounts.push(a)
      else book.accounts[index] = a
      emit('saved')
    } else if (category.value) {
      const c = category.value
      c.name = c.name.trim()
      if (!c.name || book.categories.some(i => i.id !== c.id && i.type === c.type && i.name === c.name)) throw Error('请填写不重复的分类名称')
      const index = book.categories.findIndex(i => i.id === c.id)
      if (index >= 0) book.categories[index] = c
      else book.categories.push(c)
      category.value = undefined
      error.value = ''
    }
  } catch (e) { error.value = messageOf(e) }
}
async function remove() {
  const a = account.value
  const c = category.value
  error.value = ''
  if (a) {
    if (rows.value.some(row => row.account === a.id || row.to === a.id)) {
      error.value = '账户仍有关联账单，请使用归档。'
      return
    }
    if (!book.accounts.some(i => i.id !== a.id && !i.archived)) { error.value = '请至少保留一个可用账户'; return }
    if (!await confirmAction('删除账户「' + a.name + '」？', '该账户的初始余额也会移除。')) return
    book.accounts = book.accounts.filter(w => w.id !== a.id)
    emit('saved')
  } else if (c) {
    if (rows.value.some(t => t.splits.some(s => s.category === c.id)) || book.budgets.some(b => b.category === c.id)) {
      error.value = '分类仍有账单或预算，无法删除。'
      return
    }
    if (!book.categories.some(i => i.id !== c.id && i.type === c.type)) { error.value = '请至少保留一个同类型分类'; return }
    if (!await confirmAction('删除分类「' + c.name + '」？')) return
    book.categories = book.categories.filter(i => i.id !== c.id)
    category.value = undefined
  }
}
</script>

<template>
  <DeskDialog :title="account ? existing ? '编辑账户' : '新建账户' : '管理分类'" :submit="account || category ? '保存' : ''"
    @close="category ? category = undefined : emit('close')" @submit="save">
    <template v-if="account">
      <label class="field"><span>账户名称</span><input v-model="account.name" required maxlength="48" autofocus /></label>
      <div class="form-grid">
        <label class="field"><span>类型</span><select v-model="account.type"><option v-for="i in accountTypes" :key="i">{{ i }}</option></select></label>
        <label class="field"><span>初始余额</span><input v-model="amount" inputmode="decimal" placeholder="0.00" /></label>
      </div>
      <label v-if="existing" class="line"><input v-model="account.archived" type="checkbox" />归档账户</label>
    </template>
    <template v-else-if="!category">
      <GlassTrack class="toggle-set">
        <button type="button" class="grow" :aria-pressed="type === '支出'" @click="type = '支出'">支出</button>
        <button type="button" class="grow" :aria-pressed="type === '收入'" @click="type = '收入'">收入</button>
      </GlassTrack>
      <div class="form-grid">
        <button v-for="c in book.categories.filter(i => i.type === type)" :key="c.id" type="button" class="line" @click="pick(c)">
          <CategoryIcon :category="c" /><span class="grow cut">{{ c.name }}</span><Pencil />
        </button>
      </div>
      <button type="button" class="action" @click="pick()"><Plus />新增{{ type }}分类</button>
    </template>
    <template v-else>
      <label class="field"><span>{{ category.type }}分类</span><input v-model="category.name" required autofocus maxlength="24" placeholder="分类名称" /></label>
      <div class="line wrap">
        <button v-for="icon in names" :key="icon" class="icon-btn" type="button" :aria-pressed="category.icon === icon" :title="icon" @click="category.icon = icon">
          <CategoryIcon :category="{ ...category, icon }" />
        </button>
      </div>
    </template>
    <div v-if="account || category" class="line wrap">
      <button v-for="(c, i) in paint" :key="c" type="button" class="icon-btn" :aria-label="'颜色 ' + (i+1)" :style="{ background: c, color: 'white' }"
        @click="(account || category)!.color = c"><Check v-if="(account || category)?.color === c" /></button>
    </div>
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
    <template #footer>
      <button v-if="existing || book.categories.some(c => c.id === category?.id)" type="button" class="icon-btn warn" title="删除" @click="remove"><Trash2 /></button>
    </template>
  </DeskDialog>
</template>
