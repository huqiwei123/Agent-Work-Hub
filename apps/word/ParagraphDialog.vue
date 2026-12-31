<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import type { ParagraphFormat } from './format'

const { initial } = defineProps<{initial:ParagraphFormat}>()
const emit = defineEmits<{ close:[]; save:[value:ParagraphFormat] }>()
const data = reactive({...initial})
const rule = ref(initial.linePoints ? initial.atLeast ? '最小值' : '固定值' : '多倍行距')
const linePoints = ref(initial.linePoints ?? 20)
const kind = ref(data.firstLine < 0 ? '悬挂缩进' : data.firstLine ? '首行缩进' : '无')
const amount = ref(Math.abs(data.firstLine) || 2)
const first = computed(()=>kind.value==='无' ? 0 : (kind.value==='悬挂缩进' ? -1 : 1)*amount.value)
const line = computed(()=>({
  marginLeft:Math.max(data.indent,-first.value*12)/2+'px',marginRight:data.rightIndent/2+'px',
  textIndent:first.value+'em',marginBlock:data.before/2+'px '+data.after/2+'px',
  lineHeight:rule.value==='多倍行距' ? data.lineSpacing : Math.max(rule.value==='最小值' ? 14 : 1,linePoints.value)+'px',
  textAlign:data.textAlign as 'left'|'right'|'center'|'justify',
}))
function save() {
  emit('save',{...data,firstLine:first.value,indent:Math.max(data.indent,-first.value*12),
    linePoints:rule.value==='多倍行距' ? null : linePoints.value,atLeast:rule.value==='最小值'})
}
</script>
<template>
  <DeskDialog title="段落" :width="472" submit="确定" @close="emit('close')" @submit="save">
    <div class="word-fields">
      <label>对齐方式<select v-model="data.textAlign">
        <option value="left">左对齐</option><option value="center">居中</option>
        <option value="right">右对齐</option><option value="justify">两端对齐</option>
      </select></label>
      <label>行距类型<select v-model="rule"><option>多倍行距</option><option>固定值</option><option>最小值</option></select></label>
      <label v-if="rule==='多倍行距'">行距（倍）<input v-model.number="data.lineSpacing" type="number" min="0.5" max="10" step="0.01" required /></label>
      <label v-else>行距（磅）<input v-model.number="linePoints" type="number" min="1" max="720" step="0.05" required /></label>
      <div class="stack">
        <label class="line"><input v-model="data.keepNext" type="checkbox" />与下段同页</label>
        <label class="line"><input v-model="data.keepLines" type="checkbox" />段中不分页</label>
      </div>
      <label>左缩进（磅）<input v-model.number="data.indent" type="number" min="0" max="288" step="0.1" required /></label>
      <label>右缩进（磅）<input v-model.number="data.rightIndent" type="number" min="0" max="288" step="0.1" required /></label>
      <label>特殊格式<select v-model="kind"><option>无</option><option>首行缩进</option><option>悬挂缩进</option></select></label>
      <label>缩进量（字符）<input v-model.number="amount" :disabled="kind==='无'" type="number" min="0" max="20" step="0.1" required /></label>
      <label>段前（磅）<input v-model.number="data.before" type="number" min="0" max="360" step="0.1" required /></label>
      <label>段后（磅）<input v-model.number="data.after" type="number" min="0" max="360" step="0.1" required /></label>
    </div>
    <div class="paragraph-preview" aria-label="段落预览">
      <div></div>
      <p :style="line">清晨，阳光透过窗户落在书桌上。摊开笔记本，写下今天的第一行字。</p>
      <div></div>
    </div>
  </DeskDialog>
</template>
