<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, ArrowUp, ArrowDown, Trash2 } from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { address, letters, type Point, type Rect } from './grid'
import type { SortKey } from './sort'

const props = defineProps<{region:Rect; header:boolean; column:number; visible?:Set<number>; display:(p:Point)=>string}>()
const emit = defineEmits<{close:[];sort:[keys:SortKey[],header:boolean]}>()
const header = ref(props.header)
const keys = ref<SortKey[]>([{col:props.column,direction:1}])
const cols = Array.from({length:props.region.right-props.region.left+1},(_,i)=>props.region.left+i)
const range = address({row:props.region.top,col:props.region.left})+':'+address({row:props.region.bottom,col:props.region.right})
const count = computed(()=>{
  let rows = 0
  for(let i=props.region.top+Number(header.value);i<=props.region.bottom;i++) if (!props.visible || props.visible.has(i)) rows++
  return rows
})
function add() {
  const col = cols.find(n=>!keys.value.some(key=>key.col===n))
  if (col) keys.value.push({col,direction:1})
}
function move(i:number,delta:number) {
  const next = keys.value.slice()
  next.splice(i+delta,0,...next.splice(i,1))
  keys.value=next
}
function name(col:number) {
  const text = header.value && props.display({row:props.region.top,col})
  return letters(col)+' 列'+(text ? ' · '+text.slice(0,40) : '')
}
</script>
<template>
  <DeskDialog title="自定义排序" :width="540" submit="排序" :disabled="count<2" @close="emit('close')" @submit="emit('sort',keys,header)">
    <div class="line">
      <span class="grow">{{ range }} · {{ count }} {{ visible ? '行可见数据' : '行数据' }}</span>
      <label class="line"><input type="checkbox" v-model="header" />数据包含标题</label>
    </div>
    <div class="sort-levels">
      <div v-for="(key,i) of keys" :key="i" class="level">
        <span>{{ i+1 }}</span>
        <select v-model="key.col" :aria-label="'第 '+(i+1)+' 排序列'">
          <option v-for="col of cols" :key="col" :value="col"
            :disabled="key.col!==col && keys.some(k=>k.col===col)">{{ name(col) }}</option>
        </select>
        <select v-model="key.direction" :aria-label="'第 '+(i+1)+' 排序顺序'">
          <option :value="1">升序</option><option :value="-1">降序</option>
        </select>
        <button type="button" class="icon-btn" title="上移条件" :disabled="!i" @click="move(i,-1)"><ArrowUp /></button>
        <button type="button" class="icon-btn" title="下移条件" :disabled="i===keys.length-1" @click="move(i,1)"><ArrowDown /></button>
        <button type="button" class="icon-btn" title="删除条件" :disabled="keys.length===1" @click="keys.splice(i,1)"><Trash2 /></button>
      </div>
    </div>
    <p v-if="count<2" role="status">请至少选择两行可排序的数据。</p>
    <template #footer><button class="action" type="button" @click="add" :disabled="keys.length>=cols.length"><Plus />添加条件</button></template>
  </DeskDialog>
</template>
<style scoped>
.sort-levels { display:grid; gap:8px; max-height:40vh; overflow:auto }
.level { display:grid; align-items:center; grid-template-columns:16px minmax(0,1fr) 85px repeat(3,30px); gap:6px }
.level select { min-width:0 }
.level span { font-variant-numeric:tabular-nums; color:var(--muted) }
@media(max-width:460px) {
  .level { grid-template-columns:14px minmax(0,1fr) 76px repeat(3,24px); gap:2px }
  .level .icon-btn { width:24px }
}
</style>
