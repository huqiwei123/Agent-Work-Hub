<script setup lang="ts">
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  ArrowDownWideNarrow, Bookmark, BookOpen, CalendarClock, Check, CheckCheck, ChevronDown, ChevronRight,
  CircleAlert, Compass, Download, FileUp, Inbox, Mail, MessageSquareText, Pencil, Plus, RefreshCw, Rss,
  Search, Settings2, Upload, X,
} from 'lucide-vue-next'
import { confirmAction, copyOf, editingText, exportAs, fail, messageOf, notify, openLink, pickFiles, readText, shortDate, uid } from '../../packages/sdk/desk'
import Desk from '../../packages/ui/Desk.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ReadingPane from './ReadingPane.vue'
import { visibleStories } from './visible'
import { discover, feedUrl, mergeFeed, notesMarkdown, opml, parseFeed, parseOpml, recommendations, trimCache, type Feed, type Parsed, type Reader, type Story } from './feeds'

const { data } = defineProps<{ data: Reader }>()
const sections = { '全部文章': Inbox, '未读': Mail, '稍后阅读': CalendarClock, '我的收藏': Bookmark, '有批注': MessageSquareText }
const section = ref(data.feeds.length || data.items.length ? '全部文章' : '发现订阅')
const active = ref('')
const fullscreen = ref(false)
const query = ref('')
const search = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const limit = ref(80)
const settings = ref(false)
const pending = ref<Feed>()
const draft = ref<Parsed>()
const mode = ref('网址')
const raw = ref('')
const error = ref('')
const busy = ref(false)
const syncing = ref(new Set<string>())
const collapsed = ref(new Set<string>())
const batch = ref<Feed[]>([])
const unreadOnly = ref(false)
const feed = computed(() => data.feeds.find(f => f.id === section.value))
const group = computed(() => section.value.startsWith('group:') ? section.value.slice(6) : undefined)
const title = computed(() => feed.value?.name ?? (group.value === undefined ? section.value : group.value || '未分组'))
const isNew = computed(() => !data.feeds.some(f => f.id === pending.value?.id))
const grouped = computed(() => {
  const map = new Map<string, Feed[]>()
  for (const f of data.feeds) {
    if (!map.has(f.group)) map.set(f.group, [])
    map.get(f.group)!.push(f)
  }
  return map
})
const groups = computed(() => [...grouped.value.keys()].sort())
const byId = computed(() => new Map(data.feeds.map(f => [f.id, f])))
const annotated = computed(() => data.items.filter(i => i.note || i.highlights?.length))
const visible = computed(() => visibleStories(data.items, data.muted))
const sourceNames = computed(() => new Map(data.feeds.map(f => [f.id, f.name])))
const badge = (f: Feed) => recommendations.find(r => r.url === f.url)?.color || ['#4591be','#d08b43','#6c78c3','#1f9c83','#ce6791'][f.name.charCodeAt(0) % 5]
const matches = (s: Story, type: string) => {
  switch (type) {
    case '全部文章': return true
    case '未读': return !s.read
    case '稍后阅读': return s.later
    case '我的收藏': return s.favorite
    case '有批注': return !!(s.note || s.highlights?.length)
    default: return group.value === undefined ? s.feed === type : byId.value.get(s.feed)?.group === group.value
  }
}
const counts = computed(() => {
  const map = new Map<string, number>()
  function add(key: string) { map.set(key, (map.get(key) || 0) + 1) }
  for (const s of visible.value) {
    if (s.favorite) add('我的收藏')
    if (s.later) add('稍后阅读')
    if (s.note || s.highlights?.length) add('有批注')
    if (s.read) continue
    add('未读')
    add('全部文章')
    add(s.feed)
    const source = byId.value.get(s.feed)
    if (source) add('group:' + source.group)
  }
  return map
})
const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  const rows = visible.value.filter(i => {
    if (i.id !== active.value && (!matches(i, section.value) || (unreadOnly.value && i.read))) return false
    return !text || [i.title, i.author, i.note, sourceNames.value.get(i.feed) || ''].some(s => s.toLowerCase().includes(text)) ||
      i.blocks.some(b => b.text.toLowerCase().includes(text)) || i.highlights?.some(h => h.text.toLowerCase().includes(text))
  })
  return rows.sort((a, b) => data.newest ? b.time - a.time : a.time - b.time)
})
const selected = computed(() => filtered.value.find(i => i.id === active.value))
watch(selected, story => {
  if (!story) fullscreen.value = false
})
watch(fullscreen, value => window.awh.request('reader-fullscreen', value))
onUnmounted(window.awh.listen(({ type }) => {
  if (type === 'exit-fullscreen') fullscreen.value = false
}))
const index = computed(() => filtered.value.findIndex(i => i.id === active.value))
const pendingCount = computed(() => filtered.value.filter(i => !i.read).length)
const latest = computed(() => Math.max(0, ...data.feeds.map(f => f.last)))
const sources = computed(() => {
  if (feed.value) return feed.value.url ? [feed.value] : []
  return data.feeds.filter(f => f.url && (group.value === undefined || f.group === group.value))
})
function time(ts: number) {
  const date = new Date(ts)
  return date.toDateString() === new Date().toDateString() ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : shortDate(ts)
}
function navigate(key: string) {
  active.value = query.value = ''
  unreadOnly.value = false
  section.value = key
  limit.value = 80
  list.value?.scrollTo(0, 0)
}
watch([query, unreadOnly], () => {
  active.value = ''
  limit.value = 80
  list.value?.scrollTo(0, 0)
})
function read(story: Story) {
  active.value = story.id
  story.read = true
}
async function step(delta: number) {
  const at = index.value < 0 ? 0 : index.value + delta
  const next = filtered.value[at]
  if (!next) return
  if (at >= limit.value) limit.value += 80
  read(next)
  await nextTick()
  list.value?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
}
async function markRead() {
  if (pendingCount.value > 20 && !await confirmAction('将 ' + pendingCount.value + ' 篇文章标记已读？', '', '标记已读')) return
  for (const story of filtered.value) story.read = true
}
function edit(f?: Feed) {
  mode.value = '网址'
  error.value = raw.value = ''
  draft.value = undefined
  pending.value = f ? copyOf(f) : { id: uid(), url: '', name: '', group: '', last: 0, error: '' }
}
function recommend(r: typeof recommendations[number]) {
  edit()
  Object.assign(pending.value!, { name: r.name, group: r.group, url: r.url })
}
async function load(url: string) {
  const result = await window.awh.builtin('source', url)
  const next = discover(result.text, result.url)
  if (next && next !== result.url) {
    const resolved = await window.awh.builtin('source', next)
    return { url: next, parsed: parseFeed(resolved.text, resolved.url) }
  }
  return { url, parsed: parseFeed(result.text, result.url) }
}
async function save() {
  const f = pending.value
  if (!f || busy.value) return
  error.value = ''
  busy.value = true
  const insert = isNew.value
  try {
    if (insert) {
      const url = feedUrl(f.url)
      if (mode.value === '网址') {
        if (!url) throw Error('请输入完整的 HTTPS 地址')
        if (data.feeds.some(i => i.url === url)) throw Error('已订阅此地址')
        const result = await load(url)
        if (pending.value !== f) return
        if (data.feeds.some(i => i.url === result.url)) throw Error('已订阅此地址')
        f.url = result.url
        draft.value = result.parsed
      } else {
        f.url = ''
        draft.value = parseFeed(raw.value, '')
      }
      f.name = f.name.trim() || draft.value.name
      f.group = f.group.trim()
      mergeFeed(data, f, draft.value)
      data.feeds.push(f)
      data.items = trimCache(data.items)
    } else {
      const original = data.feeds.find(i => i.id === f.id)!
      original.group = f.group.trim()
      original.name = f.name.trim() || original.name
    }
    pending.value = undefined
    navigate(f.id)
    if (insert) notify('已订阅，共 ' + draft.value!.items.length + ' 篇文章')
  } catch (e) { error.value = messageOf(e) } finally { busy.value = false }
}
async function remove(f: Feed) {
  if (!await confirmAction('取消订阅「' + f.name + '」？', '保留收藏、稍后阅读和有批注的文章，其余缓存将被清除。', '取消订阅')) return
  data.feeds = data.feeds.filter(i => i.id !== f.id)
  data.items = data.items.filter(i => i.feed !== f.id || i.favorite || i.later || i.note || i.highlights?.length)
  pending.value = undefined
  navigate('全部文章')
}
async function sync(list: Feed[], silent = false) {
  const jobs = list.filter(f => f.url && !syncing.value.has(f.id))
  if (!jobs.length) return
  for (const f of jobs) syncing.value.add(f.id)
  let fresh = 0
  let errors = 0
  async function run() {
    while (jobs.length) {
      const f = jobs.shift()!
      try {
        const { parsed } = await load(f.url)
        if (!data.feeds.some(i => i.id === f.id)) continue
        fresh += mergeFeed(data, f, parsed)
        data.items = trimCache(data.items)
      } catch (e) {
        f.error = messageOf(e)
        errors++
      } finally {
        syncing.value.delete(f.id)
      }
    }
  }
  await Promise.all([run(), run(), run()])
  if (!silent) notify('新增 ' + fresh + ' 篇' + (errors ? '，' + errors + ' 个源更新失败' : ''), errors > 0)
}
async function fromFile() {
  const [file] = await pickFiles('.opml,.xml,.atom,.rss,.json')
  if (!file) return
  try {
    const str = await readText(file, 5)
    if (/<opml\b/i.test(str)) {
      const known = new Set(data.feeds.map(f => f.url))
      batch.value = parseOpml(str).filter(f => !known.has(f.url))
      if (!batch.value.length) notify('所有订阅源都已添加')
    } else {
      edit()
      mode.value = '本地内容'
      raw.value = str
    }
  } catch (e) { fail(e) }
}
function addBatch() {
  data.feeds.push(...batch.value)
  batch.value = []
  navigate('全部文章')
  notify('已导入订阅源，点击刷新获取文章')
}
function key(e: KeyboardEvent) {
  if (editingText(e.target) || document.querySelector('dialog:modal') || e.ctrlKey || e.metaKey || e.isComposing) return
  const s = selected.value
  if (e.key === '/' && !fullscreen.value) { e.preventDefault(); search.value?.focus() }
  if (e.key === 'j') step(1)
  if (e.key === 'k') step(-1)
  if (e.key === 'r') sync(sources.value)
  if (!s) return
  if (e.key === 'Escape') {
    if (fullscreen.value) fullscreen.value = false
    else active.value = ''
  }
  if (e.key === 's') s.favorite = !s.favorite
  if (e.key === 'l') s.later = !s.later
  if (e.key === 'o' && s.url) openLink(s.url)
}
let timer = 0
watch(() => data.interval, interval => {
  clearInterval(timer)
  if (interval > 0) timer = window.setInterval(() => sync(data.feeds, true), interval * 60000)
}, { immediate: true })
onMounted(() => window.addEventListener('keydown', key))
onUnmounted(() => { clearInterval(timer); window.removeEventListener('keydown', key) })
onWidget(({ action, id }) => {
  if (action === 'subscribe') return edit()
  if (action === 'discover') return navigate('发现订阅')
  navigate('全部文章')
  const story = visible.value.find(i => i.id === id)
  if (story) nextTick(() => read(story))
})
</script>
<template>
  <Desk name="信息订阅" :icon="Rss" :class="{ fullscreen }">
    <template #nav="{ collapse }">
      <button class="action solid subscribe" @click="edit()"><Plus />添加订阅</button>
      <button v-for="(icon, name) in sections" :key="name" class="rail-link" :aria-current="section === name"
        @click="navigate(name); collapse()"><component :is="icon" />{{ name }}<small>{{ counts.get(name) || '' }}</small></button>
      <button class="rail-link" :aria-current="section === '发现订阅'" @click="navigate('发现订阅'); collapse()"><Compass />发现订阅</button>
      <div v-for="g in groups" :key="g">
        <div class="rail-label">
          <button class="line grow cut" :aria-current="group === g" @click="navigate('group:' + g); collapse()">
            <span class="cut">{{ g || '未分组' }}</span><small>{{ counts.get('group:' + g) || '' }}</small>
          </button>
          <button class="icon-btn small" :aria-expanded="!collapsed.has(g)" :title="collapsed.has(g) ? '展开分组' : '收起分组'"
            @click="collapsed.has(g) ? collapsed.delete(g) : collapsed.add(g)">
            <ChevronRight v-if="collapsed.has(g)" /><ChevronDown v-else />
          </button>
        </div>
        <template v-if="!collapsed.has(g)">
          <button v-for="f in grouped.get(g)" :key="f.id" class="rail-link"
            :title="f.error || f.name" :aria-current="section === f.id" @click="navigate(f.id); collapse()">
            <span class="source-badge" :style="{ background: badge(f) }">{{ f.name[0].toUpperCase() }}</span>
            <span class="cut">{{ f.name }}</span><small>{{ counts.get(f.id) || '' }}</small>
            <RefreshCw v-if="syncing.has(f.id)" class="spin" /><CircleAlert v-else-if="f.error" class="warn" />
          </button>
        </template>
      </div>
    </template>
    <template #bottom>
      <div class="line">
        <button title="刷新所有订阅" class="icon-btn" :disabled="!!syncing.size || !data.feeds.some(f => f.url)" @click="sync(data.feeds)">
          <RefreshCw :class="{ spin: syncing.size }" />
        </button>
        <small class="subtle grow cut">{{ syncing.size ? '正在同步' : latest ? time(latest) + ' 更新' : '尚未同步' }}</small>
        <button title="阅读与同步设置" class="icon-btn" @click="settings = true"><Settings2 /></button>
      </div>
    </template>
    <template #header>
      <h1 class="cut">{{ title }}</h1>
      <button v-if="feed" class="icon-btn" title="管理订阅源" @click="edit(feed)"><Pencil /></button>
      <span class="grow" />
      <template v-if="section !== '发现订阅'">
        <label class="find-box"><Search /><input ref="search" v-model="query" type="search" placeholder="搜索文章与批注" /></label>
        <button class="icon-btn" title="标记全部已读" :disabled="!pendingCount" @click="markRead"><CheckCheck /></button>
        <button class="icon-btn" title="刷新 (R)" :disabled="!!syncing.size || !sources.length" @click="sync(sources)"><RefreshCw :class="{ spin: syncing.size }" /></button>
      </template>
      <button v-else class="action" @click="fromFile"><FileUp />导入 OPML 或订阅文件</button>
      <button class="icon-btn" title="阅读设置" @click="settings = true"><Settings2 /></button>
    </template>
    <div v-if="section === '发现订阅'" class="discovery scroll grow">
      <div class="discover-banner">
        <div class="signal" aria-hidden="true"><Rss /></div>
        <h2>把感兴趣的内容，放到一起读</h2>
        <p>从下方选一个来源，或粘贴网站与 RSS、Atom、JSON Feed 地址。</p>
        <button class="action solid" @click="edit()"><Plus />添加订阅</button>
      </div>
      <h3>推荐订阅</h3>
      <div class="discovery-grid">
        <div v-for="r in recommendations" :key="r.url" class="line tile">
          <span class="source-badge" :style="{ background: r.color }">{{ r.name[0] }}</span>
          <div class="grow"><b>{{ r.name }}</b><small class="subtle">{{ r.hint }}</small></div>
          <button v-if="data.feeds.some(f => f.url === r.url)" class="icon-btn accent" title="已订阅" @click="navigate(data.feeds.find(f => f.url === r.url)!.id)"><Check /></button>
          <button v-else class="icon-btn" :title="'订阅 ' + r.name" @click="recommend(r)"><Plus /></button>
        </div>
      </div>
    </div>
    <template v-else>
      <div v-if="feed?.error" class="feed-error line"><CircleAlert />{{ feed.error }}<span class="grow" /><button @click="sync([feed])">重试</button></div>
      <div class="read-layout grow" :class="{ opened: selected }">
        <section class="feed-list">
          <div class="tools-row line">
            <GlassTrack v-if="section !== '未读'" class="toggle-set">
              <button :aria-pressed="!unreadOnly" @click="unreadOnly = false">全部</button>
              <button :aria-pressed="unreadOnly" @click="unreadOnly = true">未读</button>
            </GlassTrack>
            <small class="grow">{{ filtered.length }} 篇</small>
            <button class="icon-btn" :title="data.newest ? '最新优先' : '最早优先'" @click="data.newest = !data.newest">
              <ArrowDownWideNarrow :style="{ transform: data.newest ? '' : 'scaleY(-1)' }" />
            </button>
          </div>
          <div ref="list" class="scroll grow stream">
            <button v-for="s in filtered.slice(0, limit)" :key="s.id" class="story"
              :class="{ seen: s.read }" :aria-current="s.id === active" @click="read(s)">
              <div class="line tight">
                <span v-if="!s.read" class="mini-dot" />
                <small class="grow cut">{{ sourceNames.get(s.feed) || '已取消订阅' }}</small>
                <Bookmark v-if="s.favorite" /><CalendarClock v-if="s.later" /><MessageSquareText v-if="s.note || s.highlights?.length" />
                <time>{{ time(s.time) }}</time>
              </div>
              <b>{{ s.title }}</b>
              <p v-if="!data.compact && s.blocks.length">{{ s.blocks.find(b => b.kind !== 'image')?.text.slice(0, 160) }}</p>
            </button>
            <button v-if="filtered.length > limit" class="rail-link" @click="limit += 80">查看更多</button>
            <div v-if="!filtered.length" class="blank-slate">
              <Inbox /><h3>{{ query ? '没有匹配的文章' : '暂无文章' }}</h3>
              <button v-if="query" class="action" @click="query = ''">清空搜索</button>
              <button v-else-if="sources.length" class="action" :disabled="!!syncing.size" @click="sync(sources)">刷新订阅</button>
              <button v-else class="action" @click="navigate('发现订阅')">发现订阅</button>
            </div>
          </div>
        </section>
        <ReadingPane v-if="selected" v-model:fullscreen="fullscreen" :data="data" :item="selected" :prev="index > 0" :next="index < filtered.length - 1"
          @step="step" @back="active = ''" />
        <div v-else class="blank-slate paper">
          <BookOpen /><h3>{{ pendingCount ? pendingCount + ' 篇未读文章' : '选择一篇文章开始阅读' }}</h3>
          <button v-if="filtered.length" class="action" @click="read(filtered.find(s => !s.read) || filtered[0])">开始阅读</button>
          <small v-if="filtered.length">J / K 切换文章 · S 收藏 · L 稍后阅读</small>
        </div>
      </div>
    </template>
  </Desk>
  <DeskDialog v-if="pending" :title="isNew ? '添加订阅' : '管理订阅源'" :submit="busy ? '正在获取…' : isNew ? '订阅' : '保存'" :disabled="busy"
    @close="pending = undefined" @submit="save">
    <GlassTrack v-if="isNew" class="toggle-set source-type">
      <button v-for="tab in ['网址', '本地内容']" :key="tab" :disabled="busy" type="button" :aria-pressed="mode === tab" @click="mode = tab; error = ''">{{ tab }}</button>
    </GlassTrack>
    <input v-if="mode === '网址' && (isNew || pending.url)" v-model="pending.url" type="url" placeholder="网站或订阅链接 https://…" aria-label="订阅地址"
      :readonly="!isNew || busy" required autofocus />
    <textarea v-if="mode === '本地内容'" v-model="raw" placeholder="粘贴 RSS、Atom 或 JSON Feed 内容" rows="6" required />
    <label class="field"><span>名称</span><input v-model="pending.name" :required="!isNew" maxlength="80" placeholder="自动获取" /></label>
    <label class="field"><span>分组</span><input v-model="pending.group" maxlength="36" list="reader-groups" placeholder="未分组" />
      <datalist id="reader-groups"><option v-for="g in groups" :key="g" :value="g" /></datalist>
    </label>
    <p v-if="error" role="alert" class="warn">{{ error }}</p>
    <template #footer>
      <button v-if="!isNew" type="button" class="warn" @click="remove(pending)">取消订阅</button>
      <button v-else type="button" class="line" :disabled="busy" @click="pending = undefined; fromFile()"><Upload />导入文件</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="batch.length" title="导入订阅源" :submit="'导入 ' + batch.length + ' 个源'" @submit="addBatch" @close="batch = []">
    <div v-for="f in batch" :key="f.id" class="line">
      <div class="grow"><b>{{ f.name }}</b><p class="cut subtle">{{ f.url }}</p></div>
      <button type="button" class="icon-btn" title="移出导入列表" @click="batch = batch.filter(i => i.id !== f.id)"><X /></button>
    </div>
  </DeskDialog>
  <DeskDialog v-if="settings" title="阅读与同步" @close="settings = false">
    <div class="line"><b class="grow">正文字号</b><input v-model.number="data.size" type="range" min="13" max="25" aria-label="正文字号" />{{ data.size }} px</div>
    <div class="line"><b class="grow">字体</b>
      <GlassTrack class="toggle-set">
        <button type="button" :aria-pressed="!data.serif" @click="data.serif = false">无衬线</button>
        <button type="button" :aria-pressed="data.serif" @click="data.serif = true">衬线</button>
      </GlassTrack>
    </div>
    <label class="line"><b class="grow">紧凑文章列表</b><input v-model="data.compact" type="checkbox" /></label>
    <label class="line"><b class="grow">应用打开时刷新</b>
      <select v-model.number="data.interval"><option :value="0">手动</option>
        <option v-for="n in [15, 30, 60, 180]" :key="n" :value="n">每 {{ n }} 分钟</option>
      </select>
    </label>
    <label class="field"><span>隐藏包含这些词的标题</span><input v-model="data.muted" placeholder="多个关键词用逗号分隔" /></label>
    <div class="line wrap">
      <button type="button" class="action" @click="settings = false; fromFile()"><Upload />导入订阅</button>
      <button type="button" class="action" :disabled="!annotated.length" @click="exportAs('阅读摘录.md', notesMarkdown(annotated, sourceNames))"><Download />导出批注与摘录</button>
      <button type="button" class="action" :disabled="!data.feeds.some(f => f.url)" @click="exportAs('信息订阅.opml', opml(data.feeds))"><Download />导出 OPML</button>
    </div>
    <small class="subtle">每个源最多缓存 180 篇普通文章。收藏、稍后阅读和批注单独保留。</small>
  </DeskDialog>
</template>

<style scoped src="./reader.css"></style>
