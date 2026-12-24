<script setup lang="ts">
import { useNavigation } from '../../packages/sdk/navigation'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { FolderLock, LockKeyhole, LockKeyholeOpen, Upload } from 'lucide-vue-next'
import { notebookStorage, unlockFolder, type PrivateFolder } from './privateFolder'
import { dayKey, offset } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DatePicker from '../plan/DatePicker.vue'
import { firstBook, label, moveFolder, newNote, plain, references, tasks, type Book, type Note } from './book'
import { cover, covers, names, readPhoto } from './art'
import I from './NoteIcon.vue'
import Writer from './Writer.vue'
import AnnualReview from './AnnualReview.vue'
import './notebook.css'

const props = defineProps<{ items: Book[]; save: (rows: Book[]) => Promise<boolean> }>()
const book = reactive(props.items[0] ?? firstBook())
const storage = notebookStorage(book, props.save)
const unlocked = ref<PrivateFolder>()
const notes = computed(() => unlocked.value?.notes ?? book.notes)
const live = computed(() => notes.value.filter(n => !n.deleted).sort((a, b) => b.changed - a.changed))
const recent = computed(() => live.value.slice(0, 8))
const destinations = [
  { id: 'all', name: '全部文档', icon: 'cards', color: '#4985ef' },
  { id: 'daily', name: '每日笔记', icon: 'calendar', color: '#e16068' },
  { id: 'annual', name: '年度笔记', icon: 'spark', color: '#9b70de' },
  { id: 'tasks', name: '任务', icon: 'tasks', color: '#23a58d' },
  { id: 'stars', name: '星标文档', icon: 'star', color: '#eaaa2b' },
]
let position = 0
const visit = (id: string) => ({ id, position: position++ })
const trail = ref([visit('all')])
if (book.notes.some(n => n.id === book.current && !n.deleted)) trail.value.push(visit(book.current))
const cursor = ref(trail.value.length - 1)
const route = computed(() => trail.value[cursor.value].id)
const year = ref(new Date().getFullYear())
const autoComplete = ref(false)
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'lock') lock()
  if (type === 'notebook-completion') autoComplete.value = payload === true
}))
const note = computed(() => live.value.find(n => n.id === route.value))
const wide = computed(() => note.value?.wide ?? true)
const folder = computed(() => book.folders.find(f => route.value === 'f:' + f) ?? '')
const section = computed(() => {
  if (note.value) return note.value.day ? 'daily' : ''
  if (route.value.startsWith('q:')) return 'search'
  return ['private', 'trash', 'stars', 'tasks', 'annual'].includes(route.value) || folder.value ? route.value : 'all'
})
const trashLabel = computed(() => unlocked.value ? '加密文件夹 · 最近删除' : '最近删除')
const folderLabel = (name: string) => name === '加密文件夹' ? '加密文件夹（普通）' : name || '未分类'
const heading = computed(() => section.value === 'private' ? '加密文件夹'
  : section.value === 'trash' ? trashLabel.value : section.value === 'search' ? '搜索结果'
  : destinations.find(d => d.id === section.value)?.name ?? folderLabel(folder.value))
const query = ref('')
const matches = computed(() => {
  if (section.value === 'trash') return notes.value.filter(n => n.deleted)
  if (section.value === 'stars') return live.value.filter(n => n.star)
  if (section.value === 'search') {
    const key = query.value.trim().toLowerCase()
    return live.value.filter(n => (n.title + ' ' + plain(n.body)).toLowerCase().includes(key))
  }
  if (section.value.startsWith('f:')) return live.value.filter(n => n.folder === folder.value)
  return live.value
})
const taskGroups = computed(() => live.value.map(n => ({ note: n, rows: tasks(n.body) })).filter(g => g.rows.length))
const backlinks = computed(() => live.value.filter(n => note.value && n !== note.value && references(n.body, note.value.id)))
const search = ref<HTMLInputElement>()
const title = ref<HTMLTextAreaElement>()
const writer = ref<InstanceType<typeof Writer>>()
const scroll = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const modal = ref<'新建文件夹' | '重命名文件夹' | '删除文件夹' | '永久删除' | '移动到' | '设置文件夹密码' | '解锁加密文件夹' | '移出加密文件夹'>()
const password = ref('')
const repeat = ref('')
const busy = ref(false)
const error = ref('')
const passwordPrompt = computed(() => modal.value === '设置文件夹密码' || modal.value === '解锁加密文件夹')
const draft = ref('')
const target = ref<Note>()
const folderAction = computed(() => modal.value === '移出加密文件夹' ? '确认移出'
  : target.value ? '加密并移入' : modal.value === '设置文件夹密码' ? '设置密码' : '解锁')
