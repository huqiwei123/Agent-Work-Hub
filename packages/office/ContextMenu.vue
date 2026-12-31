<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const props = defineProps<{ x:number; y:number; label:string }>()
const emit = defineEmits<{ close: [restore:boolean] }>()
const menu = ref<HTMLElement>()
function outside(event:PointerEvent) {
  if (!menu.value?.contains(event.target as Node)) emit('close',false)
}
function close() { emit('close',true) }
function key(event:KeyboardEvent) {
  const buttons = [...menu.value!.querySelectorAll<HTMLButtonElement>('button:enabled')]
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault()
    event.stopPropagation()
    close()
    return
  }
  const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = ({ArrowDown:i+1,ArrowUp:i-1,Home:0,End:buttons.length-1} as Record<string,number>)[event.key]
  if (next === undefined || !buttons.length) return
  event.preventDefault()
  buttons[(next+buttons.length)%buttons.length].focus()
}
onMounted(() => {
  const el = menu.value!
  el.style.left = Math.max(5,Math.min(props.x,innerWidth-el.offsetWidth-6))+'px'
  el.style.top = Math.max(5,Math.min(props.y,innerHeight-el.offsetHeight-6))+'px'
  el.querySelector<HTMLButtonElement>('button:enabled')?.focus({preventScroll:true})
  window.addEventListener('pointerdown',outside,true)
  window.addEventListener('resize',close)
  window.addEventListener('blur',close)
})
onUnmounted(() => {
  window.removeEventListener('pointerdown',outside,true)
  window.removeEventListener('resize',close)
  window.removeEventListener('blur',close)
})
</script>
<template>
  <div ref="menu" role="menu" :aria-label="label" class="office-menu menu-panel" @contextmenu.prevent @keydown="key"
    @click="($event.target as HTMLElement).closest('button') && close()">
    <slot />
  </div>
</template>
<style>
.office-menu { position:fixed; z-index:26; min-width:184px; max-width:calc(100vw - 12px); max-height:calc(100vh - 12px); overflow:auto; background:var(--paper); color:var(--ink) }
.office-menu button { display:flex; align-items:center; gap:12px; width:100%; white-space:nowrap; text-align:left }
.office-menu button:focus-visible { outline-offset:-2px }
.office-menu hr { border:none; border-top:1px solid var(--border); margin:5px }
.office-menu kbd { margin-left:auto; color:var(--muted); font:inherit; font-size:12px }
.office-menu .destructive { color:var(--danger) }
</style>
