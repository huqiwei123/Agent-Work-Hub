<script setup lang="ts">
import { computed, ref } from 'vue'
import I from './Icon.vue'
import { dayKey, type Item } from '../shared/model'
const p = defineProps<{
  name: string
  kind: string
  items: Item[]
  save: (items: Item[]) => Promise<boolean>
}>()
const query = ref(''),
  date = ref(dayKey()),
  draft = ref<Item>(),
  deleting = ref(false)
const numeric = ['wallet', 'chart'].includes(p.kind)
const rows = computed(() =>
  p.items
    .filter(
      (t) =>
        (t.title + ' ' + (t.body || '')).toLowerCase().includes(query.value.toLowerCase()) &&
        (p.kind !== 'day' || t.date === date.value)
    )
    .sort((a, b) =>
      p.kind === 'day'
        ? String(a.time).localeCompare(String(b.time))
        : (b.changed || 0) - (a.changed || 0)
    )
)
const total = computed(() => rows.value.reduce((n, t) => n + (t.amount || 0), 0))
function edit(item?: Item) {
  deleting.value = false
  draft.value = item
    ? { ...item }
    : { title: '', date: date.value, id: crypto.randomUUID(), time: '09:00', end: '10:00' }
}
async function submit(del = false) {
  const t = draft.value!
  if (!del && !t.title.trim()) return
  const other = p.items.filter((i) => i.id !== t.id)
  if (await p.save(del ? other : [{ ...t, changed: Date.now() }, ...other])) {
    if (p.kind === 'day') date.value = t.date
    draft.value = undefined
  }
}
function toggle(item: Item) {
  const log = item.body?.split(',').filter(Boolean) || []
  const today = dayKey()
  const body = (log.includes(today) ? log.filter((x) => x !== today) : [...log, today]).join(',')
  p.save(p.items.map((t) => (t === item ? { ...item, body } : t)))
}
window.awh.listen(({ type, payload }) => {
  if (type === 'open') {
    const t = p.items.find((i) => i.id === payload)
    if (t) edit(t)
  }
  if (type === 'date') date.value = payload
})
</script>
<template>
  <div class="standalone">
    <div class="r titlebar">
      <h1 class="cut">{{ name }}</h1>
      <div class="sp"></div>
      <button v-if="!draft" class="btn primary" @click="edit()"><I name="plus" />新建</button>
    </div>
    <template v-if="!draft">
      <div class="r tools">
        <input v-if="kind === 'day'" v-model="date" type="date" aria-label="日程日期" /><input
          v-model="query"
          placeholder="搜索内容"
        /><span class="sp"></span><span class="muted">{{ rows.length }} 项</span>
      </div>
      <h2 v-if="kind === 'wallet'">收支结余　¥ {{ total.toFixed(2) }}</h2>
      <div v-for="t in rows" :key="t.id" class="record r">
        <button v-if="kind === 'habit'" class="box" :aria-label="'打卡 ' + t.title" @click="toggle(t)">
          <I v-if="t.body?.includes(dayKey())" name="check" />
        </button>
        <button class="sp cut" @click="edit(t)">
          <h3 class="cut">{{ t.title }}</h3>
          <div class="muted cut">
            {{
              kind === 'day'
                ? t.time + ' – ' + t.end
                : kind === 'habit'
                  ? '累计 ' + (t.body?.split(',').filter(Boolean).length || 0) + ' 天'
                  : t.date + '　' + (t.body || '')
            }}
          </div>
          <div
            v-if="kind === 'chart'"
            class="bar"
            :style="{
              width:
                (100 * Math.abs(t.amount || 0)) /
                  Math.max(...rows.map((x) => Math.abs(x.amount || 0)), 1) +
                '%',
            }"
          ></div>
        </button>
        <strong v-if="numeric">{{ kind === 'wallet' ? '¥ ' : '' }}{{ t.amount }}</strong>
        <button @click="edit(t)" aria-label="编辑"><I name="edit" /></button>
      </div>
      <p v-if="!rows.length" class="muted empty">
        {{ query ? '没有匹配内容' : '还没有记录，点击右上角新建。' }}
      </p>
    </template>
    <form v-else class="editor" @submit.prevent="submit()">
      <input v-model="draft.title" placeholder="标题" maxlength="120" required />
      <div class="r tools">
        <input v-model="draft.date" type="date" required />
        <template v-if="kind === 'day'"
          ><input v-model="draft.time" type="time" required />至<input
            v-model="draft.end"
            type="time"
            required
        /></template>
        <input
          v-if="numeric"
          v-model.number="draft.amount"
          type="number"
          step="any"
          :placeholder="kind === 'wallet' ? '收入为正，支出为负' : '数值'"
          required
        />
      </div>
      <textarea
        v-if="kind !== 'habit'"
        v-model="draft.body"
        placeholder="输入内容…"
        maxlength="50000"
      ></textarea>
      <p v-if="kind === 'day' && String(draft.time) >= String(draft.end)" class="danger">
        结束时间需晚于开始时间
      </p>
      <div class="r tools">
        <button
          v-if="items.some((i) => i.id === draft?.id)"
          type="button"
          class="danger"
          @click="deleting ? submit(true) : (deleting = true)"
        >
          {{ deleting ? '确认删除' : '删除' }}</button
        ><span class="sp"></span>
        <button type="button" class="btn" @click="draft = undefined">取消</button
        ><button
          class="btn primary"
          :disabled="!draft.title.trim() || (kind === 'day' && String(draft.time) >= String(draft.end))"
        >
          保存
        </button>
      </div>
    </form>
  </div>
</template>
