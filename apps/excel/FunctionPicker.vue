<script setup lang="ts">
import { ref, computed } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { categories, catalog, type FormulaFunction } from './functions'
const emit = defineEmits<{close:[];select:[item:FormulaFunction]}>()
const query = ref('')
const category = ref('')
const selected = ref('')
const filtered = computed(()=>catalog.filter(item=>
  (!category.value || item.category===category.value) &&
  (item.name+' '+item.description).includes(query.value.trim().toUpperCase())))
const active = computed(()=>filtered.value.find(item=>item.name===selected.value) ?? filtered.value[0])
function move(delta:number) {
  const items = filtered.value
  if (!active.value) return
  const pos = Math.min(items.length-1,Math.max(0,items.indexOf(active.value)+delta))
  selected.value = items[pos].name
  document.getElementById('fn-'+selected.value)?.scrollIntoView({block:'nearest'})
}
</script>
<template>
  <DeskDialog title="插入函数" submit="插入" :width="480" :disabled="!active" @close="emit('close')" @submit="active && emit('select',active)">
    <div class="line">
      <input class="grow" v-model="query" placeholder="按函数名或用途搜索" aria-label="搜索函数" autofocus type="search"
        @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" />
      <select v-model="category" aria-label="函数类别">
        <option value="">全部类别</option><option v-for="name in categories" :key="name">{{ name }}</option>
      </select>
    </div>
    <div class="function-list" role="listbox" aria-label="函数" tabindex="0" :aria-activedescendant="active && 'fn-'+active.name"
      @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="active && emit('select',active)">
      <button v-for="item of filtered" :key="item.name" :id="'fn-'+item.name" type="button" tabindex="-1"
        role="option" :aria-selected="active===item" @click="selected=item.name" @dblclick="emit('select',item)">
        <b>{{ item.name }}</b><span>{{ item.description }}</span>
      </button>
      <p v-if="!active">没有匹配的函数</p>
    </div>
    <div class="signature" aria-live="polite">{{ active ? active.name+'('+active.args+')' : '' }}</div>
  </DeskDialog>
</template>
<style scoped>
.line input { width:0; min-width:0 }
.line select { width:auto; max-width:44% }
.function-list { border:1px solid var(--border); border-radius:9px; padding:4px; overflow:auto; height:min(36vh,250px) }
.function-list button { width:100%; display:grid; text-align:left; grid-template-columns:minmax(102px,35%) 1fr; gap:8px; padding:6px 9px; border-radius:5px }
.function-list button:hover { background:var(--soft) }
.function-list button[aria-selected=true] { background:var(--tint); color:var(--blue) }
.function-list b { font:600 13px/1.6 var(--mono) }
.function-list p { text-align:center; color:var(--muted); margin:40px 0 }
.signature { min-height:22px; font:13px/1.6 var(--mono); overflow-wrap:anywhere }
</style>
