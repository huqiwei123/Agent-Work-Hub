<script setup lang="ts">
import { onWidget } from '../../packages/sdk/widget'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Archive, ArchiveRestore, Bookmark, Check, CheckSquare, Clipboard, CodeXml, Download, FileText,
  Folder, FolderInput, FolderPlus, Grid2X2, Hash, Image, Inbox, Layers3, Link2, List,
  Pencil, Plus, RotateCcw, Search, Shapes, SquareArrowOutUpRight, Tag, Trash2, Upload, X,
} from 'lucide-vue-next'
import { confirmAction, copyOf, copyText, editingText, fail, isWebLink, notify, openLink, pickFiles, shortDate, tags, uid } from '../../packages/sdk/desk'
import { imageTypes, importImage } from '../../packages/sdk/images'
import Desk from '../../packages/ui/Desk.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import Collector from './Collector.vue'
import { colors, findIdeas, inSection, linkKey, newIdea, renameTag, titleOf, types, type Folder as Group, type Idea, type Kind, type Library } from './library'
import { backup, readLibrary } from './transfer'

const { data } = defineProps<{ data: Library }>()
const sections = { '全部灵感': Layers3, '我的收藏': Bookmark, '未整理': Inbox, '已归档': Archive, '最近删除': Trash2 }
const kinds = { 文字: FileText, 图片: Image, 链接: Link2, 代码: CodeXml }
const section = ref('全部灵感')
const kind = ref('')
const query = ref('')
const search = ref<HTMLInputElement>()
const page = ref(60)
const edit = ref<Idea>()
const editingFolder = ref<Group>()
const folders = computed(() => new Map(data.folders.map(f => [f.id, f])))
const currentFolder = computed(() => folders.value.get(section.value))
const currentTag = computed(() => section.value.startsWith('#') ? section.value.slice(1) : '')
const tagDraft = ref<string>()
const changing = computed(() => tagDraft.value?.trim() || '')
const merging = computed(() => changing.value !== currentTag.value && data.items.some(i => i.tags.includes(changing.value)))
const trash = computed(() => section.value === '最近删除')
const selected = ref<string[]>([])
const multiselect = ref(false)
const tagged = computed(() => {
  const map = new Map<string, number>()
  for (const item of data.items) if (!item.archived && !item.deleted)
    for (const t of item.tags) map.set(t, (map.get(t) || 0) + 1)
  return [...map.entries()].sort((a, b) => b[1] - a[1])
})
const filtered = computed(() => findIdeas(data.items, section.value, query.value, kind.value, data.order))
const picked = computed(() => {
  const keys = new Set(selected.value)
  return data.items.filter(i => keys.has(i.id))
})
const moveTo = ref('')
const newTags = ref('')
const bulk = ref('')
const dropping = ref(false)
const working = ref(false)
const dragged = ref('')
const targetFolder = ref('')
const hostname = (url: string) => new URL(url).hostname.replace(/^www\./, '')

