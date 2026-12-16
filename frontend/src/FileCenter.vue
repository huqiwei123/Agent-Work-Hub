<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { type Source, sourceName } from '../../packages/shared/agent'
import { useHub, call } from './store'
import { errorText, useAgent } from './agent'
import ConfirmDialog from './ConfirmDialog.vue'
const props = defineProps<{ picker?: boolean; focus?: Source }>()
const emit = defineEmits<{ close: [] }>()
const s = useHub(),
  agent = useAgent()
const chat = agent.selected
const search = ref<HTMLInputElement>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const root = ref(''),
  paths = ref<string[]>([]),
  query = ref(props.picker ? agent.fileQuery : '')
const selected = ref<Source[]>(props.picker ? chat.files.map((f) => ({ ...f })) : [])
const preview = ref(''),
  current = ref(''),
  version = ref(''),
  area = ref<HTMLTextAreaElement>()
const error = ref(''),
  loading = ref(false),
  pinned = ref(selected.value.length > 0 && selected.value.every((f) => f.pinned)),
  collapsed = ref(new Set<string>())
const estimated = computed(() => selected.value.reduce((n, f) => n + f.end - f.start, 0))
const rows = computed(() => {
  const result: { path: string; depth: number; dir: boolean; label: string }[] = []
  const dirs = new Set<string>()
  const q = query.value.trim().toLowerCase()
  for (const path of paths.value) {
    if (!path.toLowerCase().includes(q)) continue
    const parts = path.split('/')
    for (let i = 0; i < parts.length; i++) {
      const dir = i < parts.length - 1
      const id = parts.slice(0, i + 1).join('/')
      if (!dir || !dirs.has(id)) result.push({ path: id, depth: i, label: parts[i], dir })
      if (dir) dirs.add(id)
      if (!q && collapsed.value.has(id)) break
    }
  }
  return result
})
async function load() {
  loading.value = true
  current.value = preview.value = version.value = error.value = ''
  try {
    const data = await call('files')
    paths.value = data.files.sort((a: string, b: string) => a.localeCompare(b, 'zh-CN'))
    root.value = data.root
    const focus = props.focus || (!props.picker && agent.reveal)
    if (focus && root.value) {
      await show(focus.path)
      if (version.value && version.value !== focus.version) error.value = '文件已更新，请核对当前内容。'
      else await nextTick(() => area.value?.setSelectionRange(focus.start, focus.end))
    }
    if (!props.picker) agent.reveal = undefined
  } catch {
    paths.value = []
    error.value = '目录不可用，请重新定位。'
  } finally {
    loading.value = false
    if (props.picker && !props.focus) nextTick(() => search.value?.focus())
    if (props.focus && !error.value)
      nextTick(() => {
        area.value?.focus()
        area.value?.setSelectionRange(props.focus!.start, props.focus!.end)
      })
  }
}
onMounted(() => {
  agent.fileQuery = ''
  return load()
})
async function bind(remove = false) {
  if (remove && !(await confirmation.value?.ask('解除绑定', '解除绑定会使旧文件引用失效，原文件将保留。'))) return
  const path = await call(remove ? 'unbindFiles' : 'bindFiles')
  if (path === undefined) return
  selected.value = []
  chat.files = []
  collapsed.value.clear()
  await load()
}
async function show(path: string) {
  current.value = path
  preview.value = version.value = error.value = ''
  try {
    const data = await call('previewFile', path)
    if (current.value !== path) return
    preview.value = data.text
    version.value = data.version
    if (!preview.value) error.value = '文件为空'
  } catch (e) {
    if (current.value === path) error.value = errorText(e)
  }
}
function remove(path: string) {
  selected.value = selected.value.filter((f) => f.path !== path)
}
async function select(path: string, part = false) {
  if (!part && selected.value.some((f) => f.path === path)) return remove(path)
  if (current.value !== path || !version.value) await show(path)
  if (current.value !== path || !preview.value) return
  const start = part ? area.value!.selectionStart : 0
  const end = part ? area.value!.selectionEnd : preview.value.length
  if (start === end) {
    error.value = '请先在预览中选中要引用的文字。'
    return
  }
  if (
    /(^|\/)\.env|密钥|密码|secret|credential|password/i.test(path) &&
    !(await confirmation.value?.ask('添加引用', '此文件可能包含敏感信息，请核对选中内容。仍要添加吗？'))
  )
    return
  remove(path)
  error.value = ''
  selected.value.push({ path, version: version.value, start, end, pinned: pinned.value })
}
function apply(fresh = false) {
  const target = fresh ? agent.start() : chat
  const prior = props.picker ? [] : target.files.filter((f) => !selected.value.some((p) => p.path === f.path))
  target.files = [...prior, ...selected.value]
  target.warning = ''
  if (!props.picker) agent.enter(target)
  emit('close')
}
</script>

