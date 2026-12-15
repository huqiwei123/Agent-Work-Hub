<script setup lang="ts">
import type { AppInfo, UninstallOptions } from '../../packages/shared/model'

defineProps<{ builtin: boolean; removing?: AppInfo }>()
const options = defineModel<UninstallOptions>({ required: true })
</script>

<template>
  <div class="retention">
    <p v-if="removing">
      {{ removing.enabled ? '将同时卸载应用并撤销授权。' : '' }}重新使用时需再次上传应用。
    </p>
    <p v-else>卸载将关闭应用并撤销授权。{{ builtin ? '内置应用文件由工作台保留。' : '' }}</p>
    <label v-if="!builtin && !removing">
      <input type="checkbox" :checked="!options.removeFiles"
        @change="options = { ...options, removeFiles: !options.removeFiles }" />
      保留应用文件
    </label>
    <label>
      <input type="checkbox" :checked="!options.removeData"
        @change="options = { ...options, removeData: !options.removeData }" />
      保留应用数据
    </label>
    <div v-if="removing" class="danger" role="alert">
      将永久删除当前工作空间中的应用文件夹{{ options.removeData ? '和应用数据' : '' }}。
      <code>.awh/apps/{{ removing.id }}/</code>
    </div>
    <div v-else-if="options.removeFiles || options.removeData" class="danger" role="alert">
      {{ options.removeFiles ? '应用文件夹将被删除，应用会从市场移除。' : '' }}
      {{ options.removeData ? '该应用在当前工作空间的数据将被删除。' : '' }}删除后无法恢复。
    </div>
  </div>
</template>

<style scoped>
.retention {
  display: grid;
  gap: 10px;
}
.retention code {
  display: block;
  margin-top: 4px;
  overflow-wrap: anywhere;
}
.retention label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.retention input {
  width: 16px;
  height: 16px;
  accent-color: var(--blue);
  margin: 0;
}
</style>
