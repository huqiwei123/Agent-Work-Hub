<script setup lang="ts">
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { usePageHistory } from '../../packages/sdk/navigation'
import { useStarDrag } from '../../packages/ui/starDrag'
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch, watchPostEffect } from 'vue'
import {
  ArrowDownWideNarrow, Bookmark, BookOpen, CalendarClock, Check, CheckCheck, ChevronDown, ChevronRight,
  CircleAlert, Compass, FileUp, Inbox, Mail, MessageSquareText, Pencil, Plus, RefreshCw, Rss,
  Search, Star, Upload, X,
} from 'lucide-vue-next'
import { confirmAction, copyOf, editingText, fail, messageOf, notify, openLink, pickFiles, readText, shortDate, status, uid } from '../../packages/sdk/desk'
import { extractArticle } from '../../packages/sdk/article'
import Desk from '../../packages/ui/Desk.vue'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ReadingPane from './ReadingPane.vue'
import SourceBadge from './SourceBadge.vue'
import { visibleStories } from './visible'
import { appendVideos, cacheBytes, clearCache, discover, excerpt, feedUrl, mergeFeed, notesMarkdown, opml, parseFeed, parseOpml, recommendationByUrl, recommendationGroups, recommendations, relocateAnnotations, trimCache, type Feed, type Parsed, type Reader, type Story } from './feeds'

