<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, Copy } from 'lucide-vue-next'
import { rawNumber } from './transforms'
import { copyText } from '../../packages/sdk/desk'

const { value, name, path, depth } = defineProps<{ value: unknown; name: string; path: string; depth: number }>()
const open = ref(depth < 1)
const max = ref(100)
const compound = computed(() => value !== null && typeof value === 'object' && !rawNumber(value))
const entries = computed(() => compound.value ? Object.entries(value!) : [])
const array = computed(() => Array.isArray(value))
</script>
<template>
  <div class="level">
    <div class="line tight node">
      <button class="line tight" @click="open = !open">
        <ChevronRight v-if="compound" :class="{ unfolded: open }" />
        <span class="keyname">{{ name }}</span>
        <span v-if="compound" class="subtle">{{ array ? '[' : '{' }}{{ entries.length }}{{ array ? ']' : '}' }}</span>
        <span v-else :class="rawNumber(value) ? 'number' : typeof value">{{ JSON.stringify(value) }}</span>
      </button>
      <button class="icon-btn small" :title="'复制路径 ' + path" @click="copyText(path)"><Copy /></button>
    </div>
    <template v-if="open && compound">
      <JsonTree v-for="[k, v] in entries.slice(0, max)" :key="k" :value="v" :name="k" :depth="depth + 1"
        :path="path + (array ? '[' + k + ']' : /^[a-z_$][\w$]*$/i.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']')" />
      <button v-if="max < entries.length" class="accent" @click="max += 100">显示更多</button>
    </template>
  </div>
</template>
<style scoped>
.level .level { margin-left: 12px; padding-left: 12px; border-left: 1px solid var(--border) }
.node { width: max-content; min-height: 28px }
.node .icon-btn { opacity: 0 }
.node:hover .icon-btn, .node:focus-within .icon-btn { opacity: 1 }
.unfolded { transform: rotate(90deg) }
.keyname { color: light-dark(#7652bf, #b9a1f6) }
.string { color: var(--positive) }
.number { color: light-dark(#b96020, #f7b067) }
</style>
