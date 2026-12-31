<script setup lang="ts">
import { computed,reactive,ref } from 'vue'
import type { Editor } from '@tiptap/core'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { namedSizes } from '../../packages/office/fontSizes'

const props=defineProps<{editor:Editor;size:number;fonts:string[]}>()
const emit=defineEmits<{close:[]}>()
const ed=props.editor
const style=ed.getAttributes('textStyle')
const choices=[['bold','加粗'],['italic','倾斜'],['underline','下划线'],['strike','删除线']] as const
const initial={
  family:String(style.fontFamily || ''), size:props.size, color:String(style.color || ''),
  highlight:String(ed.getAttributes('highlight').color || (ed.isActive('highlight') ? '#ffea88' : '')),
  script:ed.isActive('superscript') ? 'superscript' : ed.isActive('subscript') ? 'subscript' : '',
  marks:Object.fromEntries(choices.map(([id])=>[id,ed.isActive(id)])),
}
const data=reactive({...initial,marks:{...initial.marks}})
const preset=ref('')
const preview=computed(()=>({
  fontFamily:data.family || 'Microsoft YaHei',fontSize:Math.min(data.size,56)+'pt',
  fontWeight:data.marks.bold ? 700 : 400, fontStyle:data.marks.italic ? 'italic' : 'normal',
  textDecoration:[data.marks.underline && 'underline',data.marks.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
  backgroundColor:data.highlight,color:data.color || '#202538',
  verticalAlign:data.script==='superscript' ? 'super' : data.script==='subscript' ? 'sub' : 'baseline',
}))
function save() {
  const chain=ed.chain()
  if (data.size!==initial.size) chain.setFontSize(data.size+'pt')
  if (data.family!==initial.family) data.family ? chain.setFontFamily(data.family) : chain.unsetFontFamily()
  if (data.color!==initial.color) data.color ? chain.setColor(data.color) : chain.unsetColor()
  if (data.highlight!==initial.highlight) data.highlight ? chain.setHighlight({color:data.highlight}) : chain.unsetHighlight()
  if (data.script!==initial.script) {
    chain.unsetMark('superscript').unsetMark('subscript')
    if (data.script) chain.setMark(data.script)
  }
  for (const [mark] of choices)
    if (data.marks[mark]!==initial.marks[mark]) data.marks[mark] ? chain.setMark(mark) : chain.unsetMark(mark)
  chain.run()
  emit('close')
}
</script>
<template>
  <DeskDialog title="字体" :width="480" submit="确定" @submit="save" @close="emit('close')">
    <div class="word-fields">
      <label>字体
        <select v-model="data.family" aria-label="字体名称">
          <option value="">默认字体</option>
          <option v-if="initial.family && !fonts.includes(initial.family)">{{ initial.family }}</option>
          <option v-for="font in fonts" :key="font" :style="{fontFamily:font}">{{ font }}</option>
        </select>
      </label>
      <label>字号（磅）<input v-model.number="data.size" autofocus type="number" min="1" max="200" step="0.5" required /></label>
      <label>中文字号
        <select v-model="preset" @change="data.size=Number(preset);preset=''">
          <option disabled value="">选择字号</option>
          <option v-for="(n,name) in namedSizes" :key="name" :value="n">{{ name }} · {{ n }} 磅</option>
        </select>
      </label>
      <label>位置
        <select v-model="data.script">
          <option value="">标准</option><option value="superscript">上标</option><option value="subscript">下标</option>
        </select>
      </label>
    </div>
    <div class="line options">
      <label v-for="[mark,name] in choices" :key="mark" class="line"><input v-model="data.marks[mark]" type="checkbox" />{{ name }}</label>
    </div>
    <div class="line options">
      <label class="line">字体颜色<input type="color" :value="data.color || '#202538'" @input="data.color=($event.target as HTMLInputElement).value" /></label>
      <button type="button" class="action" @click="data.color=''">自动</button>
      <label class="line">突出显示<input type="color" :value="data.highlight || '#ffea88'" @input="data.highlight=($event.target as HTMLInputElement).value" /></label>
      <button type="button" class="action" @click="data.highlight=''">无</button>
    </div>
    <div class="sample"><div>— <span :style="preview">文字示例 Aa 123</span> —</div></div>
  </DeskDialog>
</template>
<style scoped>
.options { gap:14px; flex-wrap:wrap }
.options input[type=color] { width:32px; height:28px; padding:2px; cursor:pointer }
.sample { min-height:92px; display:grid; place-items:center; border:1px solid var(--border); border-radius:8px; background:white; text-align:center; overflow:auto; white-space:nowrap; max-width:100%; color:var(--muted) }
</style>
