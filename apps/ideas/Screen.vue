<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Archive, ArchiveRestore, ArrowUp, Bookmark, Check, CheckSquare, Clipboard, CodeXml, Download,
  Folder, FolderInput, FolderPlus, Grid2X2, Hash, Image, ImagePlus, Inbox, Layers3, Link2, List,
  Pencil, Plus, RotateCcw, Search, Shapes, SquareArrowOutUpRight, Tag, Trash2, Upload, X,
} from 'lucide-vue-next'
import { confirmAction, copyOf, copyText, editingText, fail, notify, openLink, pickFiles, shortDate, tags, uid } from '../../packages/sdk/desk'
import { dayKey, offset } from '../../packages/shared/model'
import { imageTypes, importImage } from '../../packages/sdk/images'
import Desk from '../../packages/ui/Desk.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import Collector from './Collector.vue'
import MemoInput from './MemoInput.vue'
import IdeaText from './IdeaText.vue'
import IdeaPreview from './IdeaPreview.vue'
import ImagePreview from '../../packages/ui/ImagePreview.vue'
import {
  colors, findIdeas, inSection, linkKey, memoContent, newIdea, renameTag, tagCounts, titleOf, types,
  type Folder as Group, type Idea, type Kind, type Library,
} from './library'
import { backup, readLibrary } from './transfer'