const { data } = defineProps<{ data: Reader }>()
const sections = { '全部文章': Inbox, '未读': Mail, '稍后阅读': CalendarClock, '我的收藏': Bookmark, '有批注': MessageSquareText }
const section = ref(data.feeds.length || data.items.length ? '全部文章' : '发现订阅')
const active = ref('')
const fullscreen = ref(false)
const query = ref('')
const search = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const limit = ref(80)
const offset = ref(0)
const pending = ref<Feed>()
const choosingStar = ref(false)
const draft = ref<Parsed>()
const mode = ref('网址')
const raw = ref('')
const error = ref('')
const busy = ref(false)
const syncing = ref(new Set<string>())
const collapsed = ref(new Set<string>())
const { starSource, starTarget } = useStarDrag(() => collapsed.value.delete('特别关注'))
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
const starred = computed(() => data.feeds.filter(f => f.star))
const navGroups = computed(() => {
  const rows = groups.value.map(g => ({ key: 'group:' + g, name: g || '未分组', feeds: grouped.value.get(g)! }))
  if (data.feeds.length) rows.unshift({ key: '特别关注', name: '特别关注', feeds: starred.value })
  return rows
})
const byId = computed(() => new Map(data.feeds.map(f => [f.id, f])))
const subscribed = computed(() => new Map(data.feeds.map(f => [f.url, f.id])))
const discovery = computed(() => {
  const text = query.value.trim().toLowerCase()
  if (!text) return recommendationGroups
  const words = text.split(/\s+/)
  return recommendationGroups.map(({ title, feeds }) => ({
    title,
    feeds: feeds.filter(r => {
      const description = [title, r.group, r.name, r.hint].join(' ').toLowerCase()
      return words.every(word => description.includes(word))
    }),
  })).filter(group => group.feeds.length)
})
const annotated = computed(() => data.items.filter(i => i.note || i.highlights?.length))
const visible = computed(() => visibleStories(data.items, data.muted))
const sourceNames = computed(() => new Map(data.feeds.map(f => [f.id, f.name])))
const matches = (s: Story, type: string) => {
  switch (type) {
    case '全部文章': return true
    case '未读': return !s.read
    case '特别关注': return byId.value.get(s.feed)?.star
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
    if (source?.star) add('特别关注')
    if (source) add('group:' + source.group)
  }
  return map
})
const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  const rows = visible.value.filter(i => {
    if (i.id === active.value) return true
    if (!matches(i, section.value) || (unreadOnly.value && i.read)) return false
    return !text || [i.title, i.author, i.note, sourceNames.value.get(i.feed) || ''].some(s => s.toLowerCase().includes(text)) ||
      i.blocks.some(b => b.text.toLowerCase().includes(text)) ||
      i.highlights?.some(h => excerpt(h).toLowerCase().includes(text) || h.note?.toLowerCase().includes(text))
  })
  return rows.sort((a, b) => data.newest ? b.time - a.time : a.time - b.time)
})
const selected = computed(() => filtered.value.find(i => i.id === active.value))
const readingPane = ref<InstanceType<typeof ReadingPane>>()
useAssistantPage(() => ({
  view: title.value, title: readingPane.value?.articleTitle ?? selected.value?.title,
  selection: readingPane.value?.selection.slice(0, 300),
}))
watch(selected, story => {
  if (!story) fullscreen.value = false
})
watch(fullscreen, value => window.awh.request('reader-fullscreen', value))
const translations = reactive(new Map<string, string>())
onUnmounted(window.awh.listen(({ type }) => {
  if (type === 'exit-fullscreen') fullscreen.value = false
}))
function stopTranslation(story: Story) {
  const id = translations.get(story.id)
  if (!id) return
  translations.delete(story.id)
  void window.awh.builtin('readerTranslate', { cancel: id }).catch(() => {})
}
async function translate(story: Story, texts: string[]) {
  if (story.chinese || translations.has(story.id)) return
  const id = uid()
  translations.set(story.id, id)
  const current = () => translations.get(story.id) === id
  const unwatch = watch([() => story.title, () => story.blocks, () => data.items.includes(story)], () => {
    if (current()) stopTranslation(story)
  }, { flush: 'sync' })
  try {
    const rows = await window.awh.builtin('readerTranslate', { id, title: story.title, texts })
    if (current()) story.chinese = rows
  } catch (e) {
    if (current()) notify('《' + story.title + '》' + messageOf(e), true)
  } finally {
    unwatch()
    if (current()) translations.delete(story.id)
  }
}
const index = computed(() => filtered.value.findIndex(i => i.id === active.value))
const pendingCount = computed(() => filtered.value.filter(i => !i.read).length)
const latest = computed(() => Math.max(0, ...data.feeds.map(f => f.last)))
const sources = computed(() => {
  if (feed.value) return feed.value.url ? [feed.value] : []
  if (section.value === '特别关注') return starred.value.filter(f => f.url)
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
  offset.value = 0
  list.value?.scrollTo(0, 0)
}
watch([query, unreadOnly], () => {
  active.value = ''
  limit.value = 80
  offset.value = 0
  list.value?.scrollTo(0, 0)
}, { flush: 'sync' })
usePageHistory(() => [section.value, active.value, query.value, unreadOnly.value, limit.value, offset.value],
  ([key, id, text, unread, count, top]) => {
    section.value = key
    query.value = text
    unreadOnly.value = unread
    active.value = id
    limit.value = count
    offset.value = top
    nextTick(() => list.value?.scrollTo(0, top))
  }, {
    samePage: (a, b) => a[0] === b[0] && a[1] === b[1],
    valid: ([key, id]) => (Object.hasOwn(sections, key) || key === '发现订阅' || byId.value.has(key) ||
      (key.startsWith('group:') && grouped.value.has(key.slice(6))) || (key === '特别关注' && starred.value.length > 0)) &&
      (!id || visible.value.some(i => i.id === id && (key !== '特别关注' || byId.value.get(i.feed)?.star))),
  })
const loadingArticles = ref(new Set<string>())
const cacheSize = computed(() => cacheBytes(data.items))
const settingsOpen = ref(false)
watchPostEffect(() => {
  if (!settingsOpen.value || status.saving) return
  const { size, serif, compact, interval, muted } = data
  window.awh.request('reader-settings', {
    preferences: { size, serif, compact, interval, muted },
    bytes: cacheSize.value, legacy: data.items.some(i => i.full === true && !i.feedBlocks),
    translating: translations.size > 0, notes: !!annotated.value.length,
    feeds: data.feeds.some(f => f.url), error: status.saveError,
  })
})
onUnmounted(window.awh.listen(async ({ type, payload }) => {
  if (type !== 'reader-settings') return
  switch (payload.action) {
    case 'open': settingsOpen.value = true; break
    case 'close':
      settingsOpen.value = false
      await nextTick()
      if (!status.saving) window.awh.request('reader-settings-closed')
      else watch(() => status.saving, () => window.awh.request('reader-settings-closed'), { once: true })
      break
    case 'update': {
      const { size, serif, compact, interval, muted } = payload.value
      Object.assign(data, { size, serif, compact, interval, muted })
      break
    }
    case 'clear':
      if (selected.value?.full === true || loadingArticles.value.has(active.value)) active.value = ''
      loadingArticles.value = new Set()
      for (const item of data.items) stopTranslation(item)
      clearCache(data.items)
      break
    case 'import': importText(payload.value); break
    case 'notes':
    case 'opml':
      try {
        const file = payload.action === 'notes'
          ? { name: '阅读摘录.md', content: notesMarkdown(annotated.value, sourceNames.value) }
          : { name: '信息订阅.opml', content: opml(data.feeds) }
        if (await window.awh.builtin('export', file)) window.awh.request('reader-export', '已导出')
      } catch (e) { window.awh.request('reader-export', messageOf(e)) }
  }
}))
function read(story: Story) {
  active.value = story.id
  story.read = true
  if (!story.full) void loadArticle(story)
}
async function loadArticle(story: Story, refreshMedia = false) {
  const { id, url } = story
  const requests = loadingArticles.value
  if (!url.startsWith('https://') || requests.has(id) || translations.has(id)) return
  requests.add(id)
  try {
    const raw = await window.awh.builtin('source', url)
    if (requests !== loadingArticles.value || story.url !== url) return
    const doc = new DOMParser().parseFromString(raw.text, 'text/html')
    const blocks = extractArticle(doc, raw.url, true)
    if (refreshMedia) {
      const before = story.blocks.length
      appendVideos(story.blocks, blocks)
      if (blocks.length) story.videoChecked = true
      notify(story.blocks.length > before ? '已补充原文视频' : '未发现新的视频')
      return
    }
    const length = (rows: Story['blocks']) => rows.reduce((n, b) => n + (b.src || b.video ? 0 : b.text.length), 0)
    const size = length(blocks)
    const previous = length(story.blocks)
    if (blocks.length) story.videoChecked = true
    const newVideos = blocks.some(b => b.video && !story.blocks.some(old => old.video === b.video))
    if (!blocks.length || size < previous) {
      if (newVideos) {
        story.feedBlocks = story.blocks
        story.blocks = [...story.blocks]
        appendVideos(story.blocks, blocks)
        story.full = true
      }
      return
    }
    if (size > previous || newVideos || blocks.filter(b => b.src).length > story.blocks.filter(b => b.src).length) {
      appendVideos(blocks, story.blocks)
      story.feedBlocks = story.blocks
      story.blocks = blocks
      relocateAnnotations(story)
      story.chinese = undefined
      story.full = true
    } else story.full = 'feed'
  } catch (error) {
    if (refreshMedia && requests === loadingArticles.value) fail(error)
    // Keep the feed content available offline and retry on the next open.
  } finally { requests.delete(id) }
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
async function cacheIcon(f: Feed) {
  const url = f.iconUrl
  if (!url || f.icon || recommendationByUrl.get(f.url)?.tile !== undefined) return
  try {
    const image = new Image()
    image.src = await window.awh.builtin('picture', url)
    await image.decode()
    if (url !== f.iconUrl || Math.min(image.naturalWidth, image.naturalHeight) < 8) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const scale = 64 / Math.max(image.naturalWidth, image.naturalHeight)
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale
    canvas.getContext('2d')!.drawImage(image, (64 - w) / 2, (64 - h) / 2, w, h)
    f.icon = canvas.toDataURL('image/webp', .9)
  } catch { /* Keep the generated badge when an icon is unavailable. */ }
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
      void cacheIcon(f)
      data.feeds.push(f)
      data.items = trimCache(data.items)
    } else {
      const original = data.feeds.find(i => i.id === f.id)!
      original.group = f.group.trim()
      original.name = f.name.trim() || original.name
      original.star = f.star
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
        void cacheIcon(f)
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
    importText(await readText(file, 5))
  } catch (e) { fail(e) }
}
function importText(str: string) {
  try {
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
  if (action === 'starred') {
    if (starred.value.length) return navigate('特别关注')
    if (data.feeds.length) {
      choosingStar.value = true
      return
    }
    navigate('发现订阅')
    return notify('添加订阅时勾选「特别关注」即可在组件台查看最新文章')
  }
  if (action === 'feed' && id && byId.value.has(id)) return navigate(id)
  const story = visible.value.find(i => i.id === id)
  navigate(action === 'feed-story' && story && byId.value.has(story.feed) ? story.feed : '全部文章')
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
      <div v-for="g in navGroups" :key="g.key" v-bind="g.key === '特别关注' ? starTarget : {}">
        <button v-if="!g.feeds.length" class="rail-link" @click="choosingStar = true">
          <Star class="starred" />特别关注<small>拖到这里</small>
        </button>
        <div v-else class="rail-label">
          <button class="line grow cut" :aria-current="section === g.key" @click="navigate(g.key); collapse()">
            <Star v-if="g.key === '特别关注'" class="starred" />
            <span class="cut">{{ g.name }}</span><small>{{ counts.get(g.key) || '' }}</small>
          </button>
          <button class="icon-btn small" :aria-expanded="!collapsed.has(g.key)" :title="collapsed.has(g.key) ? '展开分组' : '收起分组'"
            @click="collapsed.has(g.key) ? collapsed.delete(g.key) : collapsed.add(g.key)">
            <ChevronRight v-if="collapsed.has(g.key)" /><ChevronDown v-else />
          </button>
        </div>
        <template v-if="!collapsed.has(g.key)">
          <button v-for="f in g.feeds" :key="f.id" class="rail-link"
            v-bind="g.key === '特别关注' ? {} : starSource(f)"
            :title="f.error || f.name" :aria-current="section === f.id" @click="navigate(f.id); collapse()">
            <SourceBadge :source="f" />
            <span class="cut">{{ f.name }}</span><small>{{ counts.get(f.id) || '' }}</small>
            <Star v-if="f.star && g.key !== '特别关注'" class="starred" aria-label="已特别关注" />
            <RefreshCw v-if="syncing.has(f.id)" class="spin" /><CircleAlert v-else-if="f.error" class="warn" />
          </button>
        </template>
      </div>
    </template>
    <template #header>
      <h1 class="cut">{{ title }}</h1>
      <button v-if="feed" class="icon-btn" :title="feed.star ? '取消特别关注' : '特别关注'" :aria-pressed="!!feed.star"
        @click="feed.star = !feed.star"><Star :class="{ starred: feed.star }" /></button>
      <button v-if="feed" class="icon-btn" title="管理订阅源" @click="edit(feed)"><Pencil /></button>
      <span class="grow" />
      <label class="find-box"><Search /><input ref="search" v-model="query" type="search" :placeholder="section === '发现订阅' ? '搜索订阅源或主题' : '搜索文章与批注'" /></label>
      <template v-if="section !== '发现订阅'">
        <button class="icon-btn" title="标记全部已读" :disabled="!pendingCount" @click="markRead"><CheckCheck /></button>
        <div v-if="section !== '我的收藏'" class="line sync-status">
          <button class="icon-btn" title="刷新 (R)" :disabled="!!syncing.size || !sources.length" @click="sync(sources)"><RefreshCw :class="{ spin: syncing.size }" /></button>
          <small class="subtle cut">{{ syncing.size ? '正在同步' : latest ? time(latest) + ' 更新' : '尚未同步' }}</small>
        </div>
      </template>
      <button v-else class="action" @click="fromFile"><FileUp />导入 OPML 或订阅文件</button>
    </template>
    <div v-if="section === '发现订阅'" ref="list" class="discovery scroll grow" @scroll.passive="offset = list!.scrollTop">
      <div v-if="!query.trim()" class="discover-banner">
        <div class="signal" aria-hidden="true"><Rss /></div>
        <h2>把感兴趣的内容，放到一起读</h2>
        <p>从 {{ recommendations.length }} 个订阅源中选择，或粘贴网站、RSS、Atom 或 JSON Feed 地址。</p>
        <button class="action solid" @click="edit()"><Plus />添加订阅</button>
      </div>
      <section v-for="topic in discovery" :key="topic.title">
        <h3>{{ topic.title }} <small class="subtle">{{ topic.feeds.length }}</small></h3>
        <div class="discovery-grid">
          <div v-for="r in topic.feeds" :key="r.url" class="tile">
            <SourceBadge :source="r" />
            <b :title="r.name">{{ r.name }}</b>
            <button v-if="subscribed.has(r.url)" class="icon-btn accent" title="已订阅" @click="navigate(subscribed.get(r.url)!)"><Check /></button>
            <button v-else class="icon-btn" :title="'订阅 ' + r.name" @click="recommend(r)"><Plus /></button>
            <small class="subtle" :title="r.hint">{{ r.hint }}</small>
          </div>
        </div>
      </section>
      <p v-if="!discovery.length" class="subtle">未找到匹配的订阅源</p>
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
          <div ref="list" class="scroll grow stream" @scroll.passive="offset = list!.scrollTop">
            <button v-for="s in filtered.slice(0, limit)" :key="s.id" class="story"
              :class="{ seen: s.read }" :aria-current="s.id === active" @click="read(s)">
              <div class="line tight">
                <span v-if="!s.read" class="mini-dot" />
                <small class="grow cut">{{ sourceNames.get(s.feed) || '已取消订阅' }}</small>
                <small v-if="translations.has(s.id)" class="accent">翻译中</small>
                <small v-else-if="s.chinese">已翻译</small>
                <Bookmark v-if="s.favorite" /><CalendarClock v-if="s.later" /><MessageSquareText v-if="s.note || s.highlights?.length" />
                <time>{{ time(s.time) }}</time>
              </div>
              <b>{{ s.title }}</b>
              <p v-if="!data.compact && s.blocks.length">{{ s.blocks.find(b => !b.src && !b.video)?.text.slice(0, 160) }}</p>
            </button>
            <button v-if="filtered.length > limit" class="rail-link" @click="limit += 80">查看更多</button>
            <div v-if="!filtered.length" class="blank-slate">
              <Inbox /><h3>{{ query ? '没有匹配的文章' : '暂无文章' }}</h3>
              <button v-if="query" class="action" @click="query = ''">清空搜索</button>
              <button v-else-if="!sources.length" class="action" @click="navigate('发现订阅')">发现订阅</button>
              <button v-else-if="section !== '我的收藏'" class="action" :disabled="!!syncing.size" @click="sync(sources)">刷新订阅</button>
            </div>
          </div>
        </section>
        <ReadingPane v-if="selected" ref="readingPane" v-model:fullscreen="fullscreen" :data="data" :item="selected" :prev="index > 0" :next="index < filtered.length - 1"
          :loading="loadingArticles.has(selected.id)"
          :translating="translations.has(selected.id)" @translate="translate(selected, $event)" @stop="stopTranslation(selected)"
          @step="step" @back="active = ''" @refresh-media="loadArticle(selected, true)" />
        <div v-else class="blank-slate paper">
          <BookOpen /><h3>{{ pendingCount ? pendingCount + ' 篇未读文章' : '选择一篇文章开始阅读' }}</h3>
          <button v-if="filtered.length" class="action" @click="read(filtered.find(s => !s.read) || filtered[0])">开始阅读</button>
          <small v-if="filtered.length">J / K 切换文章 · S 收藏 · L 稍后阅读</small>
        </div>
      </div>
    </template>
  </Desk>
  <DeskDialog v-if="choosingStar" title="选择要特别关注的订阅源" @close="choosingStar = false">
    <button v-for="f in data.feeds" :key="f.id" type="button" class="rail-link"
      @click="f.star = true; choosingStar = false; navigate(f.id)">
      <SourceBadge :source="f" /><span class="cut">{{ f.name }}</span><small>{{ f.group }}</small><Star />
    </button>
  </DeskDialog>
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
    <label class="line"><input v-model="pending.star" type="checkbox" role="switch" aria-label="特别关注" />
      特别关注<small class="subtle">在组件台显示此来源的最新文章</small>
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
</template>

<style scoped src="./reader.css"></style>
