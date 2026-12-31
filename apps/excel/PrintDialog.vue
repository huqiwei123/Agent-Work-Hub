<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { papers } from '../../packages/office/paper'
import { areaLabel, parseArea, planPrint, printMargins, printOptions, type PrintOptions } from './print'
import type { Rect, Sheet } from './grid'
import type { calculator } from './formulas'
import type { conditionalStyles } from './conditional'
import PrintPage from './PrintPage.vue'

const props=defineProps<{
  sheet:Sheet; selection:Rect; widths:number[]; heights:number[]
  calc:ReturnType<typeof calculator>; rules:ReturnType<typeof conditionalStyles>
}>()
const emit=defineEmits<{close:[];save:[options:PrintOptions]}>()
const data=reactive(printOptions(props.sheet.print))
const range=ref(data.area ? areaLabel(data.area) : '')
const margin=ref('')
const sides=[['left','左'],['right','右'],['top','上'],['bottom','下']] as const
function preset() {
  const choice=printMargins[margin.value as keyof typeof printMargins]
  if (choice) Object.assign(data,choice)
  margin.value=''
}
const preview=computed(()=>{
  const area=range.value.trim() ? parseArea(range.value) : undefined
  if (!area && range.value.trim()) return {error:'请输入有效的单元格区域，例如 A1:F20。'}
  if (data.numbers && data.bottom<6) return {error:'显示页码时，下边距至少需要 6 毫米。'}
  try {
    const options=printOptions({...data,area})
    return {plan:planPrint(props.sheet,props.widths,props.heights,options)}
  } catch (e) { return {error:(e as Error).message} }
})
const current=ref(0)
const frame=ref<HTMLElement>()
const size=ref({width:350,height:460})
const zoom=computed(()=>{
  const page=preview.value.plan?.size
  if (!page) return 1
  return Math.max(.05,Math.min((size.value.width-32)/page.width,(size.value.height-32)/page.height)*25.4/96)
})
watch(preview,()=>current.value=0)
const observer=new ResizeObserver(entries=>size.value=entries[0].contentRect)
onMounted(()=>observer.observe(frame.value!))
onUnmounted(()=>observer.disconnect())
</script>
<template>
  <DeskDialog title="页面设置与打印预览" :width="854" submit="确定" :disabled="!preview.plan" @close="emit('close')"
    @submit="preview.plan && emit('save',preview.plan.p)">
    <div class="print-layout">
      <div class="print-controls">
        <label>打印区域
          <input v-model="range" placeholder="工作表已用区域" aria-label="打印区域" spellcheck="false" />
        </label>
        <div class="line">
          <button type="button" class="action" @click="range=areaLabel(selection)">使用当前选区</button>
          <button type="button" class="action" :disabled="!range" @click="range=''">清除区域</button>
        </div>
        <div class="pair">
          <label>纸张大小<select v-model="data.paper"><option v-for="name of papers" :key="name">{{ name }}</option></select></label>
          <label>纸张方向<select v-model="data.landscape">
            <option :value="false">纵向</option><option :value="true">横向</option>
          </select></label>
        </div>
        <label>缩放方式<select v-model="data.fit">
          <option value="width">将所有列调整为一页宽</option>
          <option value="page">将整个区域调整为一页</option>
        </select></label>
        <div class="line">
          <label class="grow">页边距（毫米）</label>
          <select v-model="margin" aria-label="页边距预设" @change="preset">
            <option value="" disabled>预设</option>
            <option v-for="(_,name) of printMargins" :key="name">{{ name }}</option>
          </select>
        </div>
        <div class="pair">
          <label v-for="[id,label] of sides" :key="id" class="line">{{ label }}
            <input v-model.number="data[id]" :aria-label="label+'边距（毫米）'" type="number" min="0" max="100" step=".01" required />
          </label>
        </div>
        <label class="line">重复顶部标题行数
          <input v-model.number="data.repeat" type="number" min="0" max="100" step="1" required />
        </label>
        <div class="line toggles">
          <label class="line"><input v-model="data.grid" type="checkbox" />打印网格线</label>
          <label class="line"><input v-model="data.center" type="checkbox" />水平居中</label>
          <label class="line"><input v-model="data.numbers" type="checkbox" />页码</label>
        </div>
      </div>
      <div class="print-preview">
        <div ref="frame" class="frame" aria-label="打印预览">
          <PrintPage v-if="preview.plan" :plan="preview.plan" :index="current" :sheet="sheet" :calc="calc" :rules="rules" :style="{zoom}" />
          <p v-else class="warn" role="alert">{{ preview.error }}</p>
        </div>
        <div v-if="preview.plan" class="line pager">
          <button type="button" class="icon-btn" :disabled="current===0" aria-label="上一页" @click="current--"><ChevronLeft /></button>
          <span aria-live="polite">第 {{ current+1 }} / {{ preview.plan.pages.length }} 页</span>
          <button type="button" class="icon-btn" :disabled="current>=preview.plan.pages.length-1" aria-label="下一页" @click="current++"><ChevronRight /></button>
          <span>{{ Math.round(preview.plan.scale*100) }}%</span>
        </div>
      </div>
    </div>
  </DeskDialog>
</template>
<style scoped>
.print-layout { display:grid; grid-template-columns:minmax(260px,300px) minmax(0,1fr); gap:20px }
.print-controls,.print-preview { display:flex; flex-direction:column; gap:10px; min-width:0 }
.pair { display:grid; gap:10px; grid-template-columns:repeat(2,minmax(0,1fr)) }
.print-controls label:not(.line) { display:flex; flex-direction:column; gap:4px; min-width:0 }
.print-controls label:not(.line) :is(input,select) { width:100%; min-width:0 }
.print-controls .line { flex-flow:row; align-items:center; gap:6px; white-space:nowrap }
.print-controls .toggles { flex-wrap:wrap; gap:10px }
.print-controls .line input[type=number] { flex:1; min-width:0 }
.print-controls .line select { width:auto }
.print-preview { min-height:340px }
.frame { flex:1; display:grid; place-items:center; contain:size; overflow:hidden; background:#e8edf3; border-radius:6px }
.frame .print-page { box-shadow:0 3px 17px #1f304629 }
.frame .warn { padding:10px }
.pager { justify-content:center; color:var(--muted); font-variant-numeric:tabular-nums; font-size:12px }
@media (max-width:650px) {
  .print-layout { grid-template-columns:1fr }
}
</style>
