<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Redo2, Undo2 } from 'lucide-vue-next'
import GlassTrack from '../ui/GlassTrack.vue'

const props = defineProps<{ tabs:string[]; name:string; undo:boolean; redo:boolean }>()
defineEmits<{ undo:[]; redo:[] }>()
const tab = defineModel<string>({ required:true })
const collapsed = ref(false)
const row = ref<HTMLElement>()
const prev = ref(false)
const next = ref(false)
function update() {
  const el = row.value
  prev.value = !!el && el.scrollLeft > 1
  next.value = !!el && el.scrollLeft + el.clientWidth < el.scrollWidth-1
}
function change(label:string) {
  if (tab.value === label) collapsed.value = false
  tab.value = label
}
function step(direction:number) {
  const el = row.value!
  el.scrollBy({ left:direction * Math.max(120,el.clientWidth * .65) })
}
function keys(event:KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key === 'F1') {
    event.preventDefault()
    collapsed.value = !collapsed.value
  }
}
function tabsKey(e:KeyboardEvent) {
  const offset = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (!offset) return
  e.preventDefault()
  const index = (props.tabs.indexOf(tab.value) + offset + props.tabs.length) % props.tabs.length
  change(props.tabs[index])
  ;(e.currentTarget as HTMLElement).querySelectorAll('button')[index].focus()
}
const observer = new ResizeObserver(update)
watch(tab,() => nextTick(() => {
  row.value?.scrollTo(0,0)
  update()
}))
onMounted(() => {
  observer.observe(row.value!)
  observer.observe(row.value!.firstElementChild!)
  window.addEventListener('keydown',keys)
})
onUnmounted(() => {
  observer.disconnect()
  window.removeEventListener('keydown',keys)
})
</script>

<template>
  <section class="office-tools" :aria-label="name">
    <div class="ribbon ribbon-tabs">
      <div class="ribbon-group">
        <button title="撤销" aria-keyshortcuts="Control+z" :disabled="!undo" @click="$emit('undo')"><Undo2 /></button>
        <button title="重做" aria-keyshortcuts="Control+y" :disabled="!redo" @click="$emit('redo')"><Redo2 /></button>
      </div>
      <div class="tab-strip">
        <GlassTrack aria-label="功能区" @keydown="tabsKey">
          <button v-for="label in tabs" :key="label" :aria-pressed="tab === label" @click="change(label)"
            @dblclick="collapsed = true">{{ label }}</button>
        </GlassTrack>
      </div>
      <span class="grow"></span>
      <div class="quick"><slot name="quick" /></div>
      <button :title="(collapsed ? '展开' : '折叠') + '功能区 (Ctrl+F1)'" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
        <ChevronDown v-if="collapsed" /><ChevronUp v-else />
      </button>
    </div>
    <div v-show="!collapsed" class="tool-strip">
      <button v-if="prev" class="step back" title="向左查看工具" @click="step(-1)"><ChevronLeft /></button>
      <div ref="row" class="tool-scroll" @scroll="update">
        <div class="ribbon commands" role="toolbar" :aria-label="name"><slot /></div>
      </div>
      <button v-if="next" class="step forward" title="向右查看工具" @click="step(1)"><ChevronRight /></button>
    </div>
  </section>
</template>

<style>
.office-tools { flex:none; min-width:0; background:var(--ground); border-bottom:1px solid var(--border) }
.office-tools .ribbon { border:0; flex-wrap:nowrap; gap:6px; padding:4px 12px; min-height:40px }
.office-tools .ribbon-tabs { background:var(--paper); padding-block:3px }
.tab-strip { min-width:0; overflow-x:auto; scrollbar-width:none; padding:2px; flex-shrink:1 }
.tab-strip .glass-track { width:max-content; --glass-radius:9px }
.office .ribbon-tabs .glass-track button { padding:0 14px; background:none; font-weight:500; font-size:13px }
.office .ribbon-tabs .glass-track button[aria-pressed=true] { font-weight:650 }
.office-tools .quick { display:flex; align-items:center; gap:2px }
.office-tools .quick:empty { display:none }
.office-tools .ribbon button { min-width:30px; flex:none }
.office-tools .ribbon-group { flex:none; padding-right:7px; gap:3px }
.office-tools .ribbon-group:last-child { padding-right:0 }
.office-tools .ribbon select { height:31px; min-width:52px }
.tool-strip { display:flex; position:relative; min-width:0 }
.tool-scroll { overflow-x:auto; scrollbar-width:none; scroll-padding:32px; width:100% }
.office-tools .commands { width:max-content; min-width:100%; padding-block:6px; min-height:45px; gap:8px }
.office-tools .step { position:absolute; top:0; bottom:0; z-index:1; display:grid; place-items:center; width:26px; background:var(--ground); color:var(--muted) }
.office-tools .step:hover { color:var(--blue); background:var(--paper) }
.office-tools .back { left:0; box-shadow:4px 0 8px #2026380d }
.office-tools .forward { right:0; box-shadow:-4px 0 8px #2026380d }
@media(max-width:620px) {
  .office-tools .ribbon { padding-inline:5px; gap:3px }
  .office .ribbon-tabs .glass-track button { padding:0 9px }
  .office-tools .quick .command-label { display:none }
}
@media print { .office-tools { display:none !important } }
</style>
