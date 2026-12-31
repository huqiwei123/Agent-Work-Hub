<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  Archive, ArchiveRestore, ArrowUp, Check, ChevronDown, ChevronRight, CircleAlert, Ellipsis,
  Folder, FolderOpen, FolderPlus, GitFork, LoaderCircle, PanelLeft, Pencil, Pin, PinOff, Plus, RefreshCw,
  Search, SquarePen, X, ListFilter, Share, ListTree, Mic, LayoutGrid, FileText, ImagePlus, Settings2,
  CircleUserRound, ShieldCheck, LockKeyhole, Copy, BookMarked,
} from 'lucide-vue-next'
import type { Project, Thread } from '../../packages/shared/codex'
import { useCodex } from './useCodex'
import ModelControl from './ModelControl.vue'
import TurnContent from './TurnContent.vue'
import ConversationRail from '../../packages/ui/ConversationRail.vue'
import BranchButton from '../../packages/ui/BranchButton.vue'

const { projects, threads, models, project, root, selected, current, turns, cursor, folded, fetching, loading,
  archived, error, readOnly, active, pending, busy, sending, live, approvals, model, choice, effort, list,
  input, draft, canSend, scrolled, history, refresh, select, newChat, switchArchive, folder, rename, archive, pin,
  branch, toggleBranch, send, interrupt, decide, fail, fast, access, usage } = useCodex()
const collapsed = ref(window.innerWidth > 0 && window.innerWidth < 720)
const dictationKey = /Mac/.test(navigator.platform) ? '两次 Fn' : 'Win + H'
const searching = ref(false)
const query = ref('')
const searchField = ref<HTMLInputElement>()
const menu = ref('')
const edit = ref('')
const title = ref('')
const picker = ref<HTMLInputElement>()
const marks = ref<string[]>([])
const filter = ref<'all' | 'pinned' | 'active'>('all')
const panel = ref(false)
const changed = computed(() => [...turns.value.flatMap(t => t.items), ...(pending.value ? live.value : [])].flatMap(i => i.changes ?? []))
const accessName = computed(() => access.value === 'danger-full-access' ? '完全访问' :
  access.value === 'read-only' || readOnly.value ? '只读' : '默认权限')
