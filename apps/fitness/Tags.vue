<script setup lang="ts">
import { ref } from 'vue'
import { Check, GripVertical, Pencil, Plus, Trash2, X } from 'lucide-vue-next'
import { confirmAction, notify } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import { changeTag, move, parts, type Fitness, type Kind } from './fitness'

const { data, kind } = defineProps<{ data: Fitness; kind: Kind }>()
defineEmits<{ close: [] }>()
const old = ref('')
const name = ref('')
const dragging = ref('')
const over = ref('')

function edit(tag = '') {
  old.value = name.value = tag
}

function save() {
  const value = name.value.trim()
  if (!value) return
  if (old.value !== value && !changeTag(data, kind, old.value, value)) return notify('标签已存在', true)
  edit()
}

async function remove(tag: string) {
  if (await confirmAction('删除标签「' + tag + '」？', '保留关联的动作和视频。')) {
    changeTag(data, kind, tag, '')
    if (old.value === tag) edit()
  }
}
</script>

<template>
  <DeskDialog title="管理标签" @close="$emit('close')" @submit="save">
    <div class="line">
      <input v-model="name" class="grow" autofocus maxlength="32" :placeholder="old ? '标签名称' : '新标签名称'" />
      <button v-if="old" class="icon-btn" type="button" aria-label="取消重命名" @click="edit()"><X /></button>
      <button class="action solid" :disabled="!name.trim()"><Check v-if="old" /><Plus v-else />{{ old ? '保存' : '新增' }}</button>
    </div>
    <div class="scroll">
      <div v-for="tag in data.tags[kind]" :key="tag" class="line tag-row" draggable="true"
        :class="{ over: over === tag && dragging !== tag }" @dragstart="dragging = tag"
        @dragover.prevent="over = tag" @drop.prevent="move(data.tags[kind], dragging, tag)" @dragend="dragging = over = ''">
        <GripVertical /><span class="grow cut">{{ tag }}</span>
        <small v-if="kind === 'action' && parts.includes(tag)">身体部位</small>
        <template v-else>
          <button type="button" class="icon-btn" :aria-label="'重命名标签 ' + tag" @click="edit(tag)"><Pencil /></button>
          <button type="button" class="icon-btn warn" :aria-label="'删除标签 ' + tag" @click="remove(tag)"><Trash2 /></button>
        </template>
      </div>
    </div>
    <template #footer><span class="grow" /><button type="button" class="action" @click="$emit('close')">完成</button></template>
  </DeskDialog>
</template>

<style scoped>
.tag-row { min-height: 43px; cursor: grab; padding: 0 6px; border-bottom: 1px solid var(--hair) }
.tag-row > svg, small { color: var(--muted) }
</style>