<template>
  <section class="files" :class="{ picker }" @keydown.esc.stop="emit('close')">
    <ConfirmDialog ref="confirmation" />
    <div class="r heading">
      <I class="blue" name="folder" :size="21" />
      <b>{{ picker ? '从文件中心引用' : '文件中心' }}</b>
      <span class="sp cut muted" :title="root">{{ root }}</span>
      <button v-if="root" title="刷新文件" @click="load"><I name="refresh" :size="16" /></button>
      <button v-if="!picker && root" @click="bind()">更换目录</button>
      <button v-if="!picker && root" @click="bind(true)">解除绑定</button>
      <button v-if="picker" title="关闭文件选择" @click="emit('close')"><I name="close" /></button>
    </div>
    <div v-if="loading" class="empty">正在读取目录…</div>
    <div v-else-if="!root || (!paths.length && error)" class="empty">
      <p>{{ error || '选择本机文件夹，按需引用其中的文件。' }}</p>
      <button class="btn primary" @click="bind()">{{ error ? '重新定位' : '绑定文件夹' }}</button>
    </div>
    <div v-else class="panes">
      <div class="tree">
        <input ref="search" v-model="query" aria-label="搜索文件名或路径" placeholder="搜索文件名或路径" />
        <div class="scroll sp">
          <div
            v-for="row in rows"
            :key="row.path"
            class="r entry"
            :class="{ chosen: row.path === current }"
            :style="{ paddingLeft: Math.min(5, row.depth) * 16 + 8 + 'px' }"
          >
            <button
              v-if="row.dir"
              class="r"
              @click="collapsed.has(row.path) ? collapsed.delete(row.path) : collapsed.add(row.path)"
            >
              <I :name="collapsed.has(row.path) && !query ? 'right' : 'down'" :size="14" />
              <I name="folder" class="blue" :size="17" /><span class="cut">{{ row.label }}</span>
            </button>
            <template v-else>
              <input
                type="checkbox"
                :aria-label="row.path"
                :checked="selected.some((f) => f.path === row.path)"
                @click.prevent="select(row.path)"
              />
              <button class="r" :title="row.path" @click="show(row.path)">
                <I name="file" :size="16" class="blue" /><span class="cut">{{ row.label }}</span>
              </button>
            </template>
          </div>
          <p v-if="!rows.length" class="muted">没有找到文件</p>
        </div>
      </div>
      <div class="preview">
        <div v-if="current" class="cut muted" :title="current">{{ current }}</div>
        <p v-if="error" role="alert">{{ error }}</p>
        <textarea v-if="preview" ref="area" aria-label="文件预览" readonly :value="preview"></textarea>
        <div v-else-if="!error" class="empty">选择文件以预览</div>
        <div v-if="preview" class="r">
          <span class="muted">全文 · {{ preview.length }} 字符</span><span class="sp"></span>
          <button class="blue" @mousedown.prevent @click="select(current, true)">选择片段</button>
        </div>
      </div>
    </div>
    <div v-if="root" class="bottom">
      <div v-if="selected.length" class="r refs scroll">
        已选 {{ selected.length }} 个文件 · {{ estimated }} 字符
        <button v-for="f in selected" :key="f.path" :title="f.path" class="r" @click="remove(f.path)">
          <I name="file" :size="15" class="blue" />{{ sourceName(f, selected) }} ·
          {{ f.end - f.start }} 字符<I name="close" :size="13" />
        </button>
      </div>
      <div class="r buttons">
        <label class="r"
          ><input
            type="checkbox"
            v-model="pinned"
            @change="selected.forEach((f) => (f.pinned = pinned))"
          />固定到本对话</label
        >
        <span class="sp"></span>
        <button v-if="picker" @click="emit('close')">取消</button>
        <button v-else :disabled="!selected.length" @click="apply(true)">新建对话</button>
        <button
          class="btn primary"
          :disabled="!selected.length && (!picker || !chat.files.length)"
          @click="apply()"
        >
          {{ picker ? '添加到对话' : '添加到智能体' }}
        </button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.files,
.tree,
.preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.files {
  flex: 1;
  overflow: hidden;
  font-size: 14px;
  background: var(--paper);
}
.picker {
  border: 1px solid var(--border);
  border-radius: 18px;
  box-shadow: 0 5px 20px #2238640b;
  margin: 10px 0 16px;
  max-height: 600px;
}
.heading,
.buttons,
.refs {
  padding: 14px 20px;
  gap: 14px;
  flex-wrap: wrap;
}
.heading b {
  font-size: 17px;
}
.heading span,
.preview > .r,
.preview > .cut,
.bottom {
  font-size: 13px;
}
.panes {
  display: grid;
  grid-template-columns: minmax(208px, 36%) 1fr;
  flex: 1;
  min-height: 0;
  border-block: 1px solid var(--border);
}
.tree {
  padding: 14px;
  background: color-mix(in srgb, var(--bar) 58%, var(--paper));
  border-right: 1px solid var(--border);
  gap: 10px;
}
.tree input[type='checkbox'],
.buttons input {
  accent-color: var(--blue);
  width: 16px;
  height: 16px;
  flex: none;
  margin: 0;
}
.entry {
  gap: 9px;
  min-height: 38px;
  border-radius: 8px;
}
.entry button {
  gap: 8px;
  flex: 1;
  min-width: 0;
  height: 36px;
}
.entry:hover,
.chosen {
  background: var(--tint);
}
.chosen {
  color: var(--blue);
}
.preview {
  padding: 20px;
  gap: 14px;
}
.preview textarea {
  flex: 1;
  min-height: 0;
  border: 0;
  resize: none;
  line-height: 1.8;
  padding: 0;
  font-size: 15px;
}
.empty {
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  color: var(--muted);
}
.refs {
  padding-bottom: 0;
  gap: 7px;
  max-height: 85px;
}
.refs button {
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow-wrap: anywhere;
}
label {
  gap: 7px;
}
[role='alert'] {
  color: var(--secondary);
  overflow-wrap: anywhere;
}
</style>
