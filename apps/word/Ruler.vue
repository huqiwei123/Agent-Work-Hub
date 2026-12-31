<script setup lang="ts">
import { computed } from 'vue'
import { pageSize, type Page } from './layout'
import type { ParagraphFormat } from './format'
import type { useResizeGuide } from '../../packages/office/resize'

const props = defineProps<{
  page:Page; zoom:number; block:ParagraphFormat; em:number; start:ReturnType<typeof useResizeGuide>['start']
}>()
const emit = defineEmits<{change:[attrs:Partial<ParagraphFormat>];settings:[]}>()
const cm = 96/2.54
const width = computed(()=>pageSize(props.page).bodyWidth)
const left = computed(()=>props.block.indent*4/3)
const first = computed(()=>left.value+props.block.firstLine*props.em)
const right = computed(()=>width.value-props.block.rightIndent*4/3)
const handles = computed(()=>[
  {name:'首行缩进',id:'first',x:first.value},
  {name:'悬挂缩进',id:'hanging',x:left.value},
  {name:'左缩进',id:'left',x:left.value},
  {name:'右缩进',id:'right',x:right.value},
])
function clamp(id:string,position:number) {
  let min = 0,max = right.value-40
  if (id==='right') {
    min = Math.max(left.value,first.value)+40
    max = width.value
  }
  if (id==='left') {
    min = Math.max(0,left.value-first.value)
    max -= Math.max(0,first.value-left.value)
  }
  return Math.max(min,Math.min(max,Math.round(position)))
}
const points = (n:number) => Math.round(n*7.5)/10
const chars = (n:number) => Math.round(n/props.em*100)/100
function commit(id:string,x:number) {
  if (id==='first') emit('change',{firstLine:chars(x-left.value)})
  else if (id==='right') emit('change',{rightIndent:points(width.value-x)})
  else if (id==='hanging') emit('change',{indent:points(x),firstLine:chars(first.value-x)})
  else emit('change',{indent:points(x)})
}
function drag(event:PointerEvent,handle:typeof handles.value[number]) {
  const {id,name,x} = handle
  props.start(event,{
    axis:'x',zoom:props.zoom/100,size:x,
    limit:n=>clamp(id,n),
    label:n=>name+' '+(id==='first' ? chars(n-left.value)+' 字符' : points(id==='right' ? width.value-n : n)+' 磅'),
    commit:n=>commit(id,n),
  })
}
function key(event:KeyboardEvent,id:string,x:number) {
  const delta = event.key==='ArrowLeft' ? -1 : event.key==='ArrowRight' ? 1 : 0
  if (!delta) return
  event.preventDefault()
  const target = event.currentTarget as HTMLElement
  commit(id,clamp(id,x+delta*(event.shiftKey ? 16 : 2)))
  requestAnimationFrame(()=>target.focus({preventScroll:true}))
}
function reset(id:string) {
  if (id==='first') emit('change',{firstLine:0})
  if (id==='left' || id==='hanging') emit('change',{indent:0,firstLine:0})
  if (id==='right') emit('change',{rightIndent:0})
}
</script>

<template>
  <div class="word-ruler" aria-label="水平标尺" @dblclick="emit('settings')">
    <div class="ruler-scale">
      <span v-for="n in Math.floor(width/cm)" :key="n" :style="{ left:n*cm+'px' }">{{ n }}</span>
      <button v-for="h of handles" :key="h.id" :class="h.id" :style="{left:h.x+'px'}" :title="h.name"
        :aria-label="h.name" @pointerdown="drag($event,h)" @keydown="key($event,h.id,h.x)"
        @dblclick.stop="reset(h.id)" @click="$event.detail===0 && emit('settings')"></button>
    </div>
  </div>
</template>

<style scoped>
.word-ruler { width:var(--paper-width); height:26px; margin:-16px auto 10px; padding:5px var(--margin-right) 5px var(--margin-left); background:#dce3ed; position:sticky; top:-20px; z-index:5; user-select:none; box-shadow:0 1px 2px #28436514 }
.ruler-scale { position:relative; height:16px; background:repeating-linear-gradient(90deg,#a5aebc 0 1px,transparent 1px) left center/2.5mm 4px repeat-x,white; color:#536077; font:10px/16px Arial; font-variant-numeric:tabular-nums }
.ruler-scale span { position:absolute; transform:translateX(-50%); background:white; min-width:11px; text-align:center }
.ruler-scale button { position:absolute; transform:translateX(-50%); height:10px; width:16px; display:grid; place-items:center; cursor:ew-resize; touch-action:none; color:#52647c }
.ruler-scale button:hover,.ruler-scale button:focus-visible { color:var(--blue); background:#d1e3ff }
.ruler-scale button::after { content:''; background:currentColor; width:11px; height:8px; clip-path:polygon(50% 0,100% 65%,100% 100%,0 100%,0 65%) }
.first { top:-5px }
.first::after { transform:rotate(180deg) }
.hanging,.right { top:6px }
.left { top:16px; height:6px !important }
.left::after { clip-path:none !important; height:5px !important }
@media print { .word-ruler { display:none } }
</style>
