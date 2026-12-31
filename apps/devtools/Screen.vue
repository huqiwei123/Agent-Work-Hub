<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, onMounted, onUnmounted, reactive, ref, shallowRef } from 'vue'
import { ArrowLeft, Bookmark, ChevronRight, Cpu, Grid2X2, History, LockKeyhole, Search, Trash2, Wrench, X } from 'lucide-vue-next'
import Desk from '../../packages/ui/Desk.vue'
import { onDocument } from '../../packages/sdk/openDocument'
import { devTool } from '../../packages/shared/office'
import { confirmAction, editingText } from '../../packages/sdk/desk'
import { catalog, detect, groups, toolFor, type Preferences, type ToolId } from './catalog'
import Transformer from './Transformer.vue'
import TextView from './TextView.vue'
import ColorTool from './ColorTool.vue'
import RegexTool from './RegexTool.vue'
import TimeTool from './TimeTool.vue'
import VisualTool from './VisualTool.vue'
import HashTool from './HashTool.vue'

const { data } = defineProps<{ data: Preferences }>()
const active = ref<ToolId>()
const selected = ref('全部工具')
const search = ref<HTMLInputElement>()
const query = ref('')
const guess = ref('')
const second = ref('')
const values = reactive<Partial<Record<ToolId, string>>>({})
const current = computed(() => active.value ? toolFor(active.value) : undefined)
const categories = ['全部工具','我的常用','最近使用', ...groups]
const colors = ['#4178d3','#9960d3','#0e998c','#d88335','#bf5a81','#5983ac']
const matches = computed(() => {
  const needle = query.value.toLowerCase().trim()
  return catalog.filter(t => (t.title + ' ' + t.id + ' ' + t.description).toLowerCase().includes(needle))
})
const visible = computed(() => {
  if (query.value.trim()) return matches.value
  if (selected.value === '最近使用') return data.recent.map(toolFor).filter(Boolean)
  if (selected.value === '我的常用') return catalog.filter(t => data.favorites.includes(t.id))
  return catalog.filter(t => selected.value === '全部工具' || selected.value === t.category)
})
const list = computed(() => groups.map(g => ({ label: g, items: visible.value.filter(t => t.category === g) })).filter(g => g.items.length))
const home = computed(() => selected.value === '全部工具' && !query.value.trim())
const recent = computed(() => data.recent.slice(0, 6).map(toolFor).filter(Boolean))
const input = computed({
  get: () => active.value ? values[active.value] || '' : '',
  set: text => { if (active.value) values[active.value] = text },
})
usePageHistory(() => [selected.value, active.value, query.value], ([category, tool, text]) => {
  selected.value = category
  active.value = tool
  query.value = text
}, { samePage: (a, b) => a[0] === b[0] && a[1] === b[1] })
function pick(id: ToolId, value?: string) {
  if (value) values[id] = value
  active.value = id
  data.recent = [id, ...data.recent.filter(k => k !== id)].slice(0,15)
}
const image = shallowRef<File>()
const opened = reactive(new Map<ToolId, { name: string; text: string }>())
onDocument('devtools', async ({ name, bytes }, current) => {
  const tool = devTool(name)
  if (!tool) throw Error('没有适用的工具')
  if (tool === 'image') {
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    image.value = new File([bytes.slice()], name, { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) })
  } else {
    if (bytes.length > 3 * 1024 ** 2) throw Error('请选择 3 MiB 以内的文本文件')
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { throw Error('请使用 UTF-8 文本文件') }
    if (text.includes('\0')) throw Error('文件包含二进制内容')
    if (values[tool] && values[tool] !== opened.get(tool)?.text && values[tool] !== text) {
      if (!await confirmAction('替换当前输入', '打开「' + name + '」会替换' + toolFor(tool).title + '中的输入。', '打开') || !current()) return
    }
    opened.set(tool, { name, text })
    values[tool] = text
  }
  pick(tool)
})
function favorite(id: ToolId) {
  data.favorites = data.favorites.includes(id) ? data.favorites.filter(k => k !== id) : [...data.favorites, id]
}
function page(name: string) {
  selected.value = name
  query.value = ''
  active.value = undefined
}
function key(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (editingText(e.target)) (e.target as HTMLElement).blur()
    else active.value = undefined
  } else if (e.key === '/' && !editingText(e.target)) {
    e.preventDefault()
    search.value?.focus()
  }
}
onMounted(() => window.addEventListener('keydown', key))
onUnmounted(() => window.removeEventListener('keydown', key))
onWidget(({ id }) => {
  const tool = catalog.find(t => t.id === id)
  if (tool) pick(tool.id)
})
</script>

