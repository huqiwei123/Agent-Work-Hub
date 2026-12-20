<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { columns, preview, type readTables } from './csv'
import { currency, type Book, type Entry } from './book'

const { book, tables } = defineProps<{ book: Book; tables: Awaited<ReturnType<typeof readTables>> }>()
const index = ref(Math.max(0, tables.findIndex(t => t.mapping.date && t.mapping.amount)))
const input = computed(() => tables[index.value])
const emit = defineEmits<{ close: []; apply: [rows: Entry[]] }>()
const fallback = ref(book.accounts.find(a => !a.archived)!.id)
const checked = ref(false)
const page = ref(60)
const excluded = ref(new Set<number>())
const rows = computed(() => preview(book, input.value.rows, input.value.mapping, fallback.value))
watch(index, () => { page.value = 60; checked.value = false; excluded.value.clear() })
const included = computed(() => rows.value.flatMap(i => i.row && !excluded.value.has(i.index) && (!i.duplicate || checked.value) ? [i.row] : []))
const duplicated = computed(() => rows.value.filter(i => i.duplicate).length)
const errors = computed(() => rows.value.filter(i => i.error).length)
const bad = computed(() => !input.value.mapping.amount || !input.value.mapping.date || !included.value.length)
</script>

<template>
  <DeskDialog title="导入账单" :width="795" :submit="'导入 ' + included.length + ' 笔'" :disabled="bad"
    @close="emit('close')" @submit="emit('apply', included)">
    <label v-if="tables.length > 1" class="line">
      工作表<select v-model="index" class="grow" aria-label="工作表">
        <option v-for="(table, n) in tables" :key="n" :value="n">{{ table.name }}</option>
      </select>
    </label>
    <div class="map">
      <label v-for="(names, field) in columns" :key="field" class="field">
        <span>{{ names[0] }}</span>
        <select v-model="input.mapping[field]">
          <option value="">不使用</option><option v-for="name in input.headers" :key="name">{{ name }}</option>
        </select>
      </label>
      <label class="field"><span>未匹配时计入</span>
        <select v-model="fallback"><option v-for="a in book.accounts.filter(a => !a.archived)" :key="a.id" :value="a.id">{{ a.name }}</option></select>
      </label>
    </div>
    <small class="subtle">没有收支类型时，负数按支出、正数按收入处理。未匹配的分类会归入其他，原分类保留在备注。</small>
    <div class="line wrap">
      <b class="grow">共 {{ rows.length }} 笔 · {{ errors }} 笔无效 · {{ duplicated }} 笔疑似重复</b>
      <label v-if="duplicated" class="line"><input v-model="checked" type="checkbox" />包含重复账单</label>
    </div>
    <div>
      <div v-for="i in rows.slice(0,page)" :key="i.index" class="line preview" :class="{ subtle: i.duplicate }">
        <small>{{ i.index }}</small>
        <span v-if="i.error" class="warn">{{ i.error }}</span>
        <template v-if="i.row">
          <input type="checkbox" :aria-label="'导入第 ' + i.index + ' 笔'" :disabled="i.duplicate && !checked"
            :checked="!excluded.has(i.index) && (!i.duplicate || checked)"
            @change="excluded.has(i.index) ? excluded.delete(i.index) : excluded.add(i.index)" />
          <span>{{ i.row.date }}</span><span>{{ i.row.kind }}</span>
          <span>{{ book.accounts.find(a => a.id === i.row!.account)?.name }}</span>
          <span class="grow cut">{{ i.row.payee || i.row.note || book.categories.find(c => c.id === i.row!.splits[0]?.category)?.name }}</span>
          <small v-if="i.duplicate">疑似重复</small><b>{{ currency(i.row.cents,book.mask) }}</b>
        </template>
      </div>
    </div>
    <button v-if="page < rows.length" type="button" class="action" @click="page += 60">查看更多</button>
  </DeskDialog>
</template>

<style scoped>
.map { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 10px }
.map select { overflow: hidden }
.preview { border-bottom: 1px solid var(--hair); padding: 8px 0; font-size: 13px }
</style>