const { data } = defineProps<{ data: Library }>()
const sections = { '全部灵感': Layers3, '我的收藏': Bookmark, '未整理': Inbox, '已归档': Archive, '最近删除': Trash2 }
const section = ref('全部灵感')
const kind = ref('')
const query = ref('')
const search = ref<HTMLInputElement>()
const page = ref(60)
const edit = ref<Idea>()
const preview = ref<Idea>()
const gallery = ref<{ items: { src: string; name: string }[]; start: number }>()
function openPicture(item: Idea) {
  if (multiselect.value || trash.value) return toggle(item)
  const group = filtered.value.filter(i => i.image)
  gallery.value = { items: group.map(i => ({ src: i.image, name: titleOf(i) })), start: group.indexOf(item) }
}
const memo = ref('')
const input = ref<InstanceType<typeof MemoInput>>()
const attachment = ref<File>()
const asCode = ref(false)
const timeline = computed(() => data.layout === 'list')
const editingFolder = ref<Group>()
const folders = computed(() => new Map(data.folders.map(f => [f.id, f])))
const currentFolder = computed(() => folders.value.get(section.value))
const currentTag = computed(() => section.value.startsWith('#') ? section.value.slice(1) : '')
const tagDraft = ref<string>()
const changing = computed(() => tagDraft.value?.trim() || '')
const merging = computed(() => changing.value !== currentTag.value && tagMap.value.has(changing.value))
const trash = computed(() => section.value === '最近删除')
const selected = ref<string[]>([])
const multiselect = ref(false)
const tagMap = computed(() => tagCounts(data.items))
const tagNames = computed(() => [...tagMap.value.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN')))
const suggestions = computed(() => [...tagNames.value].sort((a, b) => tagMap.value.get(b)! - tagMap.value.get(a)!))
const filtered = computed(() => findIdeas(data.items, section.value, query.value, kind.value, data.order))
const today = ref(dayKey())
const yesterday = computed(() => offset(today.value, -1))
const stamp = (i: Idea) => data.order === '最近修改' ? i.updated : i.created
function dayLabel(ts: number) {
  const key = dayKey(new Date(ts))
  if (key === today.value) return '今天'
  if (key === yesterday.value) return '昨天'
  return key.slice(0, 4) === today.value.slice(0, 4) ? shortDate(ts) : key
}
const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
const visible = computed(() => filtered.value.slice(0, page.value).map(item => ({
  item, day: dayLabel(stamp(item)), clock: time.format(stamp(item)),
})))
const picked = computed(() => {
  const keys = new Set(selected.value)
  return data.items.filter(i => keys.has(i.id))
})
const moveTo = ref('')
const newTags = ref('')
const bulk = ref('')
const dropping = ref(false)
const working = ref(false)
const canRecord = computed(() => !working.value && (!!memo.value.trim() || (!!attachment.value && !asCode.value)))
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
  return key.startsWith('#') ? tagMap.value.get(key.slice(1)) || 0 : counts.value.get(key) || 0
}
async function changeTag(deleting = false) {
  const tag = currentTag.value
  const next = deleting ? '' : changing.value
  if (deleting) {
    if (!await confirmAction('删除标签「' + tag + '」？', '同时移除子标签，保留相关灵感和正文中的文字。')) return
  } else if (!next || tags(next)[0] !== next) return notify('请输入单个标签名，不含空格或分隔符', true)
  if (!renameTag(data.items, tag, next)) return notify('改名后有子标签超过 32 个字符', true)
  tagDraft.value = undefined
  show(next ? '#' + next : '全部灵感')
}
function resetSelection() {
  selected.value = []
  multiselect.value = false
  bulk.value = ''
}
usePageHistory(() => [section.value, kind.value, query.value], ([key, type, text]) => {
  section.value = key
  kind.value = type
  query.value = text
}, {
  samePage: (a, b) => a[0] === b[0] && a[1] === b[1],
  valid: ([key]) => Object.hasOwn(sections, key) || folders.value.has(key) || (key.startsWith('#') && count(key) > 0),
})
function show(key: string) {
  preview.value = undefined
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
function revealNew() {
  query.value = kind.value = ''
  document.querySelector('.idea-scroll')?.scrollTo(0, 0)
}
function save(item: Idea) {
  const index = data.items.findIndex(i => i.id === item.id)
  if (index < 0) data.items.unshift(item)
  else data.items[index] = item
  edit.value = undefined
  if ((!inSection(item, section.value) && index < 0) || (currentTag.value && !count(section.value))) show('全部灵感')
  if (index < 0) {
    revealNew()
    notify('已收集')
  }
}
function clickCard(item: Idea) {
  if (multiselect.value || trash.value) toggle(item)
  else preview.value = item
}
function browse(n: number) {
  const items = filtered.value
  const index = items.indexOf(preview.value!)
  preview.value = items[(index + n + items.length) % items.length]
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
async function record() {
  if (!canRecord.value) return
  const content = asCode.value ? { body: memo.value, url: '', tags: [] } : memoContent(memo.value)
  if (content.url) {
    const key = linkKey(content.url)
    const duplicate = data.items.find(i => !i.deleted && linkKey(i.url) === key)
    if (duplicate) {
      notify('已收集过这个链接')
      preview.value = duplicate
      return
    }
  }
  const item = draft(asCode.value ? '代码' : content.url ? '链接' : attachment.value ? '图片' : '文字')
  item.body = content.body
  item.url = content.url
  item.tags = [...new Set([...item.tags, ...content.tags])]
  const file = attachment.value
  if (file) {
    working.value = true
    try {
      item.image = (await importImage(file)).src
      if (item.kind === '图片') item.title = file.name.replace(/\.[^.]+$/, '')
    } catch (e) { fail(e); return } finally { working.value = false }
  }
  save(item)
  memo.value = ''
  attachment.value = undefined
  asCode.value = false
  await nextTick()
  input.value?.focus()
}
async function images(files: File[]) {
  if (!files.length) return
  if (attachment.value) return notify('请先保存或移除已添加的图片')
  if (files.length === 1) {
    attachment.value = files[0]
    input.value?.focus()
    return
  }
  working.value = true
  try {
    const items: Idea[] = []
    for (const file of files) {
      const item = draft('图片')
      item.image = (await importImage(file)).src
      item.title = file.name.replace(/\.[^.]+$/, '')
      items.push(item)
    }
    data.items.unshift(...items)
    if (!inSection(items[0], section.value)) show('全部灵感')
    revealNew()
    notify('已收集 ' + items.length + ' 张图片')
  } catch (e) { fail(e) } finally { working.value = false }
}
async function collect(text: string, files: File[]) {
  if (working.value || (!files.length && !text.trim())) return
  if (trash.value || section.value === '已归档') show('全部灵感')
  resetSelection()
  await nextTick()
  if (files.length) return images(files)
  input.value?.insert(text)
}
function paste(e: ClipboardEvent) {
  if (!e.clipboardData || editingText(e.target) || document.querySelector('dialog:modal')) return
  e.preventDefault()
  collect(e.clipboardData.getData('text/plain'), Array.from(e.clipboardData.files))
}
function pasteImage(e: ClipboardEvent) {
  const files = e.clipboardData?.files
  if (!files?.length) return
  e.preventDefault()
  e.stopPropagation()
  collect('', Array.from(files))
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
  if (e.key === 'n' && !e.metaKey && !e.ctrlKey && input.value) {
    e.preventDefault()
    input.value.focus()
  }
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
const dateTimer = window.setInterval(() => { today.value = dayKey() }, 60_000)
onMounted(() => { window.addEventListener('paste', paste); window.addEventListener('keydown', keydown) })
onUnmounted(() => { clearInterval(dateTimer); window.removeEventListener('paste', paste); window.removeEventListener('keydown', keydown) })
onWidget(({ action, id }) => {
  show('全部灵感')
  if (action === 'new') {
    if (id === '文字' || id === '链接' || id === '图片' || id === '代码') edit.value = draft(id)
    return
  }
  const idea = data.items.find(i => i.id === id && !i.deleted)
  if (idea) preview.value = idea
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
      <div v-if="tagNames.length" class="rail-label">标签</div>
      <button v-for="tag in tagNames" :key="'#' + tag" class="rail-link" :aria-current="currentTag === tag"
        :title="'#' + tag" :style="{ paddingLeft: 11 + Math.min(4, tag.split('/').length - 1) * 13 + 'px' }"
        @click="show('#' + tag); collapse()">
        <Hash /><span class="cut">{{ tag.split('/').at(-1) || tag }}</span><small>{{ tagMap.get(tag) }}</small>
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
      <GlassTrack class="toggle-set" aria-label="灵感视图">
        <button :aria-pressed="timeline" @click="data.layout = 'list'"><List />随手记</button>
        <button :aria-pressed="!timeline" @click="data.layout = 'grid'"><Grid2X2 />灵感墙</button>
      </GlassTrack>
    </template>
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
      <div :class="{ timeline }">
        <div v-if="!trash && section !== '已归档' && !multiselect" class="composer tile" :inert="working"
          @keydown.ctrl.enter.prevent="!$event.isComposing && record()" @keydown.meta.enter.prevent="!$event.isComposing && record()"
          @paste="pasteImage">
          <MemoInput ref="input" v-model="memo" compact :tags="suggestions" :code="asCode" :class="{ mono: asCode }" />
          <div v-if="attachment" class="line attachment">
            <Image /><span class="cut">{{ attachment.name }}</span>
            <button class="icon-btn small" title="移除附件" @click="attachment = undefined"><X /></button>
          </div>
          <div class="line tools">
            <button class="icon-btn" title="添加标签" :disabled="asCode" @click="input?.hash()"><Hash /></button>
            <button class="icon-btn" title="添加图片" :disabled="working || !!attachment" @click="pickFiles(imageTypes, true).then(images)"><ImagePlus /></button>
            <button class="icon-btn" title="代码片段" :aria-pressed="asCode" @click="asCode = !asCode; input?.focus()"><CodeXml /></button>
            <button class="icon-btn" title="详细收集" aria-label="收集灵感" @click="edit = draft('文字')"><Plus /></button>
            <span v-if="currentTag" class="cut accent">#{{ currentTag }}</span>
            <span class="grow" />
            <button class="action solid" :disabled="!canRecord" title="Ctrl / ⌘ + Enter" @click="record">
              <ArrowUp />保存
            </button>
          </div>
        </div>
        <div class="idea-tools line wrap">
          <GlassTrack class="toggle-set" aria-label="类型筛选">
            <button v-for="t in ['', ...types]" :key="t" :aria-pressed="kind === t" @click="kind = t">{{ t || '全部' }}</button>
          </GlassTrack>
          <span class="grow" />
          <select v-model="data.order" aria-label="排序">
            <option v-for="o in ['最近收集', '最近修改', '最早收集', '标题']" :key="o">{{ o }}</option>
          </select>
          <button class="icon-btn quiet" title="批量选择" :aria-pressed="multiselect" @click="multiselect ? resetSelection() : multiselect = true"><CheckSquare /></button>
        </div>
        <div v-if="filtered.length" :class="timeline ? 'ideas-list' : 'ideas-grid'">
          <template v-for="({ item: i, day, clock }, index) in visible" :key="i.id">
            <h3 v-if="timeline && data.order !== '标题' && day !== visible[index - 1]?.day" class="day">{{ day }}</h3>
            <article class="idea" :class="{ picked: selected.includes(i.id), note: i.kind === '文字' && !i.image }"
              :style="{ '--tone': i.color }" tabindex="0" :draggable="!trash"
              @dragstart="dragged = i.id; $event.dataTransfer?.setData('text/plain', i.url || i.body || i.title)"
              @dragend="dragged = targetFolder = ''" @click="clickCard(i)" @keydown.enter.self.prevent="clickCard(i)"
              @keydown.space.self.prevent="clickCard(i)">
              <time v-if="timeline" class="num">{{ data.order === '标题' ? shortDate(i.created) : clock }}</time>
              <button v-if="i.image" type="button" class="thumbnail" :title="multiselect || trash ? '选择灵感' : '预览图片'"
                @click.stop="openPicture(i)"><img loading="lazy" :src="i.image" :alt="i.title" draggable="false" /></button>
              <div class="idea-body stack grow">
                <h3 v-if="i.title">{{ i.title }}</h3>
                <IdeaText :item="i" @tag="multiselect ? toggle(i) : show('#' + $event)" />
                <p v-if="!i.body && i.description" class="description subtle">{{ i.description }}</p>
                <button v-if="i.url" class="line website" :class="{ untitled: !i.title }" title="打开网页" @click.stop="openLink(i.url)">
                  <Link2 /><span class="cut">{{ i.title ? hostname(i.url) : i.url }}</span><SquareArrowOutUpRight />
                </button>
                <small v-if="i.folder && !currentFolder" class="line subtle"><Folder /><span class="cut">{{ folders.get(i.folder)?.name }}</span></small>
              </div>
              <div class="actions line" @click.stop>
                <template v-if="trash">
                  <button class="icon-btn small" title="恢复" @click="mark([i], 'deleted', false)"><RotateCcw /></button>
                  <button class="icon-btn small warn" title="彻底删除" @click="erase([i])"><Trash2 /></button>
                </template>
                <template v-else-if="!multiselect">
                  <button class="icon-btn small" title="编辑灵感" @click="edit = copyOf(i)"><Pencil /></button>
                  <button class="icon-btn small" title="复制" @click="copyText(i.url || i.body || i.title)"><Clipboard /></button>
                  <button class="icon-btn small" title="收藏" :class="{ accent: i.favorite }"
                    @click="i.favorite = !i.favorite"><Bookmark :fill="i.favorite ? 'currentColor' : 'none'" /></button>
                </template>
              </div>
              <button v-if="multiselect" class="selector" aria-label="选择灵感" @click.stop="toggle(i)">
                <Check v-if="selected.includes(i.id)" />
              </button>
            </article>
          </template>
        </div>
        <button v-if="filtered.length > page" class="action more" @click="page += 60">加载更多</button>
        <div v-if="!filtered.length" class="blank-slate">
          <Inbox /><h3>{{ query || kind ? '没有匹配的灵感' : '这里还没有灵感' }}</h3>
          <button v-if="query || kind" class="action" @click="query = kind = ''">清除筛选</button>
          <p v-else-if="!data.items.length">写下第一条随手记，或把图片拖到这里。</p>
        </div>
      </div>
    </div>
    <div v-if="dropping" class="drop-shade"><Image />松开以收集</div>
  </Desk>
  <ImagePreview v-if="gallery" v-bind="gallery" @close="gallery = undefined" />
  <IdeaPreview v-if="preview" :key="preview.id" :item="preview" :multiple="filtered.length > 1 && filtered.includes(preview)"
    :pictures="filtered.includes(preview) ? filtered.filter(i => i.image) : [preview]"
    @tag="show('#' + $event)" @close="preview = undefined" @step="browse" @edit="edit = copyOf(preview); preview = undefined" />
  <Collector v-if="edit" :key="edit.id" :item="edit" :library="data" :tag-names="suggestions" @save="save" @close="edit = undefined"
    @duplicate="edit = copyOf($event)" @folder="group()" @remove="mark([edit], 'deleted', true)" @archive="mark([edit], 'archived', !edit.archived)" />
  <DeskDialog v-if="tagDraft !== undefined" title="编辑标签" :submit="merging ? '合并标签' : '保存'"
    :draft="tagDraft" :disabled="!changing || changing === currentTag" @close="tagDraft = undefined" @submit="changeTag()">
    <input v-model="tagDraft" maxlength="32" aria-label="标签名称" required autofocus />
    <small v-if="merging" class="subtle">已存在同名标签，合并后每条灵感只保留一个「{{ changing }}」。</small>
    <template #footer><button type="button" class="warn" @click="changeTag(true)">删除标签</button></template>
  </DeskDialog>
  <DeskDialog v-if="editingFolder" :title="data.folders.some(f => f.id === editingFolder!.id) ? '编辑收藏夹' : '新建收藏夹'"
    submit="保存" :draft="editingFolder" :disabled="!editingFolder.name.trim()" @submit="saveGroup" @close="editingFolder = undefined">
    <input v-model="editingFolder.name" maxlength="60" placeholder="收藏夹名称" required autofocus />
    <div class="line wrap">
      <button v-for="(c, index) in colors" :key="c" type="button" class="icon-btn" :style="{ background: c, color: 'white' }"
        :aria-label="'颜色 ' + (index + 1)" @click="editingFolder.color = c"><Check v-if="editingFolder.color === c" /></button>
    </div>
    <template #footer>
      <button v-if="data.folders.some(f => f.id === editingFolder!.id)" type="button" class="warn" @click="removeGroup(editingFolder)">删除收藏夹</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="bulk" :title="bulk" submit="应用" :draft="[moveTo, newTags]" @submit="applyBulk"
    @close="bulk = moveTo = newTags = ''">
    <select v-if="bulk === '移动到收藏夹'" v-model="moveTo" aria-label="收藏夹">
      <option value="">无收藏夹</option><option v-for="f in data.folders" :key="f.id" :value="f.id">{{ f.name }}</option>
    </select>
    <input v-else v-model="newTags" placeholder="输入标签，用空格分隔" autofocus required />
  </DeskDialog>
</template>

<style scoped src="./ideas.css"></style>
