<script setup lang="ts">
import { computed,ref } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { intersects,type Rect } from './grid'
import { clearConditions,comparisons,paints,rangeLabel,type StyleRule } from './conditional'

const {area,rules}=defineProps<{area:Rect;rules:StyleRule[]}>()
const emit=defineEmits<{close:[];save:[rules:StyleRule[]]}>()
const managing=ref(false)
const existing=ref([...rules])
const kind=ref<StyleRule['kind']>('greaterThan')
const fill=ref(paints[0].fill)
const color=ref(paints[0].color)
const bar=ref('#3677cc')
const low=ref('#e4f4e8')
const high=ref('#5dbc85')
const first=ref(0), last=ref(100)
const threshold=computed(()=>!['duplicateValues','dataBar','colorScale'].includes(kind.value))
const invalid=computed(()=>!managing.value && (existing.value.length>=128 || kind.value==='between' && first.value>last.value))
const colors=computed(()=>kind.value==='colorScale' ? {fill:low.value,color:high.value} :
  kind.value==='dataBar' ? {fill:'#ffffff',color:bar.value} : {fill:fill.value,color:color.value})
const next=computed<StyleRule>(()=>({
  kind:kind.value,area:{...area},...colors.value,
  first:threshold.value ? first.value : undefined,last:kind.value==='between' ? last.value : undefined,
}))
function example(rule:StyleRule) {
  const {color,fill,kind}=rule
  if (kind==='dataBar') return {background:'linear-gradient(90deg,'+color+'65 65%,transparent 65%)'}
  if (kind==='colorScale') return {background:'linear-gradient(90deg,'+fill+','+color+')'}
  return {backgroundColor:fill,color}
}
function label(rule:StyleRule) {
  return [comparisons[rule.kind],rule.first,rule.kind==='between' ? '和 '+rule.last : undefined].filter(v=>v!=null).join(' ')
}
function submit() {
  emit('save',managing.value ? existing.value : [next.value,...existing.value])
}
</script>
<template>
  <DeskDialog title="条件格式" :width="450" :submit="managing ? '保存' : '应用'" :disabled="invalid" @close="emit('close')" @submit="submit">
    <div class="line">
      <GlassTrack aria-label="条件格式">
        <button type="button" :aria-pressed="!managing" @click="managing=false">新建规则</button>
        <button type="button" :aria-pressed="managing" @click="managing=true">管理规则</button>
      </GlassTrack>
      <span class="grow"></span><small>{{ rangeLabel(area) }}</small>
    </div>
    <div v-if="managing" class="rule-list">
      <div v-for="(r,i) of existing" :key="i" class="line">
        <b class="example" :style="example(r)">123</b>
        <span class="grow cut">{{ label(r) }}</span><small>{{ rangeLabel(r.area) }}</small>
        <button type="button" title="删除规则" class="icon-btn" @click="existing.splice(i,1)"><Trash2 /></button>
      </div>
      <p v-if="!existing.length">当前工作表没有条件格式。</p>
    </div>
    <template v-else>
      <label>规则<select v-model="kind" aria-label="条件格式规则">
        <option v-for="(name,key) of comparisons" :key="key" :value="key">{{ name }}</option>
      </select></label>
      <div v-if="threshold" class="line">
        <label class="grow">{{ kind==='between' ? '最小值' : '比较值' }}<input v-model.number="first" type="number" step="any" required /></label>
        <label class="grow" v-if="kind==='between'">最大值<input v-model.number="last" type="number" step="any" :min="first" required /></label>
      </div>
      <div v-if="kind==='dataBar'" class="line colors">
        <label class="line">颜色<input v-model="bar" type="color" /></label>
      </div>
      <div v-else-if="kind==='colorScale'" class="line colors">
        <label class="line">最低值<input v-model="low" type="color" /></label>
        <label class="line">最高值<input v-model="high" type="color" /></label>
      </div>
      <div v-else class="line colors">
        <button v-for="p of paints" :key="p.name" :title="p.name" type="button" class="example"
          :style="{color:p.color,background:p.fill}" :aria-pressed="fill===p.fill && color===p.color" @click="fill=p.fill;color=p.color">Aa</button>
        <label class="line">底色<input v-model="fill" type="color" /></label>
        <label class="line">文字<input v-model="color" type="color" /></label>
      </div>
      <div class="example preview" :style="example(next)">123.45</div>
      <p v-if="existing.length>=128" role="alert">请先删除不再使用的规则。</p>
    </template>
    <template #footer>
      <button type="button" class="action" :disabled="!existing.some(r=>intersects(area,r.area))"
        @click="existing=clearConditions(existing,area);managing=true">清除选区规则</button>
    </template>
  </DeskDialog>
</template>
<style scoped>
.example { min-width:32px; height:28px; padding-inline:6px; border-radius:4px; display:grid; place-items:center }
button.example[aria-pressed=true] { outline:2px solid var(--blue); outline-offset:2px }
.colors { flex-wrap:wrap; gap:9px }
.colors input { cursor:pointer; width:30px; height:28px; padding:2px }
.rule-list { overflow:auto; max-height:40vh }
.rule-list .line { padding-block:5px }
.preview { border:1px solid var(--border); height:40px; font-variant-numeric:tabular-nums }
</style>
