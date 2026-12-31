import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { completeFunction, formulaContext, type FormulaFunction } from './functions'
import type { useEntry } from './useEntry'

export function useFunctions(input:ReturnType<typeof useEntry>) {
  const { editing,buffer,bar,entry,edit,resetReference,editKey,focus } = input
  const field = computed(()=>editing.value==='cell' ? entry.value : bar.value)
  const picking = ref(false)
  const caret = ref(0)
  const index = ref(0)
  const hidden = ref(false)
  const context = computed(()=>editing.value && !hidden.value && !picking.value ? formulaContext(buffer.value,caret.value) : undefined)
  const suggestions = computed(()=>context.value?.suggestions ?? [])
  const current = computed(()=>context.value?.current)
  const position = ref({left:'0px',top:'0px'})
  let prior:{start:number;end:number} | undefined
  function update() {
    const el = field.value
    if (!el || !editing.value || document.activeElement!==el) return
    caret.value = el.selectionStart
    if (!suggestions.value.length) return
    const box = el.getBoundingClientRect()
    const left = Math.max(4,Math.min(box.left,innerWidth-288))
    const height = Math.min(226,32*suggestions.value.length+12)
    const top = box.bottom+height>innerHeight && box.top>height ? box.top-height : box.bottom+2
    position.value = {left:left+'px',top:top+'px'}
  }
  watch([buffer,editing],()=>{
    index.value=0
    hidden.value=false
    update()
  },{flush:'post'})
  watch(suggestions,()=>{ index.value=0 })
  function picker() {
    const el = field.value
    prior = el && editing.value ? {start:el.selectionStart,end:el.selectionEnd} : undefined
    picking.value = true
  }
  function dismiss() {
    picking.value=false
    const selection = prior
    prior=undefined
    nextTick(()=>{
      if (!selection) return focus()
      field.value?.focus({preventScroll:true})
      field.value?.setSelectionRange(selection.start,selection.end)
    })
  }
  function insert(item:FormulaFunction) {
    if (!editing.value) edit('bar')
    const start = prior?.start ?? field.value?.selectionStart ?? buffer.value.length
    const end = prior?.end ?? field.value?.selectionEnd ?? start
    const result = completeFunction(buffer.value,start,end,item)
    prior=undefined
    picking.value=false
    resetReference()
    buffer.value=result.text
    nextTick(()=>{
      field.value?.focus({preventScroll:true})
      field.value?.setSelectionRange(result.caret,result.caret)
      update()
    })
  }
  function keydown(e:KeyboardEvent) {
    if (e.isComposing || e.keyCode===229 || picking.value) return
    if (e.key==='F3' && e.shiftKey) { e.preventDefault(); picker(); return }
    const items = suggestions.value
    if (items.length && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      if (e.key==='Tab') {
        e.preventDefault()
        insert(items[index.value])
        return
      }
      if (e.key==='ArrowUp' || e.key==='ArrowDown') {
        e.preventDefault()
        index.value=(index.value+(e.key==='ArrowUp' ? -1 : 1)+items.length)%items.length
        document.getElementById('hint-'+items[index.value].name)?.scrollIntoView({block:'nearest'})
        return
      }
      if (e.key==='Escape') { e.preventDefault(); hidden.value=true; return }
    }
    const el = field.value
    if (el && e.key===')' && buffer.value.startsWith('=') && el.selectionStart===el.selectionEnd && buffer.value[el.selectionStart]===')') {
      e.preventDefault()
      const next = el.selectionStart+1
      el.setSelectionRange(next,next)
      resetReference()
      return
    }
    editKey(e)
  }
  onMounted(()=>{
    document.addEventListener('selectionchange',update)
    window.addEventListener('resize',update)
    window.addEventListener('scroll',update,true)
  })
  onUnmounted(()=>{
    document.removeEventListener('selectionchange',update)
    window.removeEventListener('resize',update)
    window.removeEventListener('scroll',update,true)
  })
  return {picking,picker,dismiss,insert,keydown,current,context,index,position,suggestions}
}
