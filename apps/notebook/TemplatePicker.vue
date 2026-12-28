<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, FilePlus2, FileText, Trash2, X } from 'lucide-vue-next'
import { cover } from './art'
import { label, plain, type Note, type NoteTemplate } from './book'
import { expand, variables } from './templates'

const props = defineProps<{ source?: Note; templates: NoteTemplate[]; encrypted: boolean; error: string; busy: boolean }>()
const emit = defineEmits<{
  save: [name: string]; pick: [template?: NoteTemplate]; remove: [template: NoteTemplate]; close: []
}>()
const name = ref(props.source ? label(props.source) : '')
const duplicate = computed(() => props.templates.some(t => t.name === name.value.trim()))
const removing = ref<NoteTemplate>()
const now = variables(new Date())
const hints = ['日期', '星期', '时间'] as const
function summary(item: NoteTemplate) {
  const title = expand(item.title, now)
  const tags = item.tags?.map(t => '#' + expand(t, now)).join(' ')
  return [title !== item.name ? title : '', tags].filter(Boolean).join(' · ') ||
    expand(plain(item.body).slice(0, 80), now) || item.paper || '空白正文'
}
</script>

<template>
  <button type="button" class="square dismiss" aria-label="关闭" :disabled="busy" @click="emit('close')"><X :size="17" /></button>
  <form v-if="source" @submit.prevent="name.trim() && !duplicate && emit('save', name.trim())">
    <label>模板名称<input v-model="name" placeholder="输入模板名称" autofocus autocomplete="off" /></label>
    <small v-if="duplicate" class="danger">已有同名模板，请换一个名称。</small>
    <div class="hint">
      新建时，标题、正文和标签中的变量会自动替换。
      <div v-for="key in hints" :key="key"><code v-text="'{{' + key + '}}'"></code><span>{{ now[key] }}</span></div>
    </div>
    <small v-if="encrypted">此模板仅在解锁加密文件夹后可用。</small>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
    <div class="r">
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">取消</button>
      <button class="btn primary" :disabled="busy || !name.trim() || duplicate">保存模板</button>
    </div>
  </form>
  <template v-else>
    <button autofocus class="option blank-note" :disabled="busy" @click="emit('pick')">
      <FilePlus2 :size="18" />空白文档<ChevronRight :size="16" />
    </button>
    <div class="caption">{{ encrypted ? '加密文件夹模板' : '我的模板' }}</div>
    <div class="template-list">
      <div v-for="item in templates" :key="item.id" class="row">
        <template v-if="removing?.id === item.id">
          <span class="cut">删除模板「{{ item.name }}」？</span>
          <button class="btn" :disabled="busy" @click="removing = undefined">取消</button>
          <button class="btn danger" :disabled="busy" @click="emit('remove', item)">确认删除</button>
        </template>
        <template v-else>
          <button class="option" :aria-label="'使用模板 ' + item.name" :disabled="busy" @click="emit('pick', item)">
            <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" />
            <span v-else class="sheet" :data-paper="item.paper"><FileText :size="18" /></span>
            <span class="description"><strong class="cut">{{ item.name }}</strong><small class="cut">{{ summary(item) }}</small></span>
          </button>
          <button class="square remove" :aria-label="'删除模板 ' + item.name" title="删除模板" :disabled="busy" @click="removing = item">
            <Trash2 :size="15" />
          </button>
        </template>
      </div>
    </div>
    <p v-if="error" class="danger" role="alert">{{ error }}</p>
  </template>
</template>

<style scoped>
.dismiss { position: absolute; right: 17px; top: 17px }
label { font-size: 13px }
input { margin: 7px 0 4px }
.hint { margin: 14px 0 8px; padding: 13px 15px; border-radius: 12px; background: var(--hover); font-size: 13px }
.hint div { margin-top: 7px; display: flex; align-items: center; gap: 16px }
.hint code { color: var(--blue); user-select: text }
.option { padding: 9px; display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; text-align: left; border-radius: 11px }
.option:hover, .option:focus-visible { background: var(--hover) }
.blank-note { width: 100%; padding: 13px; color: var(--blue); background: var(--paper); border: 1px solid var(--border); font-weight: 550 }
.blank-note svg:last-child { margin-left: auto }
.caption { font-size: 12px; color: var(--muted); margin: 20px 0 5px 3px }
.template-list { overflow: auto; max-height: min(380px, 50vh); overscroll-behavior: contain }
.row { min-height: 62px; display: flex; align-items: center; gap: 5px }
.row > span { flex: 1 }
.description { min-width: 0; display: grid; gap: 2px }
.description strong { font-weight: 560 }
.sheet, img { display: grid; place-items: center; width: 58px; height: 42px; object-fit: cover; border-radius: 7px; flex: none; background: var(--paper); color: var(--muted) }
.remove { color: var(--muted) }
.remove:hover { color: #db565e }
</style>