const counts = computed(() => {
  const result = new Map<string, number>()
  function add(key: string) { result.set(key, (result.get(key) || 0) + 1) }
  for (const i of data.items) {
    if (i.deleted) add('最近删除')
    else if (i.archived) add('已归档')
    else {
      add('全部灵感')
      if (i.favorite) add('我的收藏')
      if (!i.folder && !i.tags.length) add('未整理')
      if (i.folder) add(i.folder)
    }
  }
  return result
})
function count(key: string) {
  return key.startsWith('#') ? tagged.value.find(([tag]) => tag === key.slice(1))?.[1] || 0 : counts.value.get(key) || 0
}
async function changeTag(deleting = false) {
  const tag = currentTag.value
  const next = deleting ? '' : changing.value
  if (deleting) {
    if (!await confirmAction('删除标签「' + tag + '」？', '保留相关灵感，仅移除标签。')) return
  } else if (!next || tags(next)[0] !== next) return notify('请输入单个标签名，不含空格或分隔符', true)
  renameTag(data.items, tag, next)
  tagDraft.value = undefined
  show(next ? '#' + next : '全部灵感')
}
function resetSelection() {
  selected.value = []
  multiselect.value = false
  bulk.value = ''
}
function show(key: string) {
  section.value = key
  query.value = kind.value = ''
  resetSelection()
}
watch([query, kind, section], () => {
  page.value = 60
  resetSelection()
  document.querySelector('.idea-scroll')?.scrollTo(0, 0)
})
function toggle(i: Idea) {
  multiselect.value = true
  if (selected.value.includes(i.id)) selected.value = selected.value.filter(id => id !== i.id)
  else selected.value.push(i.id)
}
function draft(type: Kind) {
  const row = newIdea(type, currentFolder.value?.id ?? '', colors[data.items.length % colors.length])
  if (section.value.startsWith('#')) row.tags = [section.value.slice(1)]
  row.favorite = section.value === '我的收藏'
  return row
}
function save(item: Idea) {
  const index = data.items.findIndex(i => i.id === item.id)
  if (index < 0) data.items.unshift(item)
  else data.items[index] = item
  edit.value = undefined
  if ((!inSection(item, section.value) && index < 0) || (currentTag.value && !count(section.value))) show('全部灵感')
  if (index < 0) notify('已收集')
}
function clickCard(item: Idea) {
  if (multiselect.value || trash.value) toggle(item)
  else edit.value = copyOf(item)
}
function mark(rows: Idea[], property: 'deleted' | 'archived', value: boolean) {
  const ids = new Set(rows.map(i => i.id))
  for (const item of data.items) if (ids.has(item.id)) {
    item[property] = value
    item.updated = Date.now()
  }
  edit.value = undefined
  resetSelection()
  if (section.value.startsWith('#') && !count(section.value)) show('全部灵感')
  notify(property === 'deleted' ? (value ? '已移至最近删除' : '已恢复') : (value ? '已归档' : '已取消归档'))
}
async function erase(items: Idea[]) {
  if (!await confirmAction('彻底删除 ' + items.length + ' 条灵感？', '删除后无法恢复。', '彻底删除')) return
  const ids = new Set(items.map(i => i.id))
  data.items = data.items.filter(i => !ids.has(i.id))
  resetSelection()
}
function group(f?: Group) {
  editingFolder.value = f ? copyOf(f) : { id: uid(), name: '', color: colors[data.folders.length % colors.length] }
}
function saveGroup() {
  const f = editingFolder.value!
  f.name = f.name.trim()
  if (!f.name) return
  if (data.folders.some(g => g.name === f.name && g.id !== f.id)) return notify('收藏夹名称已存在', true)
  const index = data.folders.findIndex(g => g.id === f.id)
  if (index < 0) data.folders.push(f)
  else data.folders[index] = f
  if (edit.value) edit.value.folder = f.id
  else show(f.id)
  editingFolder.value = undefined
}
async function removeGroup(f: Group) {
  if (!await confirmAction('删除「' + f.name + '」？', '保留其中的全部灵感。')) return
  for (const i of data.items) if (i.folder === f.id) i.folder = ''
  data.folders = data.folders.filter(g => g.id !== f.id)
  editingFolder.value = undefined
  show('全部灵感')
}
function applyBulk() {
  for (const i of picked.value) {
    if (bulk.value === '移动到收藏夹') i.folder = moveTo.value
    else i.tags = [...new Set([...i.tags, ...tags(newTags.value)])]
    i.updated = Date.now()
  }
  newTags.value = moveTo.value = ''
  resetSelection()
}
async function images(files: File[]) {
  if (!files.length) return
  working.value = true
  try {
    const items: Idea[] = []
    for (const file of files) {
      const item = draft('图片')
      item.image = (await importImage(file)).src
      item.title = file.name.replace(/\.[^.]+$/, '')
      items.push(item)
    }
    if (items.length === 1) edit.value = items[0]
    else {
      data.items.unshift(...items)
      if (trash.value || section.value === '已归档') show('全部灵感')
      notify('已收集 ' + items.length + ' 张图片')
    }
  } catch (e) { fail(e) } finally { working.value = false }
}
function collect(text: string, files: File[]) {
  if (files.length) return images(files)
  text = text.trim()
  if (!text) return
  if (isWebLink(text)) {
    const duplicate = data.items.find(i => !i.deleted && linkKey(i.url) === linkKey(text))
    if (duplicate) {
      notify('已打开之前收集的链接')
      edit.value = copyOf(duplicate)
      return
    }
    edit.value = { ...draft('链接'), url: text }
  } else edit.value = { ...draft('文字'), body: text }
}
function paste(e: ClipboardEvent) {
  if (!e.clipboardData || editingText(e.target) || document.querySelector('dialog:modal')) return
  e.preventDefault()
  collect(e.clipboardData.getData('text/plain'), Array.from(e.clipboardData.files))
}
function drop(e: DragEvent) {
  dropping.value = false
  if (!e.dataTransfer || dragged.value) return
  collect(e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('text/uri-list'), Array.from(e.dataTransfer.files))
}
function moveFolder(id: string) {
  if (!dragged.value) return
  const ids = selected.value.includes(dragged.value) ? selected.value : [dragged.value]
  for (const item of data.items) if (ids.includes(item.id)) item.folder = id
  targetFolder.value = dragged.value = ''
  resetSelection()
  notify('已移动到收藏夹')
}
function keydown(e: KeyboardEvent) {
  if (editingText(e.target) || document.querySelector('dialog:modal') || e.isComposing) return
  if (e.key === 'Escape') resetSelection()
  if (e.key === '/') { e.preventDefault(); search.value?.focus() }
  if (e.key === 'n' && !e.metaKey && !e.ctrlKey) edit.value = draft('文字')
  if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
    e.preventDefault()
    multiselect.value = true
    selected.value = filtered.value.map(i => i.id)
  }
}
async function transfer(out: boolean) {
  working.value = true
  try {
    if (out) return await backup(picked.value.length ? picked.value : data.items, data.folders)
    const [file] = await pickFiles('.html,.htm,.json')
    if (!file) return
    const imported = await readLibrary(file, data)
    if (!imported.items.length) return notify('没有新内容，已跳过重复项')
    data.folders.push(...imported.folders)
    data.items.unshift(...imported.items)
    show('全部灵感')
    notify('已导入 ' + imported.items.length + ' 条灵感')
  } catch (e) { fail(e) } finally { working.value = false }
}
onMounted(() => { window.addEventListener('paste', paste); window.addEventListener('keydown', keydown) })
onUnmounted(() => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', keydown) })
onWidget(({ action, id }) => {
  show('全部灵感')
  if (action === 'new') {
    if (id === '文字' || id === '链接' || id === '图片' || id === '代码') edit.value = draft(id)
    return
  }
  const idea = data.items.find(i => i.id === id && !i.deleted)
  if (idea) edit.value = copyOf(idea)
})
</script>

<template>
  <Desk name="灵感收集" :icon="Shapes" @dragover.prevent="!dragged && (dropping = true)" @drop.prevent="drop"
    @dragleave="!$event.relatedTarget && (dropping = false)">
    <template #nav="{ collapse }">
      <button v-for="(icon, name) in sections" :key="name" class="rail-link" :aria-current="section === name"
        @click="show(name); collapse()">
        <component :is="icon" />{{ name }}<small>{{ count(name) }}</small>
      </button>
      <div class="rail-label"><span class="grow">收藏夹</span>
        <button class="icon-btn small" title="新建收藏夹" @click="group()"><FolderPlus /></button>
      </div>
      <button v-if="!data.folders.length" class="rail-link subtle" @click="group()"><Plus />新建收藏夹</button>
      <button v-for="f in data.folders" :key="f.id" class="rail-link" :class="{ over: targetFolder === f.id }"
        :aria-current="section === f.id" @click="show(f.id); collapse()" @dragover.prevent.stop="dragged && (targetFolder = f.id)"
        @dragleave="targetFolder = ''" @drop.prevent.stop="moveFolder(f.id)">
        <Folder :style="{ color: f.color }" /><span class="cut">{{ f.name }}</span><small>{{ count(f.id) }}</small>
      </button>
      <div v-if="tagged.length" class="rail-label">标签</div>
      <button v-for="[tag, n] in tagged" :key="tag" class="rail-link" :aria-current="section === '#' + tag"
        @click="show('#' + tag); collapse()">
        <Hash /><span class="cut">{{ tag }}</span><small>{{ n }}</small>
      </button>
    </template>
    <template #bottom>
      <button class="rail-link" :disabled="working" @click="transfer(true)"><Download />{{ selected.length ? '导出所选' : '备份灵感' }}</button>
      <button class="rail-link" :disabled="working" @click="transfer(false)"><Upload />导入书签或备份</button>
    </template>
    <template #header>
      <h1 class="cut">{{ currentFolder?.name || section }}</h1>
      <button v-if="currentTag" class="icon-btn quiet" title="编辑标签" @click="tagDraft = currentTag"><Pencil /></button>
      <button v-if="currentFolder" class="icon-btn quiet" title="编辑收藏夹" @click="group(currentFolder)"><Pencil /></button>
      <small class="subtle">{{ filtered.length }} 条</small><span class="grow" />
      <label class="find-box"><Search /><input ref="search" v-model="query" type="search" placeholder="搜索灵感、网址、标签" /></label>
      <button v-if="trash" class="action warn" :disabled="!filtered.length" @click="erase(filtered)">彻底删除当前结果</button>
      <button v-else class="action solid" @click="edit = draft('文字')"><Plus />收集灵感</button>
    </template>
    <div class="idea-tools line wrap">
      <GlassTrack class="toggle-set" aria-label="类型筛选">
        <button v-for="t in ['', ...types]" :key="t" :aria-pressed="kind === t" @click="kind = t">{{ t || '全部' }}</button>
      </GlassTrack>
      <span class="grow" />
      <button class="icon-btn quiet" title="批量选择" :aria-pressed="multiselect" @click="multiselect ? resetSelection() : multiselect = true"><CheckSquare /></button>
      <select v-model="data.order" aria-label="排序">
        <option v-for="o in ['最近收集', '最近修改', '最早收集', '标题']" :key="o">{{ o }}</option>
      </select>
      <GlassTrack class="toggle-set">
        <button class="icon-btn" title="卡片" :aria-pressed="data.layout === 'grid'" @click="data.layout = 'grid'"><Grid2X2 /></button>
        <button class="icon-btn" title="列表" :aria-pressed="data.layout === 'list'" @click="data.layout = 'list'"><List /></button>
      </GlassTrack>
    </div>
    <div v-if="multiselect" class="line batch wrap">
      <button class="accent" @click="selected = filtered.map(i => i.id)">全选</button><span class="grow">已选 {{ selected.length }}</span>
      <template v-if="trash">
        <button class="action" :disabled="!picked.length" @click="mark(picked, 'deleted', false)"><RotateCcw />恢复</button>
        <button class="action warn" :disabled="!picked.length" @click="erase(picked)">彻底删除</button>
      </template>
      <template v-else>
        <button class="action" :disabled="!picked.length" @click="bulk = '移动到收藏夹'"><FolderInput />移动</button>
        <button class="action" :disabled="!picked.length" @click="bulk = '添加标签'"><Tag />标签</button>
        <button class="icon-btn" :disabled="!picked.length" :title="section === '已归档' ? '取消归档' : '归档'"
          @click="mark(picked, 'archived', section !== '已归档')"><ArchiveRestore v-if="section === '已归档'" /><Archive v-else /></button>
        <button class="icon-btn" :disabled="!picked.length" title="删除所选" @click="mark(picked, 'deleted', true)"><Trash2 /></button>
      </template>
      <button class="icon-btn" title="取消选择" @click="resetSelection"><X /></button>
    </div>
    <div class="idea-scroll scroll grow">
      <div v-if="filtered.length" :class="data.layout === 'grid' ? 'ideas-grid' : 'ideas-list'">
        <article v-for="i in filtered.slice(0, page)" :key="i.id" class="idea tile" :class="{ picked: selected.includes(i.id) }"
          :style="{ '--tone': i.color }" tabindex="0" :draggable="!trash" @dragstart="dragged = i.id; $event.dataTransfer?.setData('text/plain', i.url || i.body || i.title)"
          @dragend="dragged = targetFolder = ''" @click="clickCard(i)" @keydown.enter.self.prevent="clickCard(i)">
          <div v-if="i.image" class="thumbnail"><img loading="lazy" :src="i.image" :alt="i.title" draggable="false" /></div>
          <div v-else-if="i.kind === '链接'" class="link-banner">
            <span>{{ hostname(i.url)[0]?.toUpperCase() }}</span>
            <b class="cut">{{ hostname(i.url) }}</b>
          </div>
          <div class="idea-body grow">
            <div class="line idea-heading">
              <component :is="kinds[i.kind]" /><h3 class="grow">{{ titleOf(i) }}</h3>
              <button v-if="!trash && !multiselect" class="icon-btn small heart" title="收藏" :class="{ accent: i.favorite }"
                @click.stop="i.favorite = !i.favorite"><Bookmark :fill="i.favorite ? 'currentColor' : 'none'" /></button>
            </div>
            <p v-if="i.body && (i.title || i.body.includes('\n') || i.body.length > 65)" :class="{ code: i.kind === '代码' }">{{ i.body }}</p>
            <div v-if="i.tags.length" class="tagline line">
              <button v-for="t in i.tags.slice(0, 4)" :key="t" class="lozenge cut" @click.stop="show('#' + t)"># {{ t }}</button>
            </div>
          </div>
          <div class="idea-footer line subtle small">
            <small>{{ shortDate(i.created) }}</small>
            <span class="cut grow">{{ folders.get(i.folder)?.name }}</span>
            <template v-if="trash">
              <button class="icon-btn small" title="恢复" @click.stop="mark([i], 'deleted', false)"><RotateCcw /></button>
              <button class="icon-btn small" title="彻底删除" @click.stop="erase([i])"><Trash2 /></button>
            </template>
            <template v-else>
              <button v-if="i.url" class="icon-btn small" title="打开网页" @click.stop="openLink(i.url)"><SquareArrowOutUpRight /></button>
              <button class="icon-btn small" title="复制" @click.stop="copyText(i.url || i.body || i.title)"><Clipboard /></button>
            </template>
          </div>
          <button v-if="multiselect" class="selector" aria-label="选择灵感" @click.stop="toggle(i)">
            <Check v-if="selected.includes(i.id)" />
          </button>
        </article>
      </div>
      <button v-if="filtered.length > page" class="action more" @click="page += 60">加载更多</button>
      <div v-if="!filtered.length && !query && !data.items.length && section === '全部灵感'" class="blank-slate first-idea">
        <div class="art" aria-hidden="true"><div class="snapshot"></div><div class="paper-note"></div><div class="paperclip"><Link2 /></div></div>
        <h2>把刚才的好点子留下来</h2>
        <p>在这里粘贴链接、文字或截图，也可以直接拖入图片。</p>
        <div class="quick line wrap">
          <button v-for="t in types" :key="t" class="tile" @click="t === '图片' ? pickFiles(imageTypes, true).then(images) : edit = draft(t)">
            <component :is="kinds[t]" />{{ t }}
          </button>
        </div>
      </div>
      <div v-else-if="!filtered.length" class="blank-slate"><Inbox /><h3>{{ query ? '没有匹配的灵感' : '这里还没有灵感' }}</h3>
        <button v-if="query || kind" class="action" @click="query = kind = ''">清除筛选</button>
        <button v-else-if="!trash && section !== '已归档'" class="action" @click="edit = draft('文字')"><Plus />收集灵感</button>
      </div>
    </div>
    <div v-if="dropping" class="drop-shade"><Image />松开以收集</div>
  </Desk>
  <Collector v-if="edit" :key="edit.id" :item="edit" :library="data" @save="save" @close="edit = undefined"
    @duplicate="edit = copyOf($event)" @folder="group()" @remove="mark([edit], 'deleted', true)" @archive="mark([edit], 'archived', !edit.archived)" />
  <DeskDialog v-if="tagDraft !== undefined" title="编辑标签" :submit="merging ? '合并标签' : '保存'"
    :disabled="!changing || changing === currentTag" @close="tagDraft = undefined" @submit="changeTag()">
    <input v-model="tagDraft" maxlength="32" aria-label="标签名称" required autofocus />
    <small v-if="merging" class="subtle">已存在同名标签，合并后每条灵感只保留一个「{{ changing }}」。</small>
    <template #footer><button type="button" class="warn" @click="changeTag(true)">删除标签</button></template>
  </DeskDialog>
  <DeskDialog v-if="editingFolder" :title="data.folders.some(f => f.id === editingFolder!.id) ? '编辑收藏夹' : '新建收藏夹'"
    submit="保存" :disabled="!editingFolder.name.trim()" @submit="saveGroup" @close="editingFolder = undefined">
    <input v-model="editingFolder.name" maxlength="60" placeholder="收藏夹名称" required autofocus />
    <div class="line wrap">
      <button v-for="(c, index) in colors" :key="c" type="button" class="icon-btn" :style="{ background: c, color: 'white' }"
        :aria-label="'颜色 ' + (index + 1)" @click="editingFolder.color = c"><Check v-if="editingFolder.color === c" /></button>
    </div>
    <template #footer>
      <button v-if="data.folders.some(f => f.id === editingFolder!.id)" type="button" class="warn" @click="removeGroup(editingFolder)">删除收藏夹</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="bulk" :title="bulk" submit="应用" @submit="applyBulk" @close="bulk = ''">
    <select v-if="bulk === '移动到收藏夹'" v-model="moveTo" aria-label="收藏夹">
      <option value="">无收藏夹</option><option v-for="f in data.folders" :key="f.id" :value="f.id">{{ f.name }}</option>
    </select>
    <input v-else v-model="newTags" placeholder="输入标签，用空格分隔" autofocus required />
  </DeskDialog>
</template>

<style scoped src="./ideas.css"></style>
