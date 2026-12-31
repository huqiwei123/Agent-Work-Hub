<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, Sparkles, Tag, X } from 'lucide-vue-next'
import type { TagTask } from './tagTasks'

const props = defineProps<{ selected: string[]; names: string[]; ai: boolean; task?: TagTask }>()
const emit = defineEmits<{ change: [tags: string[]]; generate: [] }>()
const input = ref<HTMLInputElement>()
const draft = ref('')
const pending = computed(() => props.task?.status === '生成中' || props.task?.status === '保存中')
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
    <div class="r tag-heading">
      <Tag :size="15" aria-hidden="true" />
      <strong>文档标签</strong>
      <span v-if="selected.length">已选 {{ selected.length }}</span>
    </div>
    <form class="r tag-row" @submit.prevent="add(name)">
      <div class="r tag-entry">
        <input ref="input" v-model="draft" autofocus aria-label="标签名称" placeholder="输入标签，回车添加" autocomplete="off" />
        <button type="submit" class="square" aria-label="确认添加标签" :disabled="!name"><Plus :size="16" /></button>
      </div>
      <button v-if="ai" type="button" class="r generate" :disabled="pending"
        title="将本文、已有标签和关联文章摘录发给标签生成模型，在后台生成标签" @click="emit('generate')">
        <Sparkles :size="14" aria-hidden="true" />{{ pending ? task?.status : 'AI生成' }}
      </button>
    </form>
    <div v-if="task?.message" class="tag-message" role="status">{{ task.message }}</div>
    <div v-if="selected.length" class="note-tags selected-tags" role="group" aria-label="已选标签">
      <button v-for="tag in selected" :key="tag" class="r tag-chip" :aria-label="'移除标签 ' + tag" :title="tag"
        @click="emit('change', selected.filter(t => t !== tag))">
        <span class="cut">#{{ tag }}</span><X :size="13" />
      </button>
    </div>
    <div v-if="choices.length" class="choices">
      <div class="choices-title">{{ name ? '匹配标签' : '已有标签' }}</div>
      <div class="note-tags" role="group" aria-label="可添加标签">
        <button v-for="tag in choices" :key="tag" class="tag-chip cut" :title="tag" @click="add(tag)">#{{ tag }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.menu-panel.tag-panel[popover] {
  width: min(316px, 100vw - 36px); padding: 14px; font-size: 13px;
  overflow: auto; overscroll-behavior: contain;
}
.tag-heading { gap: 7px; line-height: 20px; font-size: 14px }
.tag-heading svg { color: var(--blue) }
.tag-heading span, .choices-title { color: var(--muted); font-size: 12px; font-weight: 500 }
.tag-heading span { margin-left: auto }
.tag-row { margin-top: 11px; gap: 8px }
.tag-row .generate {
  flex: none; justify-content: center; gap: 4px; width: 78px; height: 38px;
  border-radius: 11px; color: var(--blue); background: color-mix(in srgb, var(--blue) 14%, transparent);
}
.generate:enabled:hover { background: color-mix(in srgb, var(--blue) 22%, transparent) }
.generate:disabled { cursor: progress; opacity: .75 }
.tag-message { margin-top: 8px; font-size: 12px; color: var(--muted); overflow-wrap: anywhere }
.tag-entry {
  flex: 1; min-width: 0; gap: 6px; padding: 4px 4px 4px 11px;
  background: var(--bar); border: 1px solid var(--border); border-radius: 11px;
}
.tag-entry:focus-within {
  border-color: color-mix(in srgb, var(--blue) 78%, var(--border));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--blue) 12%, transparent);
}
.tag-entry input {
  flex: 1; min-width: 0; height: 28px; padding: 0; border: 0; border-radius: 0; outline: none;
  color: var(--ink); background: transparent; caret-color: var(--blue);
}
.tag-entry input::placeholder { color: var(--muted) }
.tag-entry button {
  width: 28px; height: 28px; border-radius: 7px;
  color: var(--blue); background: color-mix(in srgb, var(--blue) 15%, transparent);
}
.tag-entry button:enabled:hover { background: color-mix(in srgb, var(--blue) 24%, transparent) }
.tag-entry button:disabled { color: var(--muted); background: var(--hover); opacity: .75 }
.tag-panel .note-tags { max-height: 152px; overflow: auto; gap: 7px; padding: 2px; margin: -2px }
.tag-panel .tag-chip { min-height: 28px; border-radius: 9px; outline-offset: 0 }
.tag-panel .selected-tags { margin-top: 10px }
.selected-tags svg { flex: none; opacity: .75 }
.selected-tags button:hover svg { opacity: 1 }
.choices { margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--border) }
.choices-title { margin-bottom: 8px }
.choices .tag-chip:not(:hover, :focus-visible) { background: var(--hover); color: var(--ink) }
</style>
