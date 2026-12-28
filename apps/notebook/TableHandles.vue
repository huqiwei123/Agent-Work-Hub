<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import { GripHorizontal, GripVertical } from 'lucide-vue-next'
import { findTable, moveTableColumn, moveTableRow, TableMap } from '@tiptap/pm/tables'

const props = defineProps<{ editor: Editor }>()
const emit = defineEmits<{ notify: [message: string] }>()
const handles = shallowRef<HTMLElement>()
const cell = shallowRef<HTMLTableCellElement>()
const box = shallowRef<DOMRect>()
const marker = shallowRef<Record<string, string>>()
let drag: { row: boolean; pointer: number; source: HTMLTableCellElement } | undefined

function over(event: PointerEvent) {
  if (drag || event.buttons || !(event.target instanceof Element) || handles.value?.contains(event.target)) return
  const item = event.target.closest('td,th')
  if (!(item instanceof HTMLTableCellElement) || !props.editor.view.dom.contains(item)) return reset()
  cell.value = item
  box.value = item.getBoundingClientRect()
}
function start(event: PointerEvent, row: boolean) {
  if (!cell.value || event.button !== 0) return
  drag = { row, pointer: event.pointerId, source: cell.value }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function target(event: PointerEvent) {
  if (!drag || drag.pointer !== event.pointerId) return
  const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('td,th')
  if (hit instanceof HTMLTableCellElement && hit.closest('table') === drag.source.closest('table')) return hit
}
function move(event: PointerEvent) {
  const hit = target(event)
  if (!hit || !drag || hit === drag.source) return void (marker.value = undefined)
  const rect = hit.getBoundingClientRect()
  const table = hit.closest('table')!.getBoundingClientRect()
  const source = drag.source.getBoundingClientRect()
  marker.value = drag.row ? {
    top: (rect.top > source.top ? rect.bottom : rect.top) + 'px', left: table.left + 'px', width: table.width + 'px', height: '2px',
  } : {
    left: (rect.left > source.left ? rect.right : rect.left) + 'px', top: table.top + 'px', height: table.height + 'px', width: '2px',
  }
}
function finish(event: PointerEvent) {
  const dest = target(event)
  const e = props.editor
  if (drag && dest && e.isEditable && e.view.dom.contains(drag.source)) {
    const { source, row } = drag
    const pos = e.view.posAtDOM(source, 0)
    const found = findTable(e.state.doc.resolve(pos))
    if (found) {
      const map = TableMap.get(found.node)
      const index = (item: HTMLElement) => map.findCell(e.view.posAtDOM(item, 0) - 1 - found.start)[row ? 'top' : 'left']
      const from = index(source)
      const to = index(dest)
      if (from !== to) {
        const command = row ? moveTableRow : moveTableColumn
        if (!command({ from, to, pos })(e.state, e.view.dispatch)) emit('notify', '无法移动该行列，请检查合并单元格')
        e.view.focus()
      }
    }
  }
  reset()
}
function reset() {
  drag = undefined
  box.value = marker.value = cell.value = undefined
}
onMounted(() => {
  document.addEventListener('pointerover', over)
  document.addEventListener('scroll', reset, true)
  window.addEventListener('resize', reset)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerover', over)
  document.removeEventListener('scroll', reset, true)
  window.removeEventListener('resize', reset)
})
</script>

<template>
  <div v-if="box" ref="handles" class="table-handles" @pointermove="move" @pointerup="finish" @pointercancel="reset">
    <button title="拖动排序行" :style="{ left: box.left + 'px', top: box.top + box.height / 2 - 10 + 'px' }"
      @pointerdown.prevent.stop="start($event, true)"><GripVertical :size="12" /></button>
    <button title="拖动排序列" :style="{ left: box.left + box.width / 2 - 10 + 'px', top: box.top + 'px' }"
      @pointerdown.prevent.stop="start($event, false)"><GripHorizontal :size="12" /></button>
    <i v-if="marker" :style="marker"></i>
  </div>
</template>

<style scoped>
.table-handles > * { position: fixed; z-index: 3; border-radius: 5px }
.table-handles button { display: grid; place-items: center; width: 12px; height: 20px; padding: 0; color: var(--muted); background: var(--hover); cursor: grab; touch-action: none }
.table-handles button + button { width: 20px; height: 12px }
.table-handles button:hover, .table-handles button:active { color: var(--blue); background: var(--paper); box-shadow: 0 1px 6px var(--shade) }
.table-handles button:active { cursor: grabbing }
.table-handles i { background: var(--blue); pointer-events: none }
</style>