const meter = computed(() => usage.value[selected.value])
const percent = computed(() => meter.value ? Math.min(100, Math.round(100 * meter.value.used / meter.value.limit)) : 0)
const railEntries = computed(() => {
  const data = pending.value ? [...turns.value, { id: 'live', items: live.value }] : turns.value
  return data.map(t => ({
    id: t.id, title: t.items.find(i => i.kind === 'user')?.text.slice(0, 180) || '附件',
    preview: t.items.find(i => i.kind === 'reply')?.text.slice(0, 400) || '',
  }))
})
const bookmarks = computed(() => railEntries.value.filter(e => marks.value.includes(e.id)))
onMounted(async () => {
  try {
    const saved = await window.awh.read() as { marks?: string[] } | null
    if (Array.isArray(saved?.marks)) marks.value = saved.marks.filter(id => typeof id === 'string')
  } catch (e) { fail(e) }
})
async function bookmark(id: string) {
  if (id === 'live') return fail('回复完成后即可添加书签。')
  const before = marks.value
  marks.value = before.includes(id) ? before.filter(m => m !== id) : [...before, id]
  try { await window.awh.save({ marks: [...marks.value] }) } catch (e) { marks.value = before; fail(e) }
}
function jumpTo(id: string) {
  const i = railEntries.value.findIndex(e => e.id === id)
  list.value?.querySelectorAll<HTMLElement>('[data-rail-row]')[i]?.scrollIntoView({ block: 'start' })
}
function copy(value: string) {
  const el = document.createElement('textarea')
  el.value = value
  el.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  document.body.append(el)
  el.select()
  if (!document.execCommand('copy')) fail('复制失败。')
  el.remove()
}
function copyChat() {
  copy(turns.value.flatMap(t => t.items.filter(i => i.kind === 'reply' || i.kind === 'user')
    .map(i => (i.kind === 'user' ? '我' : 'Codex') + '\n' + i.text)).join('\n\n'))
}
function pickFiles(images: boolean) {
  if (!picker.value) return
  picker.value.accept = images ? 'image/png,image/jpeg,image/webp,image/gif' : 'text/*,.ts,.js,.py,.json,.vue,.md,.rs,.go'
  picker.value.click()
}
const groups = computed(() => {
  const phrase = query.value.trim().toLowerCase()
  const map = new Map<string, Thread[]>()
  for (const t of threads.value) {
    if (filter.value === 'pinned' && !t.pinned) continue
    if (filter.value === 'active' && !(t.active || t.id === active.value)) continue
    if (!map.has(t.project)) map.set(t.project, [])
    map.get(t.project)!.push(t)
  }
  return projects.value.map(p => {
    const rows = (map.get(p.id) ?? []).sort((a, b) => Number(b.pinned) - Number(a.pinned))
    const matched = p.name.toLowerCase().includes(phrase)
    return { p, rows: matched ? rows : rows.filter(t => t.title.toLowerCase().includes(phrase)), matched }
  }).filter(g => g.rows.length || (filter.value === 'all' && !archived.value && g.matched))
})
const running = computed(() => threads.value.find(t => t.id === active.value))
function toggle(id: string) { menu.value = menu.value === id ? '' : id }
function toggleProject(p: Project) {
  if (folded.value.has(p.id)) folded.value.delete(p.id)
  else folded.value.add(p.id)
}
function start(p = project.value) {
  if (sending.value) return
  if (archived.value) switchArchive()
  query.value = ''
  panel.value = false
  filter.value = 'all'
  newChat(p)
  if (window.innerWidth < 720) collapsed.value = true
}
function open(t: Thread) {
  if (!sending.value) void select(t)
  if (window.innerWidth < 720) collapsed.value = true
}
function search() {
  searching.value = !searching.value
  query.value = ''
  if (searching.value) void nextTick(() => searchField.value?.focus())
}
function begin(t: Thread) {
  title.value = t.title
  edit.value = t.id
  void nextTick(() => document.querySelector<HTMLInputElement>('.rename')?.select())
}
function finish(t: Thread) {
  if (edit.value !== t.id) return
  edit.value = ''
  void rename(t, title.value)
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    if (menu.value) menu.value = ''
    else if (searching.value) search()
    else panel.value = false
  } else if (event.key === 'Enter' && !event.shiftKey && event.target === input.value) {
    event.preventDefault()
    void send()
  }
}
async function attach(files: File[]) {
  const target = draft.value
  try {
    for (const f of files) {
      if (/^image\/(png|jpeg|webp|gif)$/.test(f.type)) {
        if (target.images.length >= 8 || f.size > 12 * 1024 * 1024) throw Error('最多添加 8 张图片，合计不超过 12 MB。')
        const url = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result))
          reader.onerror = () => reject(Error('无法读取图片。'))
          reader.readAsDataURL(f)
        })
        if (target.images.join('').length + url.length > 16 * 1024 * 1024) throw Error('图片合计不能超过 12 MB。')
        target.images.push(url)
      } else {
        if (f.size > 160000 || !(/\.(md|ts|js|py|txt|vue|csv|json|css|html|yaml|yml|rs|go|java)$/i.test(f.name) ||
          f.type.startsWith('text/'))) throw Error('请选择图片或 160 KB 以内的文本文件。')
        target.text += '\n\n' + f.name + '\n' + await f.text()
      }
    }
  } catch (e) { fail(e) }
  input.value?.focus()
}
function paste(e: ClipboardEvent) {
  const files = Array.from(e.clipboardData?.files ?? [])
  if (files.length) { e.preventDefault(); void attach(files) }
}
function chooseFiles() {
  if (picker.value?.files) void attach([...picker.value.files])
  if (picker.value) picker.value.value = ''
}
</script>

