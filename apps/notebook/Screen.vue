<script setup lang="ts">
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { dayKey, offset } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DatePicker from '../plan/DatePicker.vue'
import { firstBook, label, moveFolder, newNote, plain, references, tasks, type Book, type Note } from './book'
import { cover, covers, names, readPhoto } from './art'
import I from './NoteIcon.vue'
import Writer from './Writer.vue'
import './notebook.css'

const props = defineProps<{ items: Book[]; save: (rows: Book[]) => Promise<boolean> }>()
const book = reactive(props.items[0] ?? firstBook())
const live = computed(() => book.notes.filter(n => !n.deleted).sort((a, b) => b.changed - a.changed))
const recent = computed(() => live.value.slice(0, 8))
const destinations = [
  { id: 'all', name: '全部文档', icon: 'cards', color: '#4985ef' },
  { id: 'daily', name: '每日笔记', icon: 'calendar', color: '#e16068' },
  { id: 'tasks', name: '任务', icon: 'tasks', color: '#23a58d' },
  { id: 'stars', name: '星标文档', icon: 'star', color: '#eaaa2b' },
]
const trail = ref([book.current || 'all'])
const cursor = ref(0)
const route = computed(() => trail.value[cursor.value])
const note = computed(() => live.value.find(n => n.id === route.value))
const folder = computed(() => book.folders.find(f => route.value === 'f:' + f) ?? '')
const section = computed(() => {
  if (note.value) return note.value.day ? 'daily' : ''
  if (route.value.startsWith('q:')) return 'search'
  return ['trash', 'stars', 'tasks'].includes(route.value) || folder.value ? route.value : 'all'
})
const heading = computed(() => section.value === 'trash' ? '最近删除' : section.value === 'search' ? '搜索结果'
  : destinations.find(d => d.id === section.value)?.name ?? folder.value)
