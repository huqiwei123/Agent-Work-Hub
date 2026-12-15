<script setup lang="ts">
import I from '../../packages/ui/Icon.vue'
import { call } from './store'
</script>
<template>
  <div class="controls r">
    <button
      v-for="(id, j) in ['min', 'max', 'quit']"
      :key="id"
      :title="['最小化', '最大化或还原', '关闭'][j]"
      @click="call(id)"
    >
      <I :name="id === 'quit' ? 'close' : id" :size="16" />
    </button>
  </div>
</template>
