<script setup lang="ts">
import { nextTick,onUnmounted,ref,watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ContextMenu from '../../packages/office/ContextMenu.vue'
import type { Book } from './grid'

const props=defineProps<{book:Book;commit:()=>boolean}>()
const emit=defineEmits<{
  change:[index:number]; move:[from:number,to:number]; rename:[]; add:[duplicate:boolean]; remove:[]; focus:[]
}>()
const list=ref<HTMLElement>()
const menu=ref<{x:number;y:number}>()
const marker=ref<{index:number;after:boolean}>()
let drag:{id:number;index:number;x:number;y:number}|undefined
let suppress=false

function reveal() {
  nextTick(()=>list.value?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}))
}
watch(()=>props.book.active,reveal,{immediate:true})
function show(e:MouseEvent,index:number) {
  if (!props.commit()) return
  emit('change',index)
  menu.value={x:e.clientX,y:e.clientY}
}
function start(e:PointerEvent,index:number) {
  suppress=false
  if (!e.isPrimary || e.button!==0 || props.book.sheets.length<2) return
  drag={id:e.pointerId,index,x:e.clientX,y:e.clientY}
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  window.addEventListener('keydown',escape,true)
  window.addEventListener('blur',cancel)
}
function move(e:PointerEvent) {
  if (!drag || drag.id!==e.pointerId || !list.value) return
  if (!suppress && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5) return
  suppress=true
  const bounds=list.value.getBoundingClientRect()
  if (e.clientY<bounds.top-18 || e.clientY>bounds.bottom+18) { marker.value=undefined; return }
  if (e.clientX<bounds.left+12) list.value.scrollLeft-=16
  if (e.clientX>bounds.right-12) list.value.scrollLeft+=16
  const buttons=[...list.value.querySelectorAll('button')]
  const next=buttons.findIndex(b=>{const r=b.getBoundingClientRect();return e.clientX<r.left+r.width/2})
  marker.value=next<0 ? {index:buttons.length-1,after:true} : {index:next,after:false}
}
function cancel() {
  drag=undefined
  marker.value=undefined
  window.removeEventListener('keydown',escape,true)
  window.removeEventListener('blur',cancel)
}
function escape(e:KeyboardEvent) {
  if (e.key==='Escape') {
    e.preventDefault()
    e.stopPropagation()
    suppress=true
    cancel()
  }
}
function finish(e:PointerEvent) {
  if (!drag || drag.id!==e.pointerId) return
  const from=drag.index
  const target=marker.value
  cancel()
  if (!target) return
  const insert=target.index+Number(target.after)
  const to=insert-Number(insert>from)
  if (to!==from && props.commit()) emit('move',from,to)
}
function activate(e:MouseEvent,i:number) {
  if (suppress && e.detail) return
  emit('change',i)
}
function wheel(e:WheelEvent) {
  const el=list.value
  if (el && !e.ctrlKey && !e.shiftKey && !e.deltaX && el.scrollWidth>el.clientWidth) {
    e.preventDefault()
    el.scrollLeft+=e.deltaY
  }
}
onUnmounted(cancel)
</script>
<template>
  <div ref="list" class="sheet-list" @wheel="wheel">
    <GlassTrack aria-label="工作表">
      <button v-for="(s,i) in book.sheets" :key="s.name" :aria-pressed="i===book.active" :title="s.name"
        :class="{'insert-before':marker?.index===i && !marker.after,'insert-after':marker?.index===i && marker.after}"
        @click="activate($event,i)" @contextmenu.prevent="show($event,i)"
        @dblclick="!suppress && i===book.active && emit('rename')"
        @pointerdown="start($event,i)" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel">
        {{ s.name }}
      </button>
    </GlassTrack>
  </div>
  <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" label="工作表操作" @close="menu=undefined; $event && emit('focus')">
    <button role="menuitem" @click="emit('add',false)">新建工作表<kbd>Shift+F11</kbd></button>
    <button role="menuitem" @click="emit('add',true)">复制工作表</button>
    <button role="menuitem" @click="emit('rename')">重命名…</button>
    <hr />
    <button role="menuitem" :disabled="book.active===0" @click="emit('move',book.active,book.active-1)">向左移动</button>
    <button role="menuitem" :disabled="book.active===book.sheets.length-1" @click="emit('move',book.active,book.active+1)">向右移动</button>
    <hr />
    <button role="menuitem" class="destructive" :disabled="book.sheets.length<2" @click="emit('remove')">删除工作表</button>
  </ContextMenu>
</template>
<style scoped>
.sheet-list button { touch-action:none; white-space:nowrap; max-width:245px; overflow:hidden; text-overflow:ellipsis }
.insert-before { box-shadow:inset 3px 0 var(--blue) }
.insert-after { box-shadow:inset -3px 0 var(--blue) }
</style>