const query = ref('')
const matches = computed(() => {
  if (section.value === 'trash') return book.notes.filter(n => n.deleted)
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
const modal = ref<'新建文件夹' | '重命名文件夹' | '删除文件夹' | '永久删除' | '移动到'>()
const draft = ref('')
const target = ref<Note>()
const grid = ref(true)
const compact = matchMedia('(max-width: 730px)')
const sidebar = ref(!compact.matches)
const status = ref('')
const message = ref('')
const formatDate = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' })

let sequence = 0
async function save(changed?: Note) {
  if (changed) changed.changed = Date.now()
  const version = ++sequence
  status.value = '正在保存'
  const ok = await props.save([book])
  if (version === sequence) status.value = ok ? '' : '未保存，点击重试'
}
function closePopup() {
  document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
}
function show(id: string, push = true) {
  closePopup()
  if (compact.matches) sidebar.value = false
  query.value = id.startsWith('q:') ? id.slice(2) : ''
  if (push && route.value !== id) {
    trail.value.splice(cursor.value + 1, Infinity, id)
    cursor.value++
  }
  if (note.value && book.current !== id) {
    book.current = id
    save()
  }
  if (scroll.value) scroll.value.scrollTop = 0
}
function travel(step: number) {
  cursor.value += step
  show(route.value, false)
}
function create() {
  const item = newNote(note.value?.folder ?? folder.value)
  book.notes.push(item)
  show(item.id)
  nextTick(() => title.value?.focus())
}
function daily(day = dayKey()) {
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
  book.notes.push(item)
  show(item.id)
}
function trash(n: Note) {
  n.deleted = true
  book.current = ''
  show(n.folder ? 'f:' + n.folder : 'all')
  save(n)
}
function restore(n: Note) {
  n.deleted = false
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
  if (modal.value === '永久删除') book.notes = book.notes.filter(n => n !== target.value)
  else if (modal.value === '新建文件夹') book.folders.push(name)
  else moveFolder(book, folder.value, name)
  if (modal.value !== '永久删除') show(name ? 'f:' + name : 'all')
  dialog.value!.close()
  save()
}
const duplicateName = computed(() => book.folders.includes(draft.value.trim()))
function runSearch() {
  const value = query.value.trim()
  if (value) {
    if (section.value !== 'search') {
      trail.value.splice(cursor.value + 1, Infinity, 'q:' + value)
      cursor.value++
    } else trail.value[cursor.value] = 'q:' + value
    if (scroll.value) scroll.value.scrollTop = 0
  } else if (section.value === 'search') travel(-1)
}
function shortcut(e: KeyboardEvent) {
  if (e.isComposing || document.querySelector('dialog[open], :popover-open')) return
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
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
  const rows = Array.from((e.currentTarget as HTMLElement).querySelectorAll('button'))
  const i = rows.indexOf(document.activeElement as HTMLButtonElement)
  e.preventDefault()
  rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
}
let timeout = 0
function notify(text: string) {
  message.value = text
  clearTimeout(timeout)
  timeout = window.setTimeout(() => message.value = '', 3600)
}
function roomFor(src: string) {
  if (JSON.stringify(book).length + src.length < 1999000) return true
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
  compact.addEventListener('change', resize)
})
onUnmounted(() => {
  clearTimeout(timeout)
  window.removeEventListener('keydown', shortcut)
  compact.removeEventListener('change', resize)
})
onWidget(({ action, id }) => {
  if (action === 'daily') daily()
  else if (action === 'new') create()
  else if (id && live.value.some(n => n.id === id)) show(id)
})
</script>

<template>
  <div class="notebook">
    <div v-if="sidebar" class="shade" @click="sidebar = false"></div>
    <aside v-if="sidebar" class="library">
      <div class="r library-top">
        <img src="./icon.png" width="25" alt="" />
        <strong class="sp">笔记本</strong>
        <button title="新建文档" aria-label="新建文档" class="square blue" @click="create"><I name="edit" :size="20" /></button>
      </div>
      <label class="r finder">
        <I name="search" :size="16" />
        <input ref="search" v-model="query" placeholder="搜索" aria-label="搜索笔记" @input="runSearch"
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
          <button class="square" title="新建文件夹" @click="ask('新建文件夹')"><I name="plus" :size="16" /></button>
        </div>
        <GlassTrack class="links" aria-label="文件夹">
          <button v-for="f in book.folders" :key="f" :aria-pressed="section === 'f:' + f" @click="show('f:' + f)">
            <I name="folder" class="blue" /><span class="sp cut">{{ f }}</span>
            <small>{{ live.filter(n => n.folder === f).length }}</small>
          </button>
        </GlassTrack>
        <div class="r subhead">最近编辑</div>
        <GlassTrack class="links recent" aria-label="最近编辑">
          <button v-for="item in recent" :key="item.id" :aria-pressed="note === item" @click="show(item.id)">
            <img v-if="cover(item.cover)" :src="cover(item.cover)" alt="" />
            <I v-else :name="item.day ? 'calendar' : 'file'" />
            <span class="cut">{{ label(item) }}</span>
          </button>
        </GlassTrack>
      </div>
      <button class="r bin" :aria-pressed="section === 'trash'" @click="show('trash')"><I name="trash" :size="16" />最近删除</button>
    </aside>
    <main :data-paper="note?.paper">
      <div class="r ribbon">
        <button class="square" :title="sidebar ? '收起侧栏' : '展开侧栏'" @click="sidebar = !sidebar"><I name="panel" /></button>
        <GlassTrack actions aria-label="浏览历史">
          <button title="后退" :disabled="!cursor" @click="travel(-1)"><I name="left" :size="16" /></button>
          <button title="前进" :disabled="cursor === trail.length - 1" @click="travel(1)"><I name="right" :size="16" /></button>
        </GlassTrack>
        <div class="r sp crumbs">
          <template v-if="note">
            <button class="cut" @click="show(note.folder ? 'f:' + note.folder : 'all')">{{ note.folder || '全部文档' }}</button>
            <I name="right" :size="13" />
            <span class="cut">{{ label(note) }}</span>
          </template>
          <span v-else class="cut">{{ heading }}</span>
        </div>
        <button v-if="status.startsWith('未')" class="danger" @click="save()">{{ status }}</button>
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
            <div class="r subhead">封面</div>
            <div class="r swatches">
              <button title="无封面" class="without" :aria-pressed="!note.cover" @click="update(note, { cover: '' })"><I name="min" /></button>
              <button v-for="(src, key) in covers" :key="key" :title="names[key]" :aria-pressed="note.cover === key"
                @click="update(note, { cover: key })"><img :src="src" alt="" /></button>
              <label title="上传封面"><I name="plus" /><input type="file" accept="image/png,image/jpeg,image/webp" aria-label="上传封面" @change="changeCover" /></label>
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
            <button class="r" @click="update(note, { wide: !note.wide })">
              <I name="expand" :size="16" /><span class="sp">宽版页面</span><I v-if="note.wide" name="check" />
            </button>
          </div>
        </template>
        <button v-if="!sidebar" class="square blue" title="新建文档" @click="create"><I name="edit" /></button>
      </div>
      <div ref="scroll" class="page-scroll">
        <article v-if="note" :key="note.id" :class="{ wide: note.wide }">
          <div v-if="note.day" class="r journal">
            <DatePicker :model-value="note.day" @update:model-value="daily" />
            <GlassTrack actions>
              <button title="前一天" @click="daily(offset(note.day, -1))"><I name="left" :size="15" /></button>
              <button @click="daily()">今天</button>
              <button title="后一天" @click="daily(offset(note.day, 1))"><I name="right" :size="15" /></button>
            </GlassTrack>
          </div>
          <button v-if="cover(note.cover)" class="hero-cover" title="更换封面" popovertarget="appearance">
            <img :src="cover(note.cover)" alt="" />
          </button>
          <div :data-font="note.font">
            <textarea ref="title" v-model="note.title" rows="1" aria-label="文档标题" placeholder="无标题文档"
              @input="save(note)" @keydown.enter="!$event.isComposing && ($event.preventDefault(), writer?.focus())" />
            <Writer ref="writer" :note="note" :notes="live" :room-for="roomFor" @change="update(note, { body: $event })"
              @open="show" @notify="notify" @child="book.notes.push($event); show($event.id); nextTick(() => title?.focus())" />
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
    <dialog ref="dialog" @close="modal = undefined">
      <h3>{{ modal }}</h3>
      <div v-if="modal === '移动到' && target" class="places">
        <button v-for="f in ['', ...book.folders]" :key="f" class="r" @click="update(target!, { folder: f }); dialog?.close()">
          <I name="folder" /><span class="sp cut">{{ f || '未分类' }}</span><I v-if="f === target.folder" name="check" />
        </button>
      </div>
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
