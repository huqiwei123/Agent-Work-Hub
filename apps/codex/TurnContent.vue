<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, FilePenLine, SquareTerminal, Wrench } from 'lucide-vue-next'
import type { Item } from '../../packages/shared/codex'
import Message from './Message.vue'

const props = defineProps<{ items: Item[]; completed?: number }>()
const more = ref(false)
const blocks = computed(() => {
  const result: { kind: Item['kind']; items: Item[] }[] = []
  for (const item of props.items) {
    const last = result.at(-1)
    if (last?.kind === item.kind && (item.kind === 'command' || item.kind === 'file' || item.kind === 'tool'))
      last.items.push(item)
    else result.push({ kind: item.kind, items: [item] })
  }
  return result
})
const files = computed(() => props.items.flatMap(i => i.changes || []))
const time = computed(() => props.completed ? new Date(props.completed * 1000).toLocaleTimeString('zh-CN',
  { hour: '2-digit', minute: '2-digit', hour12: false }) : '')
</script>
<template>
  <template v-for="(block, index) in blocks" :key="block.items[0].id + index">
    <Message v-if="block.kind === 'user' || block.kind === 'reply'" :item="block.items[0]"
      :time="index === blocks.length - 1 ? time : ''" :last="index === blocks.length - 1" />
    <details v-else class="steps">
      <summary>
        <SquareTerminal v-if="block.kind === 'command'" /><FilePenLine v-else-if="block.kind === 'file'" /><Wrench v-else />
        <span v-if="block.kind === 'command'">{{ block.items.some(i => i.status === 'inProgress') ? '正在运行命令' : '已运行' + block.items.length + ' 条命令' }}</span>
        <span v-else-if="block.kind === 'file'">编辑了 {{ block.items.flatMap(i => i.changes ?? []).length }} 个文件</span>
        <span v-else>{{ block.items.length === 1 ? block.items[0].text : '使用了 ' + block.items.length + ' 次工具' }}</span>
        <ChevronRight class="show-step" />
      </summary>
      <Message v-for="item in block.items" :key="item.id" :item="item" />
    </details>
  </template>
  <section v-if="files.length" class="file-changes">
    <details v-for="(f, i) in more ? files : files.slice(0, 3)" :key="i">
      <summary><span>{{ f.path }}</span><b>+{{ f.added }}</b><em>-{{ f.removed }}</em></summary>
      <pre>{{ f.diff || '未提供差异' }}</pre>
    </details>
    <button v-if="files.length > 3" @click="more = !more">{{ more ? '收起' : '再显示 ' + (files.length - 3) + ' 个文件' }} <ChevronRight /></button>
  </section>
</template>
