<script setup lang="ts">
import type { Item } from '../shared/model'
import I from './Icon.vue'
defineProps<{ item: Item; category?: string; detail?: boolean }>()
defineEmits(['toggle', 'edit'])
</script>
<template>
  <div class="trow" :class="{ done: item.done }">
    <button class="box" :aria-label="item.done ? '标为未完成' : '完成任务'" @click="$emit('toggle')">
      <I v-if="item.done" name="check" :size="13" />
    </button>
    <button class="label cut" :title="item.title" @click="$emit('edit')">{{ item.title }}</button>
    <div class="sp"></div>
    <div v-if="category" class="tag cut">{{ category }}</div>
    <div class="sm" style="margin-left: 5px"><I name="clock" :size="14" />{{ item.time || '全天' }}{{ item.end ? '–' + item.end : '' }}</div>
    <button v-if="detail" class="muted" aria-label="编辑任务" @click="$emit('edit')">
      <I name="more" :size="17" />
    </button>
  </div>
</template>

<style scoped>
.tag {
  max-width: 28%;
  background: #e9f1ff;
  color: #386cd7;
}
</style>
