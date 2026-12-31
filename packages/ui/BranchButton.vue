<script setup lang="ts">
import { GitBranch, X } from 'lucide-vue-next'
defineProps<{ inherited?: number; iconOnly?: boolean }>()
</script>

<template>
  <button type="button" class="branch-button" :class="{ temporary: inherited != null, 'icon-only': iconOnly }"
    :aria-label="inherited == null ? '临时分支' : '关闭临时分支'"
    :title="inherited == null ? '从当前对话开启临时分支，不保存到历史' : '关闭临时分支，丢弃分支消息并返回原对话'">
    <GitBranch :size="16" />
    <span v-if="!iconOnly">临时分支</span>
    <X v-if="inherited != null && !iconOnly" :size="14" />
  </button>
</template>

<style scoped>
.branch-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  min-height: 28px;
  padding: 0 6px;
  border-radius: 8px;
  white-space: nowrap;
  font-size: 13px;
  color: var(--secondary);
}
.branch-button:hover, .branch-button.temporary {
  color: var(--blue);
  background: var(--tint);
}
.branch-button.icon-only { min-height: 0; padding: 0 }
.branch-button:disabled { opacity: .45 }
</style>
