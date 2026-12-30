<script setup lang="ts">
import { ref } from 'vue'
import type { Editor } from '@tiptap/core'
import { Ban, Baseline } from 'lucide-vue-next'
import { selectedCells } from './tableHighlight'

const props = defineProps<{ editor: Editor; inTable: boolean; cellSelection: boolean; color?: string }>()
const emit = defineEmits<{ popup: [open: boolean] }>()
const panel = ref<HTMLElement>()
const colors = [
  ['灰', '#8993a4'], ['红', '#e05256'], ['橙', '#e88436'], ['黄', '#e7b229'],
  ['绿', '#35a86d'], ['青', '#23a9ab'], ['蓝', '#4786ee'], ['紫', '#9760d8'], ['粉', '#da579f'],
]
function apply(key: string, color?: string) {
  const e = props.editor
  if (!e.isEditable) return
  const chain = e.chain().focus()
  const fill = color ? color + '52' : null
  if (key === '文字颜色') {
    if (color) chain.setColor(color).run()
    else chain.unsetColor().run()
  } else if (key === '单元格背景') {
    const cells = selectedCells(e.state.selection)
    if (cells) {
      const tr = e.state.tr
      for (const pos of cells.positions) tr.setNodeAttribute(pos, 'cellHighlight', fill)
      e.view.dispatch(tr)
      e.view.focus()
    } else chain.setCellAttribute('cellHighlight', fill).run()
  } else if (fill) chain.setHighlight({ color: fill }).run()
  else chain.unsetHighlight().run()
  panel.value?.hidePopover()
}
</script>

<template>
  <button title="文字颜色和背景" popovertarget="note-colors">
    <Baseline :size="18" :color="color || 'currentColor'" />
  </button>
  <div id="note-colors" ref="panel" popover class="colors menu-panel" @beforetoggle="emit('popup', $event.newState === 'open')" @mousedown.prevent>
    <div v-for="key in ['文字颜色', ...(cellSelection ? [] : ['文字高亮']),
      ...(inTable ? ['单元格背景'] : [])]" :key="key">
      <small>{{ key }}</small>
      <div class="r">
        <button :title="'清除' + key" @click="apply(key)"><Ban :size="15" /></button>
        <button v-for="[name, color] in colors" :key="color" :title="key + ' · ' + name" :aria-label="key + ' · ' + name" @click="apply(key, color)">
          <span v-if="key === '文字颜色'" :style="{ color }">A</span>
          <span v-else :style="{ background: color + '72' }"></span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.colors { position-area: left; position-try-fallbacks: flip-inline, top, bottom; inset: auto; margin: 8px; padding: 12px; width: min(312px, 95vw) }
.colors > div + div { margin-top: 12px }
.colors small { font-weight: 550; color: var(--muted) }
.colors .r { gap: 2px; margin-top: 5px; justify-content: space-between; flex-wrap: wrap }
.colors .r button { width: 26px; min-width: 0; height: 26px; padding: 0; border-radius: 6px; display: grid; place-items: center }
.colors .r span { width: 20px; height: 20px; border-radius: 5px; font: 600 16px/20px Arial }
</style>
