<script setup lang="ts">
import { computed } from 'vue'
import { bodyParts, type Idea } from './library'

const { item } = defineProps<{ item: Idea }>()
defineEmits<{ tag: [value: string] }>()
const parts = computed(() => bodyParts(item))
const extra = computed(() => item.tags.filter(t => !parts.value.some(p => p.tag === t)))
</script>

<template>
  <p v-if="item.body" class="memo-body" :class="{ mono: item.kind === '代码' }">
    <template v-for="(p, i) in parts" :key="i">
      <button v-if="p.tag && !item.deleted && !item.archived" type="button" class="mention"
        @click.stop="$emit('tag', p.tag)">{{ p.text }}</button>
      <template v-else>{{ p.text }}</template>
    </template>
  </p>
  <div v-if="extra.length" class="line wrap tag-list">
    <button v-for="tag in extra" :key="tag" type="button" class="mention cut" :disabled="item.deleted || item.archived"
      @click.stop="$emit('tag', tag)">#{{ tag }}</button>
  </div>
</template>

<style scoped>
.memo-body { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.8 }
.memo-body.mono { font-size: 13px; color: var(--ink); padding: 10px 13px; border-radius: 10px; background: var(--chrome) }
.tag-list { gap: 6px }
.mention { color: var(--blue); border-radius: 6px; background: var(--tint); font-size: .9em; padding: 1px 6px; line-height: 1.6; max-width: 100%; vertical-align: baseline }
.mention:hover:enabled { background: color-mix(in srgb, var(--blue) 20%, transparent) }
</style>
