<script setup lang="ts">
import { computed,nextTick,ref,watch } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import { notify } from '../sdk/desk'
import { namedSizes,parseSize,pointSizes } from './fontSizes'
const props=defineProps<{size:number;word?:boolean}>()
const emit=defineEmits<{set:[n?:number];cancel:[]}>()
const input=ref<HTMLInputElement>()
const list=ref<HTMLElement>()
const open=ref(false)
const index=ref(-1)
const entries=computed(()=>[
  ...(props.word ? Object.entries(namedSizes).map(([name,size])=>({name,size})) : []),
  ...pointSizes.map(size=>({name:String(size),size})),
])
const label=computed(()=>props.word ? Object.keys(namedSizes).find(n=>namedSizes[n]===props.size) ?? String(props.size) : String(props.size))
const entry=ref(label.value)
let dirty=false
watch(label,value=>{ if (!dirty) entry.value=value })
function hide() {
  if (list.value?.matches(':popover-open')) list.value.hidePopover()
  index.value=-1
  open.value=false
}
function close() {
  hide()
  dirty=false
  entry.value=label.value
}
function edited() {
  dirty=true
  hide()
}
function set(n?:number) {
  close()
  emit('set',n)
}
function submit() {
  const current = entries.value[index.value]
  if (current && open.value) { set(current.size); return }
  const draft = entry.value.trim()
  if (!draft && props.word) { set(); return }
  const n = parseSize(draft)
  if (n===undefined) {
    notify('请输入 1 到 200 磅的字号。',true)
    close()
    emit('cancel')
  } else set(n)
}
function move(delta:number) {
  const menu=list.value!
  if (!menu.matches(':popover-open')) {
    menu.showPopover()
    index.value=entries.value.findIndex(item=>item.name===label.value)
    if (index.value<0) index.value=0
  } else index.value=Math.min(entries.value.length-1,Math.max(0,index.value+delta))
  nextTick(()=>menu.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))
}
function toggle() {
  input.value?.focus()
  if (list.value?.matches(':popover-open')) close()
  else move(0)
}
function blur() {
  if (dirty && entry.value!==label.value && !open.value) submit()
  else close()
}
</script>
<template>
  <div class="office-size">
    <input ref="input" v-model="entry" role="combobox" aria-label="字号" :title="label+'（'+size+' 磅）'" aria-controls="size-options"
      :aria-expanded="open" :aria-activedescendant="open && index>=0 ? 'size-'+index : undefined" autocomplete="off"
      @focus="input?.select()" @input="edited" @blur="blur"
      @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter="!$event.isComposing && ($event.preventDefault(),submit())"
      @keydown.esc.stop.prevent="close();emit('cancel')" />
    <button type="button" aria-label="选择字号" tabindex="-1" @mousedown.prevent @click="toggle"><ChevronDown /></button>
    <div ref="list" id="size-options" popover="auto" role="listbox" aria-label="字号列表" @mousedown.prevent
      @toggle="open=($event.target as HTMLElement).matches(':popover-open')">
      <button v-if="word" type="button" @click="set()">默认字号</button>
      <button v-for="(item,i) of entries" :id="'size-'+i" :key="item.name" type="button" role="option" tabindex="-1"
        :aria-selected="index===i" @click="set(item.size)">
        {{ item.name }}<small v-if="item.name!==String(item.size)">{{ item.size }} 磅</small>
      </button>
    </div>
  </div>
</template>
<style scoped>
.office-size { position:relative; width:67px; flex:none; anchor-name:--font-size }
.office .ribbon .office-size input { padding:4px 21px 4px 6px; height:30px; width:100%; min-width:0; font-size:13px; font-variant-numeric:tabular-nums }
.office .ribbon .office-size > button { position:absolute; right:1px; top:1px; height:28px; width:20px; min-width:0; padding:0 }
.office-size svg { width:14px }
#size-options { position-anchor:--font-size; inset:auto; top:anchor(bottom); left:anchor(left); position-try-fallbacks:flip-inline;
  margin:4px 0; width:130px; max-height:min(40vh,298px); overflow:auto; padding:4px; background:var(--paper); border:1px solid var(--border);
  border-radius:9px; box-shadow:0 8px 24px #13213722; color:var(--ink); font-variant-numeric:tabular-nums }
#size-options button { display:flex; justify-content:space-between; width:100%; padding-inline:9px; font-size:13px }
#size-options button:is(:hover,[aria-selected=true]) { background:var(--tint); color:var(--blue) }
</style>
