<script setup lang="ts">
import { computed,reactive } from 'vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { pageSize, papers, type Page } from './layout'

const {initial,field} = defineProps<{initial:Page;field?:'header'|'footer'}>()
const emit = defineEmits<{close:[];save:[value:Page]}>()
const data = reactive({...initial})
const size = computed(()=>pageSize(data))
const invalid = computed(()=>size.value.bodyWidth<100 || size.value.bodyHeight<100)
const sides = [['top','上'],['bottom','下'],['left','左'],['right','右']] as const
</script>
<template>
  <DeskDialog title="页面设置" submit="确定" :width="462" :disabled="invalid" @close="emit('close')" @submit="emit('save',{...data})">
    <div class="word-fields">
      <label>纸张大小<select v-model="data.paper"><option v-for="name of papers" :key="name">{{ name }}</option></select></label>
      <label>纸张方向<select v-model="data.landscape">
        <option :value="false">纵向</option><option :value="true">横向</option>
      </select></label>
      <label v-for="[key,label] in sides" :key="key">{{ label }}边距（毫米）
        <input v-model.number="data[key]" type="number" min="0" max="100" step="0.01" required />
      </label>
    </div>
    <p v-if="invalid" class="warn">页边距过大，请为正文留出更多空间。</p>
    <label>页眉<input v-model="data.header" :autofocus="field==='header'" maxlength="100" /></label>
    <label>页脚<input v-model="data.footer" :autofocus="field==='footer'" maxlength="100" /></label>
    <label class="line"><input v-model="data.pageNumbers" type="checkbox" />在页脚显示页码</label>
  </DeskDialog>
</template>
