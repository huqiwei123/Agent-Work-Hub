<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, Tag, X } from 'lucide-vue-next'

const props = defineProps<{ selected: string[]; names: string[] }>()
const emit = defineEmits<{ change: [tags: string[]] }>()
const input = ref<HTMLInputElement>()
const draft = ref('')
const name = computed(() => draft.value.trim().replace(/^#+/, '').trim())
const choices = computed(() => props.names.filter(tag =>
  !props.selected.includes(tag) && tag.toLowerCase().includes(name.value.toLowerCase())))
function add(value: string) {
  const tag = props.names.find(t => t.toLowerCase() === value.toLowerCase()) ?? value
  if (tag && !props.selected.includes(tag)) emit('change', [...props.selected, tag])
  draft.value = ''
  input.value?.focus()
}
</script>

<template>
  <button class="square" title="添加标签" :class="{ blue: selected.length }" popovertarget="note-tags">
    <Tag :size="17" />
  </button>
  <div id="note-tags" class="menu-panel tag-panel" popover @beforetoggle="draft = ''">
    <strong>文档标签</strong>
    <div v-if="selected.length" class="note-tags">
      <button v-for="tag in selected" :key="tag" class="r tag-chip" :aria-label="'移除标签 ' + tag"
        @click="emit('change', selected.filter(t => t !== tag))">
        <span class="cut">#{{ tag }}</span><X :size="13" />
      </button>
    </div>
    <form class="r" @submit.prevent="add(name)">
      <input ref="input" v-model="draft" autofocus aria-label="标签名称" placeholder="输入标签，按回车添加" autocomplete="off" />
      <button class="square blue" aria-label="确认添加标签" :disabled="!name"><Plus :size="18" /></button>
    </form>
    <div v-if="choices.length" class="note-tags choices">
      <button v-for="tag in choices" :key="tag" class="tag-chip cut" @click="add(tag)">#{{ tag }}</button>
    </div>
  </div>
</template>

<style scoped>
.menu-panel.tag-panel[popover] { width: min(300px, 100vw - 36px); padding: 14px; font-size: 13px; overflow: auto }
.tag-panel .note-tags, .tag-panel form { margin-top: 10px }
.tag-panel form { gap: 6px }
.tag-panel input { flex: 1; min-width: 0; color: var(--ink); background: var(--bar); border-color: var(--border) }
.choices { max-height: 155px; overflow: auto; padding-top: 10px; border-top: 1px solid var(--border) }
</style>
