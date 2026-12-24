<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { AppInfo } from '../../packages/shared/model'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
import { call, useHub } from './store'

const props = defineProps<{ app: AppInfo }>()
const busy = defineModel<boolean>('busy', { required: true })
const s = useHub()
const values = ref<Record<string, any>>()
async function sync(save = false) {
  busy.value = true
  try {
    values.value = await call('localOptions', props.app.id, props.app.hash, save ? { ...values.value } : undefined)
    if (save) s.toast('配置已保存')
  } catch (e) {
    s.fail(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => sync())
</script>

<template>
  <form v-if="values" @submit.prevent="sync(true)">
    <template v-for="f in app.settings" :key="f.key">
      <DateTimeField v-if="f.type === 'date' || f.type === 'time'" class="setting"
        v-model="values[f.key]" :type="f.type" :label="f.label" required />
      <label v-else class="setting">
        <span>{{ f.label }}</span>
        <input v-if="f.type === 'switch'" type="checkbox" role="switch" v-model="values[f.key]" />
        <select v-else-if="f.type === 'select'" v-model="values[f.key]">
          <option v-for="option in f.options" :key="option">{{ option }}</option>
        </select>
        <input v-else-if="f.type === 'number'" type="number" step="any" required v-model.number="values[f.key]" />
        <input v-else :type="f.type" v-model="values[f.key]" maxlength="500" :required="f.type !== 'text'" />
      </label>
    </template>
    <button class="btn primary">保存</button>
  </form>
</template>
<style scoped>
.setting { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0 }
input:not([type=checkbox]), select { width: 45%; min-height: 34px; border-radius: 9px; background: var(--paper); color: inherit }
</style>