<template>
  <Desk name="开发工具箱" :icon="Wrench" class="dev">
    <template #nav="{ collapse }">
      <label class="find-box finder"><Search /><input ref="search" v-model="query" type="search" placeholder="搜索工具" @input="active = undefined" @keydown.enter="visible[0] && pick(visible[0].id); collapse()" /></label>
      <button v-for="(name,i) in categories.slice(0,3)" :key="name" class="rail-link" :aria-current="!active && !query && selected === name"
        @click="page(name); collapse()"><component :is="[Grid2X2,Bookmark,History][i]" />{{ name }}
        <small>{{ [catalog.length, data.favorites.length, data.recent.length][i] }}</small>
      </button>
      <div v-if="data.favorites.length" class="rail-label">固定工具</div>
      <button v-for="t in data.favorites.map(toolFor).filter(Boolean)" :key="t.id" class="rail-link" :aria-current="active === t.id"
        @click="pick(t.id); collapse()"><component :is="t.icon" /><span class="cut">{{ t.title }}</span></button>
      <div class="rail-label">分类</div>
      <button v-for="(name,i) in groups" :key="name" class="rail-link" :aria-current="!active && !query && selected === name"
        @click="page(name); collapse()">
        <span class="mini-dot" :style="{ background: colors[i] }" />{{ name }}<small>{{ catalog.filter(t => t.category === name).length }}</small>
      </button>
    </template>
    <template #bottom><small class="line subtle privacy"><LockKeyhole />仅在本机处理</small></template>
    <template #header>
      <template v-if="current">
        <button class="icon-btn" title="返回工具列表" @click="active = undefined"><ArrowLeft /></button>
        <component :is="current.icon" :style="{ color: colors[current.index] }" />
        <h1>{{ current.title }}</h1><small v-if="opened.has(current.id)" class="cut subtle">{{ opened.get(current.id)?.name }}</small><span class="grow" />
        <button class="icon-btn" :aria-pressed="data.favorites.includes(current.id)" title="固定到常用" @click="favorite(current.id)">
          <Bookmark :fill="data.favorites.includes(current.id) ? 'currentColor' : 'none'" />
        </button>
      </template>
      <template v-else>
        <h1>{{ query ? '搜索结果' : selected }}</h1>
        <small class="subtle">{{ visible.length }} 项</small><span class="grow" />
        <button v-if="selected === '最近使用' && !query" class="action" @click="data.recent = []"><Trash2 />清空记录</button>
        <button v-if="query" class="icon-btn" title="清除搜索" @click="query = ''"><X /></button>
      </template>
    </template>
    <div v-if="active" :key="active" class="tool-work scroll stack grow">
      <TextView v-if="active === 'markdown' || active === 'diff'" v-model="input" v-model:second="second" :markdown="active === 'markdown'" />
      <VisualTool v-else-if="active === 'qr' || active === 'image'" v-model="input" :qr="active === 'qr'" :file="active === 'image' ? image : undefined" />
      <RegexTool v-else-if="active === 'regex'" v-model="input" />
      <TimeTool v-else-if="active === 'date'" v-model="input" />
      <HashTool v-else-if="active === 'hash'" v-model="input" />
      <ColorTool v-else-if="active === 'color'" v-model="input" />
      <Transformer v-else v-model="input" :tool="active" />
    </div>
    <div v-else class="tool-home scroll grow">
      <section v-if="home" class="sensing stack">
        <div class="line"><Cpu /><h3>智能识别</h3><span class="grow" /><button v-if="guess" class="icon-btn" title="清空输入" @click="guess = ''"><X /></button></div>
        <textarea v-model="guess" maxlength="300000" spellcheck="false" placeholder="粘贴 JSON、网址、时间戳或文本，匹配合适的工具…" rows="2" />
        <div class="line wrap">
          <button v-for="id in detect(guess)" :key="id" class="suggest" @click="pick(id, guess)">
            <component :is="toolFor(id).icon" />{{ toolFor(id).title }}<ChevronRight v-if="guess" />
          </button>
        </div>
      </section>
      <div v-if="home && recent.length" class="recent">
        <h3>最近使用</h3>
        <div class="line wrap">
          <button v-for="t in recent" :key="t.id" class="action" @click="pick(t.id)">
            <component :is="t.icon" :style="{ color: colors[t.index] }" />{{ t.title }}
          </button>
        </div>
      </div>
      <section v-for="g in (selected === '最近使用' && !query ? [{ label: '', items: visible }] : list)" :key="g.label" class="tool-section">
        <h3 v-if="home || query">{{ g.label }}</h3>
        <div class="tool-grid">
          <div v-for="t in g.items" :key="t.id" class="tile tool-card" :style="{ '--tone': colors[t.index] }">
            <button class="tool-pick" @click="pick(t.id)">
              <span class="tool-icon"><component :is="t.icon" /></span>
              <span class="grow"><b>{{ t.title }}</b><small>{{ t.description }}</small></span>
            </button>
            <button class="icon-btn small pin" :title="data.favorites.includes(t.id) ? '取消固定' : '固定到常用'" :aria-pressed="data.favorites.includes(t.id)" @click="favorite(t.id)">
              <Bookmark :fill="data.favorites.includes(t.id) ? 'currentColor' : 'none'" />
            </button>
          </div>
        </div>
      </section>
      <div v-if="!visible.length" class="blank-slate"><Search v-if="query" /><Bookmark v-else />
        <h3>{{ query ? '没有匹配的工具' : '这里还没有工具' }}</h3><button class="action" @click="page('全部工具')">全部工具</button>
      </div>
    </div>
  </Desk>
</template>

<style src="./tools.css"></style>
