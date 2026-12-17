<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PlanCategory } from '../../packages/shared/model'
import ConfirmDialog from './ConfirmDialog.vue'
import { useHub } from './store'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const name = ref('')
const confirm = ref<InstanceType<typeof ConfirmDialog>>()
const error = computed(() => {
  const value = name.value.trim()
  if (value === '未分类') return '请使用其他分类名称'
  if (s.planCategories.some(c => c.name === value)) return '该分类已存在'
})

async function save(categories: PlanCategory[]) {
  busy.value = true
  try {
    await s.saveSettings({ planCategories: categories })
    s.planCategories = categories
    return true
  } catch (error) {
    s.fail(error)
    return false
  } finally {
    busy.value = false
  }
}
async function add() {
  const value = name.value.trim()
  if (!value || error.value || busy.value) return
  const category = { id: crypto.randomUUID(), name: value }
  if (await save([...s.planCategories, category])) name.value = ''
}
async function remove(category: PlanCategory) {
  if (s.items.plan.some(t => t.tag === category.id) &&
      !await confirm.value!.ask('删除分类', '删除“' + category.name + '”后，相关任务将保留并移至未分类。')) return
  await save(s.planCategories.filter(c => c.id !== category.id))
}
</script>

<template>
  <h2 class="block">任务分类</h2>
  <form class="setting" @submit.prevent="add">
    <input v-model="name" class="sp" aria-label="分类名称" placeholder="分类名称" maxlength="30" />
    <button class="btn" :disabled="!name.trim() || !!error">新增分类</button>
  </form>
  <p v-if="error" role="alert">{{ error }}</p>
  <div v-for="c in s.planCategories" :key="c.id" class="setting">
    <span>{{ c.name }}</span>
    <button class="btn danger" :aria-label="'删除分类“' + c.name + '”'" @click="remove(c)">删除</button>
  </div>
  <ConfirmDialog ref="confirm" />
</template>