const grid = ref(true)
const compact = matchMedia('(max-width: 730px)')
const sidebar = ref(!compact.matches)
const status = ref('')
const message = ref('')
const formatDate = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' })

let pending = Promise.resolve(true)
function save(changed?: Note) {
  if (changed) changed.changed = Date.now()
  status.value = '正在保存'
  const result = storage.save(unlocked.value).catch(() => false)
  pending = result
  result.then(ok => {
    if (result === pending) status.value = ok ? '' : '未保存，点击重试'
  })
}

let epoch = 0
let idle = 0
function activity() {
  if (!unlocked.value && !passwordPrompt.value) return
  clearTimeout(idle)
  idle = window.setTimeout(lock, 5 * 60 * 1000)
}
function resetDialog() {
  modal.value = target.value = undefined
  password.value = repeat.value = error.value = draft.value = ''
}
function lock() {
  if (!unlocked.value && !passwordPrompt.value) return
  epoch++
  clearTimeout(idle)
  dialog.value?.close()
  resetDialog()
  if (!unlocked.value) return
  closePopup()
  unlocked.value = undefined
  trail.value = [visit('all')]
  cursor.value = 0
  query.value = message.value = ''
}
function openPrivate(item?: Note) {
  if (unlocked.value) return show('private')
  ask(book.encrypted === undefined ? '设置文件夹密码' : '解锁加密文件夹', item)
  activity()
}
async function enterPrivate() {
  if (busy.value) return
  if (modal.value === '设置文件夹密码' && password.value !== repeat.value) {
    error.value = '两次输入的密码不一致'
    return
  }
  const version = epoch
  const item = target.value
  const leaving = modal.value === '移出加密文件夹'
  busy.value = true
  error.value = ''
  try {
    if (!await pending && (item || book.encrypted === undefined)) throw Error('请先重试保存未完成的更改')
    if (version !== epoch) return
    const folder = unlocked.value ?? await unlockFolder(password.value, book.encrypted)
    if (version !== epoch) return
    if (item || book.encrypted === undefined) await storage.transfer(folder, item, leaving ? draft.value : undefined)
    if (version !== epoch) return
    dialog.value?.close()
    if (leaving) {
      lock()
      show(item!.id)
    } else {
      unlocked.value = folder
      trail.value = [visit('all'), visit('private')]
      cursor.value = 1
      show(item?.id ?? 'private')
      activity()
    }
  } catch (e) {
    if (version === epoch) error.value = (e as Error).message
  } finally {
    password.value = repeat.value = ''
    busy.value = false
    if (error.value) nextTick(() => dialog.value?.querySelector('input')?.focus())
  }
}
function relocate(item: Note, name: string) {
  if (unlocked.value) {
    modal.value = '移出加密文件夹'
    draft.value = name
  } else {
    update(item, { folder: name })
    dialog.value?.close()
  }
}
function closePopup() {
  document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
}
function show(id: string, push = true) {
  if (unlocked.value && id !== 'private' && id !== 'trash' && !id.startsWith('q:') &&
      !unlocked.value.notes.some(n => n.id === id)) lock()
  closePopup()
  if (compact.matches) sidebar.value = false
  query.value = id.startsWith('q:') ? id.slice(2) : ''
  if (push && note.value && id === 'all' && trail.value[cursor.value - 1]?.id === id) {
    cursor.value--
  } else if (push && route.value !== id) {
    trail.value.splice(cursor.value + 1, Infinity, visit(id))
    cursor.value++
  }
  if (!unlocked.value && note.value && book.current !== id) {
    book.current = id
    save()
  }
  if (scroll.value) scroll.value.scrollTop = 0
}
useNavigation(() => cursor.value > 0, () => cursor.value < trail.value.length - 1, travel,
  () => trail.value[cursor.value].position)
