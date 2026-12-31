<script setup lang="ts">
import { computed } from 'vue'
import { address, type Sheet } from './grid'
import { formatStyle } from './format'
import type { calculator } from './formulas'
import type { conditionalStyles } from './conditional'
import type { PrintPlan } from './print'

const props=defineProps<{
  plan:PrintPlan; sheet:Sheet; index:number
  calc:ReturnType<typeof calculator>; rules:ReturnType<typeof conditionalStyles>
}>()
const origin = computed(()=>{
  const {p,size,width,scale}=props.plan
  return {
    top:p.top+'mm',left:p.center ? (p.left*96/25.4+(size.bodyWidth-width*scale)/2)+'px' : p.left+'mm',
    width:width*scale+'px',
  }
})
const cells = computed(()=>{
  const {p,pages,cols,byRow,widths,heights,area}=props.plan
  let y=0
  return pages[props.index].flatMap(row=>{
    const line=byRow.get(row)
    const top=y
    y+=heights[row+1]-heights[row]
    return cols.flatMap(col=>{
      const m=line?.find(item=>col>=item.left && col<=item.right)
      if (m && (m.top!==row || m.left!==col)) return []
      const key=address({row,col}), cell=props.sheet.cells[key]
      const value=cell && props.calc.value(key)
      const extra=props.rules({row,col},value)
      if (!p.grid && !cell && !extra) return []
      return [{
        key,text:cell ? props.calc.display(key):'',
        style:{
          top:top+'px',left:widths[col]-widths[area.left]+'px',
          width:widths[(m?.right ?? col)+1]-widths[col]+'px',
          height:heights[(m?.bottom ?? row)+1]-heights[row]+'px',
          ...formatStyle(cell),...extra,
        },numeric:typeof value==='number',
      }]
    })
  })
})
</script>
<template>
  <section class="print-page" :style="{width:plan.size.width+'mm',height:'calc('+plan.size.height+'mm - 1px)'}">
    <div class="print-body" :class="{ruled:plan.p.grid}" :style="origin">
      <div class="print-grid" :style="{zoom:plan.scale,width:plan.width+'px'}">
        <div v-for="cell in cells" :key="cell.key" class="print-cell" :class="{numeric:cell.numeric}" :style="cell.style">
          <span>{{ cell.text }}</span>
        </div>
      </div>
    </div>
    <div v-if="plan.p.numbers" class="print-number" :style="{height:plan.p.bottom+'mm'}">{{ index+1 }} / {{ plan.pages.length }}</div>
  </section>
</template>
<style scoped>
.print-page { position:relative; flex:none; overflow:hidden; background:#fff; color:#1e293b; print-color-adjust:exact;
  border:0; margin:0; padding:0; font:11pt/1.3 Calibri,'Microsoft YaHei',sans-serif; font-variant-numeric:tabular-nums }
.print-body { position:absolute }
.print-grid { position:relative }
.print-cell { position:absolute; display:grid; align-items:center; white-space:nowrap; padding:0 6px; overflow-wrap:anywhere; overflow:hidden }
.print-cell span { min-width:0; overflow:hidden; max-height:100% }
.print-cell.numeric { text-align:right }
.ruled .print-cell { outline:1px solid #c4c9ce; outline-offset:-.5px }
.print-number { position:absolute; bottom:0; width:100%; display:grid; place-items:center; font:10pt Calibri,sans-serif; color:#555 }
@media print {
  .print-page { break-inside:avoid }
  .print-page:not(:last-child) { break-after:page }
}
</style>
