<script setup lang="ts">
import { computed, ref } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'

const props = defineProps<{label:string;values:[string,number][];allowed?:Set<string>}>()
const emit = defineEmits<{close:[];submit:[values?:string[]]}>()
const query = ref('')
const limit = ref(120)
const checked = ref(new Set(props.allowed ?? props.values.map(([text])=>text)))
const matches = computed(()=>props.values.filter(([text])=>(text || '（空白）').toLowerCase().includes(query.value.trim().toLowerCase())))
const all = computed(()=>!!matches.value.length && matches.value.every(([text])=>checked.value.has(text)))
const partial = computed(()=>!all.value && matches.value.some(([text])=>checked.value.has(text)))
function toggle() {
  const next = new Set(checked.value)
  for (const [value] of matches.value) {
    if (all.value) next.delete(value)
    else next.add(value)
  }
  checked.value = next
}
function submit() {
  const selection = query.value.trim()
    ? matches.value.filter(([value])=>checked.value.has(value)).map(([value])=>value)
    : [...checked.value]
  const selected = new Set(selection)
  emit('submit',props.values.every(([value])=>selected.has(value)) ? undefined : selection)
}
</script>
<template>
  <DeskDialog :title="'筛选 '+label" :width="360" submit="确定" @close="emit('close')" @submit="submit">
    <input v-model="query" type="search" aria-label="搜索可选值" placeholder="搜索可选值" autofocus @input="limit=120" />
    <label class="line">
      <input type="checkbox" :checked="all" :indeterminate="partial" :disabled="!matches.length" @change="toggle" />
      {{ query ? '全选搜索结果' : '全选' }}
    </label>
    <div class="value-list">
      <label v-for="[text,count] in matches.slice(0,limit)" :key="text" class="line">
        <input v-model="checked" :value="text" type="checkbox" />
        <span class="grow cut" :title="text">{{ text || '（空白）' }}</span><small>{{ count }}</small>
      </label>
      <button v-if="matches.length>limit" type="button" class="action" @click="limit+=120">显示更多</button>
      <p v-if="!matches.length">没有匹配的值</p>
    </div>
    <template #footer><button type="button" class="action" @click="emit('submit')">清除值筛选</button></template>
  </DeskDialog>
</template>
<style scoped>
.value-list { max-height:min(40vh,300px); overflow-y:auto; display:flex; flex-direction:column; gap:2px }
.value-list label { padding:6px; border-radius:6px; cursor:pointer; min-height:32px }
.value-list label:hover { background:var(--tint) }
.value-list small { font-variant-numeric:tabular-nums; color:var(--muted) }
.value-list p { color:var(--muted); text-align:center; margin:12px }
</style>
