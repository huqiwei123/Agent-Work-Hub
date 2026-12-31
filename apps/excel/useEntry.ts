import { computed, nextTick, ref, shallowRef } from 'vue'
import { address, type Point, type Rect, rect } from './grid'
import { cycleReference } from './edit'

type Actions = {
  active:()=>string
  focus:()=>void
  save:(text:string,whole:boolean)=>boolean
  step:(key:string,reverse:boolean)=>void
}

export function useEntry(actions:Actions) {
  const entry = ref<HTMLTextAreaElement>()
  const bar = ref<HTMLTextAreaElement>()
  const receiver = ref<HTMLInputElement>()
  const editing = ref<'bar'|'cell'>()
  const field = computed(() => editing.value === 'cell' ? entry.value : bar.value)
  const reference = shallowRef<Rect>()
  const buffer = ref('')
  let range: { start:number; end:number } | undefined
  let typing = false

  function resetReference() {
    range = undefined
    reference.value = undefined
  }
  function cancelEdit() {
    editing.value = undefined
    resetReference()
    actions.focus()
  }
  function commit(whole=false) {
    if (!editing.value) return true
    const text = buffer.value
    const changed = text !== actions.active()
    if ((changed || whole) && !actions.save(text,whole)) {
      nextTick(()=>{ if (editing.value) field.value?.focus({preventScroll:true}) })
      return false
    }
    editing.value = undefined
    resetReference()
    return true
  }
  function edit(mode:'bar'|'cell', initial?:string) {
    if (editing.value === mode) return
    resetReference()
    editing.value = mode
    typing = initial !== undefined
    buffer.value = initial ?? actions.active()
    if (mode === 'cell') nextTick(() => {
      entry.value?.focus({preventScroll:true})
      entry.value?.setSelectionRange(buffer.value.length,buffer.value.length)
    })
  }
  // A real input gives the IME a native caret before an in-cell editor exists.
  function receive(event:Event) {
    const target = event.target as HTMLInputElement
    if ((event as InputEvent).isComposing || !target.value) return
    if (!editing.value) edit('cell',target.value)
    target.value = ''
  }
  function rangeFormula(a:Point,b:Point) {
    const el = field.value
    if (!range || !el) return
    const area = rect(a,b)
    const text = address({row:area.top,col:area.left}) +
      (a.row === b.row && a.col === b.col ? '' : ':' + address({row:area.bottom,col:area.right}))
    el.setRangeText(text,range.start,range.end,'end')
    buffer.value = el.value
    range.end = range.start + text.length
    reference.value = area
    el.focus({preventScroll:true})
  }
  function pointFormula(p:Point) {
    const el = field.value
    if (!editing.value || !el || !buffer.value.startsWith('=')) return false
    const start = el.selectionStart, end = el.selectionEnd
    const prefix = buffer.value.slice(0,start)
    if ((prefix.match(/"/g)?.length ?? 0) % 2) return false
    if (!range || range.end !== start || start !== end) {
      if (!/[=+\-*/^(,;<>:&%]\s*$/.test(prefix) && start === end) return false
      range = { start,end }
    }
    rangeFormula(p,p)
    return true
  }
  function editKey(e:KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return
    const el = e.target as HTMLTextAreaElement
    if (e.key === 'Escape') {
      e.preventDefault()
      cancelEdit()
    } else if (e.key === 'F4') {
      e.preventDefault()
      const change = cycleReference(buffer.value,el.selectionStart,el.selectionEnd)
      if (!change) return
      buffer.value = change.value
      resetReference()
      nextTick(() => el.setSelectionRange(change.caret,change.caret))
    } else if (e.key === 'Enter' && e.altKey) {
      e.preventDefault()
      el.setRangeText('\n',el.selectionStart,el.selectionEnd,'end')
      buffer.value = el.value
      resetReference()
    } else if (e.key === 'Enter' || e.key === 'Tab' ||
        (typing && !el.value.startsWith('=') && e.key.startsWith('Arrow') && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault()
      const whole = (e.ctrlKey || e.metaKey) && e.key === 'Enter'
      if (!commit(whole)) return
      if (whole) actions.focus()
      else actions.step(e.key,e.shiftKey)
    } else if (e.key === 'F2') {
      e.preventDefault()
      typing = !typing
    } else if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') resetReference()
  }
  return { entry,bar,receiver,editing,buffer,reference,receive,edit,commit,editKey,cancelEdit,pointFormula,rangeFormula,resetReference,focus:actions.focus }
}