<template>
  <div class="codex" :class="{ collapsed }" @keydown="keydown" @click="menu = ''">
    <aside v-if="!collapsed" :inert="!!branch">
      <div class="side-tools">
        <div class="choice">
          <button class="brand" title="Codex" @click.stop="toggle('brand')">Codex<ChevronDown /></button>
          <div v-if="menu === 'brand'" class="popover top left">
            <button @click="collapsed = true"><PanelLeft />收起侧边栏</button>
            <button @click="folder"><FolderPlus />添加项目</button>
            <button @click="refresh(true)"><RefreshCw />刷新</button>
          </div>
        </div>
        <span class="grow" />
        <div class="choice">
          <button title="筛选聊天" :class="{ chosen: filter !== 'all' }" @click.stop="toggle('filter')"><ListFilter /></button>
          <div v-if="menu === 'filter'" class="popover top">
            <button @click="filter = 'all'">全部聊天<Check v-if="filter === 'all'" /></button>
            <button @click="filter = 'pinned'">已置顶<Check v-if="filter === 'pinned'" /></button>
            <button @click="filter = 'active'">进行中<Check v-if="filter === 'active'" /></button>
          </div>
        </div>
        <button title="搜索聊天" @click="search"><Search /></button>
      </div>
      <button class="nav" @click="start()"><SquarePen />新聊天</button>
      <button v-if="!searching" class="nav" :class="{ chosen: archived }" @click="switchArchive"><Archive />已归档</button>
      <div v-else class="search"><Search /><input ref="searchField" v-model="query" placeholder="搜索聊天"><button title="关闭搜索" @click="search"><X /></button></div>
      <div class="choice side-more">
        <button class="nav" @click.stop="toggle('more')"><LayoutGrid />更多</button>
        <div v-if="menu === 'more'" class="popover top left">
          <button @click="folder"><FolderPlus />添加项目</button>
          <button @click="filter = 'pinned'"><Pin />已置顶</button>
          <button @click="refresh(true)"><RefreshCw />刷新聊天记录</button>
        </div>
      </div>
      <div class="side-head">
        <button @click="folded = folded.size ? new Set() : new Set(projects.map(p => p.id))">
          {{ archived ? '已归档' : '项目' }}<ChevronDown :class="{ sideways: projects.length && folded.size === projects.length }" />
        </button>
        <button v-if="!archived" class="folder-add" title="添加项目" @click="folder"><FolderPlus /></button>
        <button v-else title="返回项目" @click="switchArchive"><X /></button>
      </div>
      <div class="tree">
        <section v-for="{ p, rows } in groups" :key="p.id">
          <div class="row folder" :class="{ chosen: project?.id === p.id && !selected }">
            <button class="row-main" :title="p.roots.join('\n')" :aria-expanded="!folded.has(p.id)" @click="toggleProject(p)">
              <Folder v-if="folded.has(p.id)" /><FolderOpen v-else /><span>{{ p.name }}</span>
            </button>
            <template v-if="!archived && p.roots.length">
              <button class="hover-action" title="项目选项" @click.stop="toggle('project-' + p.id)"><Ellipsis /></button>
              <button class="hover-action" title="在项目中新建聊天" @click="start(p)"><SquarePen /></button>
              <div v-if="menu === 'project-' + p.id" class="popover top">
                <button @click="start(p)"><SquarePen />新聊天</button>
                <button @click="copy(p.roots.join('\n'))"><Copy />复制项目路径</button>
              </div>
            </template>
          </div>
          <template v-if="!folded.has(p.id) || query">
            <div v-for="t in rows" :key="t.id" class="row thread" :class="{ chosen: selected === t.id }">
              <input v-if="edit === t.id" v-model="title" class="rename" maxlength="150" @blur="finish(t)"
                @keydown.enter.prevent="!$event.isComposing && finish(t)" @keydown.esc="edit = ''">
              <template v-else>
                <button class="row-main" :title="t.title + '\n' + t.cwd" :aria-label="t.title" @click="open(t)" @dblclick="begin(t)"><span>{{ t.title }}</span></button>
                <LoaderCircle v-if="t.id === active || t.active" class="spin" />
                <GitFork v-else-if="t.fork" class="fork" />
                <template v-else>
                  <button v-if="!archived" :class="{ 'hover-action': !t.pinned, pinned: t.pinned }" :title="t.pinned ? '取消置顶' : '置顶'" @click="pin(t)">
                    <PinOff v-if="t.pinned" /><Pin v-else />
                  </button>
                  <button class="hover-action" :title="archived ? '取消归档' : '归档'" @click="archive(t)">
                    <ArchiveRestore v-if="archived" /><Archive v-else />
                  </button>
                </template>
              </template>
            </div>
          </template>
        </section>
        <div v-if="!groups.length && !fetching" class="empty-list">{{ query ? '未找到聊天' : archived ? '暂无已归档的聊天' : '暂无项目' }}</div>
      </div>
      <div class="account">
        <button class="local-account" @click.stop="toggle('account')"><CircleUserRound />本机 Codex</button>
        <span class="grow" />
        <button title="刷新" @click="refresh(true)"><RefreshCw :class="{ spin: fetching }" /></button>
        <button title="侧边栏选项" @click.stop="toggle('account')"><Settings2 /></button>
        <div v-if="menu === 'account'" class="popover left">
          <button @click="switchArchive"><Archive />{{ archived ? '返回项目' : '已归档的聊天' }}</button>
          <button @click="collapsed = true"><PanelLeft />收起侧边栏</button>
        </div>
      </div>
    </aside>
    <main>
      <header>
        <button v-if="collapsed" title="展开侧边栏" @click="collapsed = false"><PanelLeft /></button>
        <button v-if="collapsed && !branch" title="新聊天" @click="start()"><SquarePen /></button>
        <strong v-if="branch" class="cut">临时分支 · 关闭后丢弃</strong>
        <div v-else-if="current" class="choice title-choice">
          <button class="chat-name" :title="current.title" @click.stop="toggle('chat')"><strong>{{ current.title }}</strong><ChevronDown /></button>
          <div v-if="menu === 'chat'" class="popover top left">
            <button v-if="!archived" @click="collapsed = false; begin(current)"><Pencil />重命名</button>
            <button v-if="!archived" @click="pin(current)"><Pin />{{ current.pinned ? '取消置顶' : '置顶' }}</button>
            <button @click="copy(root)"><Folder />复制项目路径</button>
            <button :disabled="pending" @click="archive(current)"><Archive />{{ archived ? '取消归档' : '归档' }}</button>
          </div>
        </div>
        <span class="grow" />
        <BranchButton v-if="project && !archived" :inherited="branch?.turns.length"
          :disabled="sending || loading || (!branch && (busy || fetching || current?.active))"
          @click="panel = false; toggleBranch()" />
        <div v-if="current && !branch" class="choice">
          <button title="分享" @click.stop="toggle('share')"><Share /></button>
          <div v-if="menu === 'share'" class="popover top">
            <button @click="copyChat"><Copy />复制已加载的聊天</button>
            <button @click="copy(current.id)"><Copy />复制会话 ID</button>
          </div>
        </div>
        <button v-if="current && !branch" title="对话详情" :class="{ chosen: panel }" @click="panel = !panel"><ListTree /></button>
      </header>
      <div v-if="running && !pending" class="return"><button @click="open(running)"><LoaderCircle class="spin" />{{ approvals.length ? '等待确认' : '正在处理' }} · {{ running.title }}</button></div>
      <div v-if="selected || branch" ref="list" class="messages" @scroll="scrolled">
        <div class="column">
          <button v-if="cursor && !branch" class="older" :disabled="loading" @click="history(true)">加载更早的消息</button>
          <LoaderCircle v-if="loading" class="spin center" />
          <div v-for="turn in turns" :key="turn.id" class="turn" data-rail-row>
            <TurnContent :items="turn.items" :completed="turn.completed" />
            <p v-if="turn.error" class="failure">{{ turn.error }}</p>
            <p v-else-if="turn.status === 'interrupted'" class="muted">已停止</p>
            <p v-else-if="turn.status === 'inProgress' && !pending" class="muted">正在处理…</p>
          </div>
          <div v-if="pending" class="turn" data-rail-row>
            <TurnContent :items="live" />
            <span class="thinking">{{ approvals.length ? '等待确认' : '正在思考' }}</span>
          </div>
        </div>
      </div>
      <div v-else class="welcome">
        <h1 v-if="archived">已归档的聊天</h1>
        <template v-else>
          <h1>我们从哪里开始？</h1>
          <div class="choice">
            <button v-if="project" class="project-pick" :title="root" @click.stop="toggle('project')">
              <Folder /><span>{{ project.name }}</span><ChevronDown />
            </button>
            <button v-else-if="!fetching" class="project-pick" @click="folder"><FolderPlus />添加项目</button>
            <LoaderCircle v-else class="spin center" />
            <div v-if="menu === 'project'" class="popover project-menu">
              <template v-for="p in projects" :key="p.id">
                <button v-for="r in p.roots" :key="r" :title="r" @click="newChat(p, r)">
                  <Folder /><span>{{ p.roots.length > 1 ? r : p.name }}</span><Check v-if="p.id === project?.id && r === root" />
                </button>
              </template>
              <button @click="folder"><FolderPlus />添加项目</button>
            </div>
          </div>
        </template>
      </div>
      <ConversationRail v-if="selected && !branch && railEntries.length" :scope="selected" :area="list" :entries="railEntries"
        :saved="marks" @bookmark="bookmark" />
      <section v-if="panel && current" class="detail-panel">
        <button class="close" title="关闭详情" @click="panel = false"><X /></button>
        <strong><BookMarked />书签</strong>
        <button v-for="b in bookmarks" :key="b.id" @click="jumpTo(b.id); panel = false">{{ b.title }}</button>
        <p v-if="!bookmarks.length">暂无书签</p>
        <strong><ListTree />文件改动</strong>
        <details v-for="(f, i) in changed" :key="i"><summary>{{ f.path }}</summary><pre>{{ f.diff }}</pre></details>
        <p v-if="!changed.length">暂无文件改动</p>
      </section>
      <footer class="column">
        <div v-if="error" class="warning">
          <CircleAlert /><span>{{ error }}</span><button title="刷新" @click="refresh(true)"><RefreshCw /></button>
          <button title="关闭" @click="error = ''"><X /></button>
        </div>
        <div v-if="pending && approvals[0]" class="approval">
          <strong>{{ approvals[0].title }}</strong><pre>{{ approvals[0].detail }}</pre>
          <button @click="decide(approvals[0].id, false)">拒绝</button><button class="solid" @click="decide(approvals[0].id, true)">仅允许这次</button>
        </div>
        <button v-if="archived && current" class="older" @click="archive(current)"><ArchiveRestore />取消归档</button>
        <div v-if="!archived" class="composer" @dragover.prevent @drop.prevent="attach(Array.from($event.dataTransfer?.files ?? []))">
          <div v-if="draft.images.length" class="previews">
            <div v-for="(image, i) in draft.images" :key="i"><img :src="image" alt="待发送图片">
              <button title="移除图片" @click="draft.images.splice(i, 1)"><X /></button>
            </div>
          </div>
          <textarea ref="input" v-model="draft.text" rows="1" aria-label="消息" :disabled="sending" placeholder="和 Codex 一起工作" @paste="paste" />
          <div class="actions">
            <input ref="picker" type="file" multiple hidden @change="chooseFiles">
            <div class="choice">
              <button class="attach" title="添加" @click.stop="toggle('add')"><Plus /></button>
              <div v-if="menu === 'add'" class="popover left">
                <button @click="pickFiles(true)"><ImagePlus />添加图片</button>
                <button @click="pickFiles(false)"><FileText />添加文本文件</button>
                <button v-if="!branch" @click="folder"><FolderPlus />添加项目</button>
              </div>
            </div>
            <div class="choice permissions">
              <button class="access" title="访问权限" :disabled="!!branch" @click.stop="toggle('access')">{{ accessName }}</button>
              <div v-if="menu === 'access'" class="popover left">
                <button @click="access = 'read-only'; readOnly = false"><LockKeyhole />只读<Check v-if="access === 'read-only'" /></button>
                <button @click="access = 'workspace-write'; readOnly = false"><ShieldCheck />默认权限<Check v-if="access === 'workspace-write'" /></button>
                <button @click="access = 'danger-full-access'; readOnly = false"><LockKeyhole />完全访问<Check v-if="access === 'danger-full-access'" /></button>
              </div>
            </div>
            <span class="grow" />
            <div class="choice usage">
              <button title="上下文窗口" @click.stop="toggle('usage')"><span class="usage-ring" :style="{ '--amount': (percent || 8) + '%' }" /></button>
              <div v-if="menu === 'usage'" class="popover info">上下文窗口<br>{{ meter ? percent + '% 已使用 · ' + meter.used.toLocaleString() + ' / ' + meter.limit.toLocaleString() : '当前对话暂无用量' }}</div>
            </div>
            <ModelControl v-model:menu="menu" v-model:model="model" v-model:effort="effort" v-model:fast="fast" :choice="choice" :models="models" />
            <div class="choice mic">
              <button title="系统听写" @click.stop="input?.focus(); toggle('voice')"><Mic /></button>
              <div v-if="menu === 'voice'" class="popover info">在输入框中按 {{ dictationKey }} 开始系统听写</div>
            </div>
            <button v-if="pending" class="send" title="停止" @click="interrupt"><i class="stop" /></button>
            <button v-else class="send" title="发送" :disabled="!canSend" @click="send"><LoaderCircle v-if="sending" class="spin" /><ArrowUp v-else /></button>
          </div>
        </div>
      </footer>
    </main>
  </div>
</template>
