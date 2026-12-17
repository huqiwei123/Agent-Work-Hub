<script setup lang="ts">
import { computed, ref } from 'vue'
import I from '../ui/Icon.vue'
import DateTimeField from '../ui/DateTimeField.vue'
import { dayKey, type Item } from '../shared/model'
const p = defineProps<{
  name: string
  items: Item[]
  save: (items: Item[]) => Promise<boolean>
}>()
const query = ref(''),
  draft = ref<Item>(),
  deleting = ref(false)
const rows = computed(() =>
  p.items
    .filter((t) => t.title.toLowerCase().includes(query.value.toLowerCase()))
    .sort((a, b) => (b.changed || 0) - (a.changed || 0))
)
function edit(item?: Item) {
  deleting.value = false
  draft.value = item ? { ...item } : { title: '', date: dayKey(), id: crypto.randomUUID() }
}
async function submit(del = false) {
  const t = draft.value!
  if (!del && !t.title.trim()) return
  const other = p.items.filter((i) => i.id !== t.id)
  if (await p.save(del ? other : [{ ...t, changed: Date.now() }, ...other])) {
    draft.value = undefined
  }
}
function toggle(item: Item) {
  const log = item.body?.split(',').filter(Boolean) || []
  const today = dayKey()
  const body = (log.includes(today) ? log.filter((x) => x !== today) : [...log, today]).join(',')
  p.save(p.items.map((t) => (t === item ? { ...item, body } : t)))
}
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
        <input v-model="query" placeholder="搜索内容" />
        <span class="sp"></span><span class="muted">{{ rows.length }} 项</span>
      </div>
      <div v-for="t in rows" :key="t.id" class="record r">
        <button class="box" :aria-label="'打卡 ' + t.title" @click="toggle(t)">
          <I v-if="t.body?.includes(dayKey())" name="check" />
        </button>
        <button class="sp cut" @click="edit(t)">
          <h3 class="cut">{{ t.title }}</h3>
          <div class="muted cut">
            累计 {{ t.body?.split(',').filter(Boolean).length || 0 }} 天
          </div>
        </button>
        <button @click="edit(t)" aria-label="编辑"><I name="edit" /></button>
      </div>
      <p v-if="!rows.length" class="muted empty">
        {{ query ? '没有匹配内容' : '还没有记录，点击右上角新建。' }}
      </p>
    </template>
    <form v-else class="editor" @submit.prevent="submit()">
      <input v-model="draft.title" placeholder="标题" maxlength="120" required />
      <div class="r tools">
        <DateTimeField v-model="draft.date" type="date" label="日期" required />
      </div>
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
        ><button class="btn primary" :disabled="!draft.title.trim()">保存</button>
      </div>
    </form>
  </div>
</template>