function travel(step: number) {
  cursor.value += step
  show(route.value, false)
}
function add(item: Note, focus = true) {
  notes.value.push(item)
  if (unlocked.value) save()
  show(item.id)
  if (focus) nextTick(() => title.value?.focus())
}
function create() {
  add(newNote(note.value?.folder ?? folder.value))
}
function daily(day = dayKey()) {
  if (unlocked.value) lock()
  const existing = book.notes.find(n => n.day === day)
  if (existing?.deleted) {
    show('trash')
    notify('这一天的笔记在「最近删除」中，可以恢复。')
    return
  }
  const item = existing ?? newNote('', day)
  if (!existing) book.notes.push(item)
  show(item.id)
  if (!existing) nextTick(() => writer.value?.focus())
}
function update(n: Note, patch: Partial<Note>) {
  Object.assign(n, patch)
  save(n)
}
function duplicate(n: Note) {
  const item = { ...JSON.parse(JSON.stringify(n)), id: crypto.randomUUID(), day: undefined,
    title: label(n) + ' 副本', star: false, changed: Date.now() }
  add(item, false)
}
function trash(n: Note) {
  n.deleted = true
  if (!unlocked.value) book.current = ''
  show(unlocked.value ? 'private' : n.folder ? 'f:' + n.folder : 'all')
  save(n)
}
function restore(n: Note) {
  n.deleted = false
  if (unlocked.value) save()
  show(n.id)
}
function ask(action: typeof modal.value, n?: Note) {
  closePopup()
  target.value = n
  modal.value = action
  draft.value = action === '重命名文件夹' ? folder.value : ''
  nextTick(() => {
    dialog.value!.showModal()
    dialog.value!.querySelector('input')?.select()
  })
}
function confirm() {
  const name = draft.value.trim()
  if (modal.value === '永久删除') notes.value.splice(notes.value.indexOf(target.value!), 1)
  else if (modal.value === '新建文件夹') book.folders.push(name)
  else moveFolder(book, folder.value, name)
  if (modal.value !== '永久删除') show(name ? 'f:' + name : 'all')
  dialog.value!.close()
  save()
}
const duplicateName = computed(() => draft.value.trim() === '加密文件夹' || book.folders.includes(draft.value.trim()))
function runSearch() {
  const value = query.value.trim()
  if (value) {
    if (section.value !== 'search') {
      trail.value.splice(cursor.value + 1, Infinity, visit('q:' + value))
      cursor.value++
    } else trail.value[cursor.value].id = 'q:' + value
    if (scroll.value) scroll.value.scrollTop = 0
  } else if (section.value === 'search') travel(-1)
}
function shortcut(e: KeyboardEvent) {
  if (busy.value || e.isComposing || document.querySelector('dialog[open], :popover-open')) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
    e.preventDefault()
    create()
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    sidebar.value = true
    nextTick(() => search.value?.select())
  }
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (query.value) {
      query.value = ''
      runSearch()
    } else if (compact.matches) sidebar.value = false
  }
}
function menuKey(e: KeyboardEvent) {
  const grid = (e.target as HTMLElement).closest('.cover-grid')
  const step = grid ? { ArrowDown: 3, ArrowUp: -3, ArrowRight: 1, ArrowLeft: -1 }[e.key]
    : { ArrowDown: 1, ArrowUp: -1 }[e.key]
  if (!step) return
  const rows = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button, input'))
  const i = rows.indexOf(document.activeElement as HTMLElement)
  e.preventDefault()
  rows[(i + step + rows.length) % rows.length]?.focus()
}
let timeout = 0
function notify(text: string) {
  message.value = text
  clearTimeout(timeout)
  timeout = window.setTimeout(() => message.value = '', 3600)
}
function roomFor(src: string) {
  const extra = unlocked.value ? Math.ceil(src.length / 3) * 4 : src.length
  if (JSON.stringify(book).length + extra < 1999000) return true
  notify('笔记本剩余空间不足，请换一张较小的图片。')
  return false
}
async function changeCover(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0], current = note.value
  if (!file || !current) return
  input.value = ''
  try {
    const src = await readPhoto(file)
    if (roomFor(src)) update(current, { cover: src })
  } catch { notify('无法读取这张图片') }
}
function resize() { sidebar.value = !compact.matches }
onMounted(() => {
  if (!props.items.length) save()
  window.addEventListener('keydown', shortcut)
  window.addEventListener('keydown', activity)
  window.addEventListener('pointerdown', activity)
  compact.addEventListener('change', resize)
})
onUnmounted(() => {
  clearTimeout(timeout)
  clearTimeout(idle)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('keydown', activity)
  window.removeEventListener('pointerdown', activity)
  compact.removeEventListener('change', resize)
})
onWidget(({ action, id }) => {
  if (busy.value) return
  if (action === 'daily') daily()
  else if (action === 'new') create()
  else if (id && live.value.some(n => n.id === id)) show(id)
})
</script>

