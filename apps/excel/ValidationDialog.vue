<script setup lang="ts">
import { computed, ref } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { itemList,ruleError,type Rule } from './validation'
const { initial,range } = defineProps<{initial?:Rule;range:string}>()
const emit = defineEmits<{close:[];save:[rule?:Rule]}>()
const type = ref<Rule['type']>(initial?.type ?? 'list')
const entries = ref(initial?.type==='list' ? initial.items.join('\n') : '')
const min = ref(initial && initial.type!=='list' ? initial.min : 0)
const max = ref(initial && initial.type!=='list' ? initial.max : 100)
const allowBlank = ref(initial?.allowBlank ?? true)
const rule = computed<Rule>(()=>type.value==='list' ? {type:'list',items:itemList(entries.value),allowBlank:allowBlank.value} :
  {type:type.value,min:min.value,max:max.value,allowBlank:allowBlank.value})
const error = computed(()=>ruleError(rule.value))
</script>
<template>
  <DeskDialog title="数据验证" :width="410" submit="确定" :disabled="!!error" @close="emit('close')" @submit="emit('save',rule)">
    <div class="line"><span class="grow">应用到</span><b>{{ range }}</b></div>
    <label>允许
      <select v-model="type" aria-label="允许的值">
        <option value="list">下拉列表</option>
        <option value="whole">整数</option>
        <option value="decimal">小数</option>
        <option value="textLength">文本长度</option>
      </select>
    </label>
    <label v-if="type==='list'">列表选项
      <textarea v-model="entries" rows="5" autofocus placeholder="每行一个选项，也可以用逗号分隔"></textarea>
    </label>
    <div v-else class="bounds">
      <label>最小值<input v-model.number="min" type="number" :step="type==='decimal'?'any':1" required /></label>
      <label>最大值<input v-model.number="max" type="number" :step="type==='decimal'?'any':1" required /></label>
    </div>
    <label class="line"><input type="checkbox" v-model="allowBlank" />允许空白</label>
    <p v-if="error && (type!=='list' || entries.trim())" role="alert">{{ error }}</p>
    <template #footer>
      <button type="button" class="action" @click="emit('save')">清除验证</button>
    </template>
  </DeskDialog>
</template>
<style scoped>
.bounds { display:grid; grid-template-columns:1fr 1fr; gap:10px }
.bounds label { min-width:0 }
p { color:var(--danger); margin:0 }
</style>
