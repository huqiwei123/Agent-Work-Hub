<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { Check, ChevronDown, Search } from 'lucide-vue-next'
import { graphSearchKeys, searchText, type GraphChoice } from './graphSearch'

const props = defineProps<{ kind: string; choices: GraphChoice[] }>()
const selected = defineModel<string>({ required: true })
const id = useId()
const panel = ref<HTMLElement>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const query = ref('')
const active = ref(0)
const all = computed<GraphChoice>(() => ({ value: '', name: '全部' + props.kind }))
const current = computed(() => props.choices.find(item => item.value === selected.value) ?? all.value)
const index = computed(() => props.choices.map(item => ({ item, keys: graphSearchKeys(item.name) })))
const results = computed(() => {
  const prefix = searchText(query.value)
  if (!prefix) return [all.value, ...props.choices]
  return index.value.filter(row => row.keys.some(key => key.startsWith(prefix))).map(row => row.item)
})

function reveal() {
  list.value?.children[active.value]?.scrollIntoView({ block: 'nearest' })
}
watch(results, () => {
  active.value = 0
  nextTick(reveal)
})
function beforeToggle(event: ToggleEvent) {
  query.value = ''
  if (event.newState !== 'open') return
  nextTick(() => {
    input.value?.focus()
    active.value = Math.max(0, results.value.indexOf(current.value))
    reveal()
  })
}
function choose(item: GraphChoice) {
  selected.value = item.value
  panel.value?.hidePopover()
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing) return
  const count = results.value.length
  if (event.key === 'Tab') panel.value?.hidePopover()
  if (!count) return
  if (event.key === 'Enter') {
    event.preventDefault()
    choose(results.value[active.value])
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    active.value = (active.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
    reveal()
  }
}
</script>

<template>
  <div class="graph-legend">
    <button type="button" class="graph-picker" :popovertarget="id" :disabled="!choices.length"
      :aria-label="'筛选' + kind + '，' + current.name" :title="current.name">
      <i :class="{ 'all-groups': !current.value }" :style="{ background: current.color }"></i>
      <span class="cut">{{ current.name }}</span><ChevronDown :size="14" />
    </button>
    <div :id="id" ref="panel" class="graph-filter-panel" popover @beforetoggle="beforeToggle">
      <label>
        <Search :size="15" />
        <input ref="input" v-model="query" autofocus role="combobox" aria-autocomplete="list" aria-expanded="true"
          :aria-label="'搜索' + kind" :placeholder="'搜索' + kind + '、拼音或首字母'" autocomplete="off" spellcheck="false"
          :aria-controls="id + '-list'" :aria-activedescendant="results.length ? id + '-' + active : undefined"
          @keydown="keydown" />
      </label>
      <div :id="id + '-list'" ref="list" role="listbox" :aria-label="kind">
        <div v-for="(item, i) in results" :id="id + '-' + i" :key="item.value" role="option"
          :class="{ active: active === i }" :aria-selected="selected === item.value" :title="item.name"
          @mousedown.prevent @mousemove="active = i" @click="choose(item)">
          <i :class="{ 'all-groups': !item.value }" :style="{ background: item.color }"></i>
          <span class="cut">{{ item.name }}<small v-if="item.detail" class="cut">{{ item.detail }}</small></span>
          <Check v-if="selected === item.value" :size="14" />
        </div>
      </div>
      <p v-if="!results.length" role="status">没有匹配的{{ kind }}</p>
    </div>
  </div>
</template>