<template>
  <div class="notebook">
    <div v-if="sidebar" class="shade" @click="sidebar = false"></div>
    <aside v-if="sidebar" class="library" :inert="busy">
      <div class="r library-top">
        <img src="./icon.png" width="25" alt="" />
        <strong class="sp">笔记本</strong>
        <button title="新建文档" aria-label="新建文档" class="square blue" @click="create"><I name="edit" :size="20" /></button>
      </div>
      <label class="r finder">
        <I name="search" :size="16" />
        <input :key="unlocked ? 'private' : 'public'" ref="search" v-model="query" :placeholder="unlocked ? '搜索加密文件夹' : '搜索'" aria-label="搜索笔记" @input="runSearch"
          @keydown.enter="matches[0] && show(matches[0].id)" />
        <button v-if="query" title="清除搜索" @click="query = ''; runSearch()"><I name="close" :size="14" /></button>
      </label>
      <div class="library-body">
        <GlassTrack class="links" aria-label="笔记导航">
          <button v-for="d in destinations" :key="d.id" :aria-pressed="section === d.id"
            @click="d.id === 'daily' ? daily() : show(d.id)">
            <I :name="d.icon" :style="{ color: d.color }" />{{ d.name }}
          </button>
        </GlassTrack>
        <div class="r subhead">
          <span class="sp">文件夹</span>
          <button v-if="!unlocked" class="square" title="新建文件夹" @click="ask('新建文件夹')"><I name="plus" :size="16" /></button>
        </div>
        <GlassTrack class="links" aria-label="文件夹">
          <button aria-label="加密文件夹" :aria-pressed="!!unlocked" @click="openPrivate()">
            <LockKeyholeOpen v-if="unlocked" :size="17" class="blue" />
            <FolderLock v-else :size="18" class="blue" />
            <span class="sp cut">加密文件夹</span><small v-if="unlocked">{{ live.length }}</small>
          </button>
          <button v-for="f in book.folders" :key="f" :aria-pressed="section === 'f:' + f" @click="show('f:' + f)">
            <I name="folder" class="blue" /><span class="sp cut">{{ folderLabel(f) }}</span>
            <small>{{ book.notes.filter(n => !n.deleted && n.folder === f).length }}</small>
          </button>
        </GlassTrack>
        <div class="r subhead">{{ unlocked ? '加密文件夹 · 最近编辑' : '最近编辑' }}</div>
        <GlassTrack class="links recent" aria-label="最近编辑">
          <button v-for="item in recent" :key="item.id" :aria-pressed="note === item" @click="show(item.id)">
            <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" />
            <I v-else :name="item.day ? 'calendar' : 'file'" />
            <span class="cut">{{ label(item) }}</span>
          </button>
        </GlassTrack>
      </div>
      <button class="r bin" :aria-pressed="section === 'trash'" @click="show('trash')"><I name="trash" :size="16" />{{ trashLabel }}</button>
    </aside>
    <main :inert="busy" :data-paper="note?.paper" :class="{ 'annual-page': section === 'annual' }">
      <div class="r ribbon">
        <button class="square" :title="sidebar ? '收起侧栏' : '展开侧栏'" @click="sidebar = !sidebar"><I name="panel" /></button>
        <GlassTrack actions aria-label="浏览历史">
          <button title="后退" :disabled="!cursor" @click="travel(-1)"><I name="left" :size="16" /></button>
          <button title="前进" :disabled="cursor === trail.length - 1" @click="travel(1)"><I name="right" :size="16" /></button>
        </GlassTrack>
        <div class="r sp crumbs">
          <template v-if="note">
            <button v-if="unlocked" class="cut" @click="show('private')">加密文件夹</button>
            <button v-else class="cut" @click="show(note.folder ? 'f:' + note.folder : 'all')">{{ note.folder ? folderLabel(note.folder) : '全部文档' }}</button>
            <I name="right" :size="13" />
            <span class="cut">{{ label(note) }}</span>
          </template>
          <span v-else class="cut">{{ heading }}</span>
        </div>
        <div v-if="section === 'annual'" id="annual-tools"></div>
        <button v-if="status.startsWith('未')" class="danger" @click="save()">{{ status }}</button>
        <button v-if="unlocked" class="r lock-folder" title="锁定加密文件夹" @click="lock">
          <LockKeyhole :size="15" />锁定
        </button>
        <template v-if="note">
          <button class="square" :title="note.star ? '取消星标' : '添加星标'" :class="{ starred: note.star }"
            @click="update(note, { star: !note.star })"><I name="star" /></button>
          <button class="square" title="文档样式" popovertarget="appearance"><I name="brush" :size="19" /></button>
          <button class="square" title="更多操作" popovertarget="options"><I name="more" :size="20" /></button>
          <div id="options" class="menu-panel options" popover @keydown="menuKey" @click="closePopup">
            <button @click="ask('移动到', note)"><I name="folder" />移动到</button>
            <button @click="duplicate(note)"><I name="copy" />创建副本</button>
            <button class="danger" @click="trash(note)"><I name="trash" />移到最近删除</button>
          </div>
          <div id="appearance" popover class="menu-panel appearance" @keydown="menuKey">
            <strong>文档样式</strong>
            <div class="r subhead cover-tools">
              <span class="sp">封面</span>
              <button title="无封面" :aria-pressed="!note.cover" @click="update(note, { cover: '' })">无封面</button>
              <label title="上传封面"><Upload :size="13" />上传<input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传封面" @change="changeCover" /></label>
            </div>
            <div class="swatches cover-grid" role="group" aria-label="内置封面">
              <button v-for="(src, key) in covers" :key="key" :title="names[key]" :aria-pressed="note.cover === key"
                @click="update(note, { cover: key })"><img :src="src" alt="" /></button>
            </div>
            <div class="r subhead">纸张</div>
            <div class="r swatches">
              <button v-for="paper in ['默认', '暖白', '薄荷', '晴蓝', '丁香']" :key="paper" :data-paper="paper"
                :title="paper" :aria-pressed="(note.paper || '默认') === paper" @click="update(note, { paper })">Aa</button>
            </div>
            <div class="r subhead">字体</div>
            <GlassTrack class="viewtoggle" aria-label="字体">
              <button v-for="font in ['默认', '衬线', '等宽']" :key="font" :data-font="font"
                :aria-pressed="(note.font || '默认') === font" @click="update(note, { font })">{{ font }}</button>
            </GlassTrack>
            <button class="r" :aria-pressed="wide" @click="update(note, { wide: !wide })">
              <I name="expand" :size="16" /><span class="sp">宽版页面</span><I v-if="wide" name="check" />
            </button>
          </div>
        </template>
        <button v-if="!sidebar" class="square blue" title="新建文档" @click="create"><I name="edit" /></button>
      </div>
      <AnnualReview v-if="section === 'annual'" v-model:year="year" :notes="book.notes" @open="show" @create="create" />
      <div v-else ref="scroll" class="page-scroll">
        <article v-if="note" :key="(unlocked ? 'private:' : '') + note.id" :class="{ wide }">
          <div v-if="note.day" class="r journal">
            <DatePicker :model-value="note.day" @update:model-value="daily" />
            <GlassTrack actions>
              <button title="前一天" @click="daily(offset(note.day, -1))"><I name="left" :size="15" /></button>
              <button @click="daily()">今天</button>
              <button title="后一天" @click="daily(offset(note.day, 1))"><I name="right" :size="15" /></button>
            </GlassTrack>
          </div>
          <button v-if="cover(note.cover)" class="hero-cover" title="更换封面" popovertarget="appearance">
            <img :src="cover(note.cover)" :data-cover="note.cover && note.cover in covers ? note.cover : undefined" alt="" />
          </button>
          <div :data-font="note.font">
            <textarea ref="title" v-model="note.title" rows="1" aria-label="文档标题" placeholder="无标题文档"
              @input="save(note)" @keydown.enter="!$event.isComposing && ($event.preventDefault(), writer?.focus())" />
            <Writer ref="writer" :note="note" :notes="live" :room-for="roomFor" :auto-complete="autoComplete && !unlocked" @change="update(note, { body: $event })"
              @open="show" @notify="notify" @child="add" />
          </div>
          <div v-if="backlinks.length" class="references">
            <div class="subhead">引用此文档</div>
            <button v-for="n in backlinks" :key="n.id" class="cut" @click="show(n.id)"><I name="quote" />{{ label(n) }}</button>
          </div>
        </article>
        <section v-else class="collection">
          <div class="r collection-head">
            <h1 class="sp cut">{{ heading }}</h1>
            <template v-if="folder">
              <button class="square" title="重命名文件夹" @click="ask('重命名文件夹')"><I name="edit" /></button>
              <button class="square" title="删除文件夹" @click="ask('删除文件夹')"><I name="trash" /></button>
            </template>
            <template v-if="section !== 'tasks' && section !== 'trash'">
              <GlassTrack class="viewtoggle" aria-label="文档布局">
                <button title="卡片" :aria-pressed="grid" @click="grid = true"><I name="grid" :size="16" /></button>
                <button title="列表" :aria-pressed="!grid" @click="grid = false"><I name="list" :size="16" /></button>
              </GlassTrack>
              <button class="btn primary" @click="create"><I name="plus" :size="16" />新建</button>
            </template>
          </div>
          <template v-if="section === 'tasks'">
            <p v-if="!taskGroups.length" class="vacant">暂无任务</p>
            <div v-for="g in taskGroups" :key="g.note.id" class="group-tasks">
              <button class="r" @click="show(g.note.id)">{{ label(g.note) }} <I name="right" :size="14" /></button>
              <label v-for="(row, index) in g.rows" :key="index" class="r">
                <input v-model="row.attrs!.checked" type="checkbox" @change="save(g.note)" />
                <span>{{ plain(row.content![0]) || '未命名任务' }}</span>
              </label>
            </div>
          </template>
          <div v-else-if="section === 'private' && !matches.length" class="vacant private-empty">
            <FolderLock :size="42" :stroke-width="1.4" />
            <p>这里还没有加密文档</p>
            <button class="blue" @click="create">新建加密文档</button>
          </div>
          <p v-else-if="!matches.length" class="vacant">{{ section === 'search' ? '没有匹配的文档' : '暂无文档' }}</p>
          <div v-else-if="section === 'trash'">
            <div v-for="row in matches" :key="row.id" class="r removed">
              <I name="file" /><span class="cut sp">{{ label(row) }}</span>
              <button class="blue" @click="restore(row)">恢复</button>
              <button class="danger" @click="ask('永久删除', row)">永久删除</button>
            </div>
          </div>
          <div v-else :class="grid ? 'gallery' : 'rows'">
            <button v-for="row in matches" :key="row.id" class="preview" :data-paper="row.paper" @click="show(row.id)">
              <img v-if="cover(row.cover)" :src="cover(row.cover)" alt="" />
              <div class="sp">
                <div class="r"><strong class="cut">{{ label(row) }}</strong><I v-if="row.star" class="starred" name="star" :size="14" /></div>
                <p>{{ plain(row.body) }}</p>
              </div>
              <small>{{ formatDate.format(row.changed) }}</small>
            </button>
          </div>
        </section>
      </div>
    </main>
    <dialog ref="dialog" @close="resetDialog" @cancel="busy && $event.preventDefault()">
      <h3 class="r"><FolderLock v-if="passwordPrompt" class="blue" :size="20" />{{ modal }}</h3>
      <div v-if="modal === '移动到' && target" class="places">
        <button v-if="!unlocked" class="r" @click="openPrivate(target)">
          <FolderLock class="blue" :size="18" />加密文件夹
        </button>
        <button v-for="f in ['', ...book.folders]" :key="f" class="r" @click="relocate(target!, f)">
          <I name="folder" /><span class="sp cut">{{ folderLabel(f) }}</span><I v-if="!unlocked && f === target.folder" name="check" />
        </button>
      </div>
      <form v-else-if="passwordPrompt || modal === '移出加密文件夹'" class="folder-password" @submit.prevent="enterPrivate">
        <template v-if="passwordPrompt">
          <p v-if="target">将「{{ label(target) }}」移入加密文件夹。{{ target.day ? '移入后将不再作为每日笔记。' : '' }}</p>
          <input v-model="password" type="password" aria-label="文件夹密码" placeholder="文件夹密码" autofocus
            autocomplete="off" required :disabled="busy" />
          <template v-if="modal === '设置文件夹密码'">
            <input v-model="repeat" type="password" aria-label="确认密码" placeholder="确认密码" autocomplete="off" required :disabled="busy" />
            <small>密码至少 12 个字符，忘记后无法恢复。</small>
          </template>
        </template>
        <p v-else-if="target">将「{{ label(target) }}」移到「{{ folderLabel(draft) }}」后，文档将以明文保存。</p>
        <small v-if="error" role="alert" class="danger">{{ error }}</small>
        <div class="r">
          <button type="button" class="btn" :disabled="busy" @click="dialog?.close()">取消</button>
          <button class="btn primary" :disabled="busy">{{ busy ? '处理中…' : folderAction }}</button>
        </div>
      </form>
      <form v-else @submit.prevent="confirm">
        <p v-if="modal === '永久删除' && target">永久删除「{{ label(target) }}」后无法恢复。</p>
        <p v-else-if="modal === '删除文件夹'">删除「{{ folder }}」后，文档将保留在「全部文档」中。</p>
        <template v-else>
          <input v-model="draft" aria-label="文件夹名称" placeholder="文件夹名称" autofocus />
          <small v-if="duplicateName && draft.trim() !== folder" class="danger">该文件夹已存在</small>
        </template>
        <div class="r">
          <button type="button" class="btn" @click="dialog?.close()">取消</button>
          <button v-if="modal === '永久删除' || modal === '删除文件夹'" class="btn danger">确认删除</button>
          <button v-else class="btn primary" :disabled="!draft.trim() || duplicateName">确定</button>
        </div>
      </form>
    </dialog>
    <div v-if="message" role="status" class="toast">{{ message }}</div>
  </div>
</template>
