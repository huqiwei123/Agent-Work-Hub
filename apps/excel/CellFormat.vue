<script setup lang="ts">
import { computed,ref } from 'vue'
import { AlignCenter,AlignLeft,AlignRight,Bold,Italic,Strikethrough,Underline } from 'lucide-vue-next'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { fonts,formats,formatStyle,previewValue,type BorderChoice } from './format'
import type { Cell,Format,Stroke,Value } from './grid'

const {cell,value} = defineProps<{cell?:Cell;value:Value}>()
const emit = defineEmits<{close:[];save:[attrs:Format,border?:BorderChoice]}>()
const tab = ref('数字')
const patch = ref<Format>({})
const sample = computed<Cell>(()=>({...cell,raw:cell?.raw ?? '',...patch.value}))
const code = computed(()=>sample.value.number ?? '')
const category = computed(()=>formats.find(([pattern])=>pattern===code.value)?.[1] ?? '自定义')
const stroke = ref<Stroke>({style:'thin',color:'#1e293b'})
const border = ref<BorderChoice['mode']>()
const buttons = [['bold','加粗',Bold],['italic','斜体',Italic],['underline','下划线',Underline],['strike','删除线',Strikethrough]] as const
const aligns = [['left','左对齐',AlignLeft],['center','居中',AlignCenter],['right','右对齐',AlignRight]] as const
const preview = computed(()=>{
  try { return {text:previewValue(code.value,value),invalid:false} }
  catch { return {text:'数字格式无效',invalid:true} }
})
const frame = computed(()=>{
  const style = formatStyle(sample.value)
  const color = stroke.value.color
  const weight = stroke.value.style==='thin' ? 1 : 2
  const line = weight+'px solid '+color
  if (border.value) {
    style.border = ['outside','all'].includes(border.value) ? line : 'none'
    if (border.value==='bottom') style.borderBottom = line
  }
  return {...style,fontSize:Math.min(25,sample.value.size ?? 11)+'pt'}
})
function submit() {
  emit('save',{...patch.value},border.value ? {mode:border.value,stroke:{...stroke.value}} : undefined)
}
</script>

<template>
  <DeskDialog title="设置单元格格式" :width="490" submit="确定" :disabled="preview.invalid" @submit="submit" @close="emit('close')">
    <GlassTrack class="format-tabs" aria-label="格式类别">
      <button v-for="t of ['数字','对齐','字体','边框','填充']" :key="t" type="button" :aria-pressed="tab===t" @click="tab=t">{{ t }}</button>
    </GlassTrack>
    <div class="format-sample"><div :style="frame" :class="{warn:preview.invalid}">{{ preview.text }}</div></div>
    <div class="format-fields stack">
      <template v-if="tab==='数字'">
        <label>分类<select :value="category" @change="patch.number=formats.find(f=>f[1]===($event.target as HTMLSelectElement).value)?.[0] ?? code">
          <option v-for="[,label] in formats" :key="label">{{ label }}</option>
          <option>自定义</option>
        </select></label>
        <label>格式代码<input :value="code" maxlength="130" placeholder="常规" @input="patch.number=($event.target as HTMLInputElement).value" /></label>
        <div class="format-options">
          <button v-for="s of ['0.00','#,##0','0%','yyyy年m月d日','hh:mm:ss']" :key="s" type="button" @click="patch.number=s">{{ s }}</button>
        </div>
      </template>
      <template v-else-if="tab==='对齐'">
        <div class="format-options">
          <button type="button" :aria-pressed="!sample.align" @click="patch.align=undefined">常规</button>
          <button v-for="[key,name,icon] in aligns" :key="key" type="button" :aria-pressed="sample.align===key" @click="patch.align=key"><component :is="icon" />{{ name }}</button>
        </div>
        <label>垂直对齐<select :value="sample.vertical || 'middle'" @change="patch.vertical=($event.target as HTMLSelectElement).value as Format['vertical']">
          <option value="top">顶端对齐</option><option value="middle">垂直居中</option><option value="bottom">底端对齐</option>
        </select></label>
        <label class="line"><input type="checkbox" :checked="sample.wrap" @change="patch.wrap=!sample.wrap" />自动换行</label>
      </template>
      <template v-else-if="tab==='字体'">
        <div class="line">
          <label class="grow">字体<select :value="sample.font||'Calibri'" @change="patch.font=($event.target as HTMLSelectElement).value">
            <option v-for="font in fonts" :key="font">{{ font }}</option></select>
          </label>
          <label>字号<input type="number" :value="sample.size||11" min="6" max="200" step="0.5" required @input="patch.size=Number(($event.target as HTMLInputElement).value)" /></label>
        </div>
        <div class="format-options">
          <button v-for="[key,name,icon] in buttons" :key="key" type="button" :aria-pressed="!!sample[key]" @click="patch[key]=!sample[key]"><component :is="icon"/>{{ name }}</button>
        </div>
        <label class="line">文字颜色<input type="color" :value="sample.color||'#1e293b'" @input="patch.color=($event.target as HTMLInputElement).value" /></label>
      </template>
      <template v-else-if="tab==='边框'">
        <label>线型<select v-model="stroke.style">
          <option value="thin">细线</option><option value="medium">中等</option><option value="thick">粗线</option>
          <option value="double">双线</option><option value="dotted">点线</option><option value="dashed">虚线</option>
        </select></label>
        <label class="line">线条颜色<input v-model="stroke.color" type="color" /></label>
        <div class="format-options">
          <button v-for="(name,key) in {none:'无边框',outside:'外侧框线',all:'所有框线',bottom:'下框线'}" :key="key"
            type="button" :aria-pressed="border===key" @click="border=key">{{ name }}</button>
        </div>
      </template>
      <template v-else>
        <div class="format-options">
          <button type="button" @click="patch.fill=undefined">无填充</button>
          <button v-for="color in ['#fff0bf','#ffd5cf','#d0e8fd','#cdf2e2','#d9d5f4','#e4ebef']" :key="color" type="button"
            :style="{background:color}" :aria-pressed="sample.fill===color" :aria-label="'填充 '+color" @click="patch.fill=color"></button>
        </div>
        <label class="line">自定义颜色<input type="color" :value="sample.fill || '#ffffff'" @input="patch.fill=($event.target as HTMLInputElement).value" /></label>
      </template>
    </div>
  </DeskDialog>
</template>

<style scoped>
.format-tabs { overflow-x:auto; padding:2px }
.format-tabs button { flex:1; min-height:36px; white-space:nowrap; padding:4px 12px }
.format-sample { background:var(--ground); padding:12px; border-radius:10px; color:var(--ink) }
.format-sample > div { height:62px; display:grid; align-items:center; padding:6px 12px; overflow:hidden; text-overflow:ellipsis }
.format-fields { min-height:210px }
.format-fields input[type=number] { width:100px }
.format-fields input[type=color] { height:32px; width:60px; padding:2px }
.format-options { display:flex; align-items:center; flex-wrap:wrap; gap:5px }
.format-options button { min-height:34px; display:flex; align-items:center; gap:4px; padding:5px 9px; min-width:30px; border-radius:8px; background:var(--ground) }
.format-options button:hover { background:var(--soft) }
.format-options button[aria-pressed=true] { box-shadow:inset 0 0 0 1px var(--blue); background:var(--tint); color:var(--blue) }
</style>
