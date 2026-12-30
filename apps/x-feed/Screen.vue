<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { useStarDrag } from '../../packages/ui/starDrag'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ZoomControls from '../../packages/ui/ZoomControls.vue'
import I from '../../packages/ui/Icon.vue'
import type { Author, FeedAI, FeedSource, Media, Post } from '../../packages/shared/feed'
import { cacheTranslation, clearTranslations, displayTime, kinds, mergePosts, message, seedSubscriptions, type FeedState, type Subscription } from './state'
import { useFeed } from './useFeed'
import Portrait from './Portrait.vue'
import { Compass } from 'lucide-vue-next'
import Discovery from './Discovery.vue'
import { topics, type Recommendation } from './discovery'
import Subscriptions from './Subscriptions.vue'
import PostRow from './PostRow.vue'
const props = defineProps<{ initial: FeedState }>()
const {
  data,
  api,
  now,
  syncing,
  translating,
  resetSource,
  queue,
  readPublic,
  waiting,
  error,
  failures,
  pending,
  visible,
  authors,
  groups,
  focused,
  current,
  available,
  unread,
  synced,
  add,
  unsubscribe,
  sync,
} = useFeed(props.initial)
const names = {
  all: '全部动态',
  recent: '近 24 小时',
  unread: '未读',
  saved: '我的收藏',
  group: '分组',
  author: '博主主页',
  post: '推文详情',
  discover: '发现订阅',
  manage: '管理订阅',
  search: '搜索',
}
type Page = keyof typeof names
const page = ref<Page>('all'),
  group = ref(''),
  postId = ref('')
const title = computed(() => (page.value === 'group' ? group.value || '未分组' : names[page.value]))
const nav = [
  ['all', 'layers'],
  ['recent', 'clock'],
  ['unread', 'mail'],
  ['saved', 'bookmark'],
] as const
const expanded = ref(new Set([data.groups[0]?.name || '']))
const { starSource, starTarget } = useStarDrag()
const starred = computed(() => data.authors.filter(a => a.star))
const counts = computed(() => {
  const map = new Map<string, number>()
  for (const p of unread.value) map.set(p.author, (map.get(p.author) || 0) + 1)
  return map
})
const byGroup = computed(() => {
  const map = new Map<string, Subscription[]>()
  for (const a of data.authors) {
    if (!map.has(a.group)) map.set(a.group, [])
    map.get(a.group)!.push(a)
  }
  return map
})
function count(group: string) {
  return byGroup.value.get(group)?.reduce((n, a) => n + (counts.value.get(a.id) || 0), 0)
}
const scope = computed(() => {
  if (page.value === 'author') return current.value ? [current.value] : []
  if (page.value === 'group') return byGroup.value.get(group.value) || []
  return data.authors
})
const refreshing = computed(() => scope.value.some(a => queue.has(a.id)))
const failed = computed(() => scope.value.filter(a => failures.has(a.id) && !queue.has(a.id)))
const retryable = computed(() => scope.value.filter(a =>
  !queue.has(a.id) && (failures.has(a.id) || Number.isFinite(waiting.value.get(a.id)?.until))))
const canRetry = computed(() => retryable.value.some(a => {
  const issue = waiting.value.get(a.id)
  return !issue || issue.retryAt <= now.value || issue.retryAt < issue.until
}))
const dismissed = ref(false)
watch([failed, waiting], () => { dismissed.value = false })
const sourceNotices = computed(() => {
  const issues = new Map<string, { count: number; at: number }>()
  for (const a of scope.value) {
    const item = waiting.value.get(a.id)
    if (!item) continue
    const group = issues.get(item.reason) || { count: 0, at: item.until }
    group.count++
    group.at = Math.min(group.at, item.until)
    issues.set(item.reason, group)
  }
  return [...issues].map(([reason, { count, at }]) => {
    if (!Number.isFinite(at)) return reason + ' · ' + count + ' 个订阅需要检查配置'
    const time = new Date(at).toLocaleTimeString('zh-CN', { hour12: false })
    return reason + ' · ' + count + ' 个订阅等待补同步 · ' + time + ' 自动重试'
  })
})
const scroller = ref<HTMLElement>(),
  search = ref<HTMLInputElement>()
const narrow = matchMedia('(max-width: 875px)')
const rail = ref(!narrow.matches)
function resize() {
  rail.value = !narrow.matches
}
narrow.addEventListener('change', resize)
const query = ref(''),
  searchAuthors = ref(false),
  managed = ref<string>()
const limit = ref(40)
const keyword = computed(() => query.value.trim().toLowerCase())
const people = computed(() =>
  data.authors.filter(
    (a) =>
      (managed.value === undefined || managed.value === a.group) &&
      (a.name + ' @' + a.handle).toLowerCase().includes(keyword.value)
  )
)
const activeGroup = computed(() => byGroup.value.get(group.value) || [])
const relevant = (p: Post) =>
  (page.value !== 'recent' || p.time >= now.value - 86400000) &&
  (page.value !== 'group' || authors.value.get(p.author)?.group === group.value) &&
  (page.value !== 'author' || p.author === focused.value)
const hidden = computed(() => new Set(pending.value))
const newCount = computed(
  () => available.value.filter((p) => hidden.value.has(p.id) && relevant(p)).length
)
const items = computed(() => {
  if (page.value === 'post') {
    const current = data.posts.find((p) => p.id === postId.value)
    if (!current) return []
    return [
      current,
      ...available.value
        .filter((p) => p.author === current.author && p.id !== current.id)
        .slice(0, 5),
    ]
  }
  if (page.value === 'saved') return data.posts.filter((p) => p.saved)
  if (page.value === 'search')
    return data.posts.filter((p) =>
      (p.text + ' ' + (p.quote?.text || '')).toLowerCase().includes(keyword.value)
    )
  return (page.value === 'unread' ? unread.value : available.value).filter(
    (p) => !hidden.value.has(p.id) && relevant(p)
  )
})
const feedPage = computed(() => ['all', 'recent', 'group', 'unread', 'author'].includes(page.value))
const empty = computed(() =>
  page.value === 'saved'
    ? '还没有收藏'
    : page.value === 'search'
      ? '没有找到匹配的推文'
      : page.value === 'unread'
        ? '未读已清空'
        : page.value === 'post'
          ? '这条推文已不在本地缓存中'
          : refreshing.value
            ? '正在同步…'
            : '暂无动态'
)
const offset = ref(0)
const pageId = computed(() => {
  if (page.value === 'group') return group.value
  if (page.value === 'post') return postId.value
  if (page.value === 'author') return focused.value
  return ''
})
const travel = usePageHistory(
  () => [page.value, pageId.value, query.value, managed.value, searchAuthors.value, limit.value, offset.value],
  ([next, id, text, filter, people, count, top]) => {
    page.value = next
    if (next === 'group') group.value = id
    if (next === 'post') {
      postId.value = id
      focused.value = data.posts.find(p => p.id === id)?.author || ''
    } else focused.value = next === 'author' ? id : ''
    query.value = text
    managed.value = filter
    searchAuthors.value = people
    limit.value = count
    offset.value = top
    void nextTick(() => scroller.value?.scrollTo(0, top))
  }, {
    samePage: (a, b) => a[0] === b[0] && a[1] === b[1],
    valid: ([page, id]) => page === 'post' ? data.posts.some(p => p.id === id)
      : page === 'author' ? authors.value.has(id) : page !== 'group' || !id || byGroup.value.has(id),
  },
)
function go(next: Page, id = '') {
  if (next === 'post') {
    const p = data.posts.find((p) => p.id === id)
    if (p) {
      p.read = true
      focused.value = p.author
    }
    postId.value = id
  } else if (next === 'author') focused.value = id
  else focused.value = ''
  if (next === 'group') {
    if (page.value === 'group' && group.value === id && expanded.value.has(id))
      expanded.value.delete(id)
    else expanded.value.add(id)
    group.value = id
  }
  if (!['post', 'author', 'search', 'manage'].includes(next)) {
    query.value = ''
    managed.value = undefined
  }
  if (next === 'search' || next === 'manage') {
    query.value = ''
    managed.value = undefined
    searchAuthors.value = false
  }
  page.value = next
  if (narrow.matches) rail.value = false
  limit.value = 40
  reveal()
  if (next === 'search') void nextTick(() => search.value?.focus())
}
function back() {
  if (!travel(-1)) go('all')
}
function reveal() {
  pending.value = []
  offset.value = 0
  scroller.value?.scrollTo(0, 0)
}
watch([query, managed, searchAuthors], () => {
  limit.value = 40
  offset.value = 0
  scroller.value?.scrollTo(0, 0)
}, { flush: 'sync' })
function scroll() {
  const el = scroller.value!
  offset.value = el.scrollTop
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 600 && items.value.length > limit.value)
    limit.value += 40
  if (!data.autoRead || !['all', 'recent', 'author', 'group'].includes(page.value)) return
  const y = el.getBoundingClientRect().top
  const read = new Set<string>()
  for (const row of el.querySelectorAll<HTMLElement>('article[data-id]')) {
    if (row.getBoundingClientRect().bottom > y) break
    read.add(row.dataset.id!)
  }
  for (const p of items.value) if (read.has(p.id) && !p.read) p.read = true
}
const options = ref<'filter' | 'mark' | 'media'>(),
  dialog = ref<HTMLDialogElement>()
const media = ref<Media[]>([]),
  index = ref(0)
const photo = ref<HTMLImageElement>()
const checked = ref(data.kinds.slice()),
  mediaOnly = ref(false)
function popup(mode: typeof options.value) {
  options.value = mode
  if (mode === 'filter') {
    checked.value = data.kinds.slice()
    mediaOnly.value = data.mediaOnly
  }
  void nextTick(() => dialog.value?.showModal())
}
function manageGroup() {
  go('manage')
  managed.value = group.value
}
function previewMedia(images: Media[], selected: number) {
  document.querySelectorAll('video').forEach(video => video.pause())
  index.value = selected
  media.value = images
  popup('media')
}
function apply() {
  if (options.value === 'filter') {
    data.kinds = checked.value
    data.mediaOnly = mediaOnly.value
  } else if (options.value === 'mark') for (const p of unread.value) p.read = true
  options.value = undefined
}
const subs = ref<'add' | 'group' | 'edit' | 'remove' | 'import'>(),
  target = ref<Subscription>(),
  suggestion = ref<Recommendation>()
const following = ref<{ me: Author; users: Author[] }>()
function manage(mode: typeof subs.value, a?: Subscription, account?: Recommendation) {
  suggestion.value = account
  target.value = a
  subs.value = mode
  if (mode !== 'import') following.value = undefined
}
function added(list: Author[], g: string, star: boolean, posts?: Post[]) {
  const created = add(list, g, star)
  expanded.value.add(g)
  if (page.value !== 'manage' && page.value !== 'discover') go('all')
  if (posts && created[0]) mergePosts(data, authors.value.get(created[0].id)!, posts)
  else void sync(created)
}
async function remove(a: Subscription) {
  try {
    await unsubscribe(a)
    if (page.value !== 'manage') go('all')
  } catch (e) {
    error.value = message(e)
  }
  manage(undefined)
}
function connect(kind: FeedSource | 'import') {
  manage(undefined)
  window.awh.request('feed-connect', kind)
}
function ai(task: FeedAI['task'], post?: Post) {
  if (task === '翻译' && post && translating.has(post.id)) return
  const today = new Date().setHours(0, 0, 0, 0)
  const list = post
    ? [post]
    : available.value.filter(
        (p) =>
          p.time >= today &&
          (task === '今日摘要' || authors.value.get(p.author)?.group === group.value)
      )
  const posts = list
    .filter((p) => p.text.trim())
    .slice(0, 30)
    .map((p) => ({ id: p.id, text: task === '翻译' ? p.text : p.text.slice(0, post ? 20000 : 1500) }))
  if (!posts.length) {
    error.value = post ? '没有可发送的推文正文' : '今天暂无可摘要的推文'
    return
  }
  const cached = task === '翻译' ? Object.keys(post?.translations?.texts ?? {}) : undefined
  window.awh.request('feed-ai', { task, language: data.language, posts, cached })
}
async function disconnect() {
  try {
    await window.awh.feed('forget', { id: 'api' })
    api.value = undefined
    error.value = ''
  } catch (e) {
    error.value = message(e)
  }
}
function panel(id: string) {
  focused.value = id
  window.awh.request('feed-panel')
}
function open(link: { id: string } | { handle: string }) {
  window.awh.feed('open', link).catch((e) => (error.value = message(e)))
}
function escape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || options.value || subs.value || document.querySelector(':popover-open'))
    return
  if (narrow.matches && rail.value) rail.value = false
  else if (['post', 'author', 'search'].includes(page.value)) back()
  else window.awh.request('feed-close')
}
window.addEventListener('keydown', escape)
const stop = window.awh.listen(({ type, payload }) => {
  switch (type) {
    case 'opened':
    case 'widget': {
      const first = !data.seeded
      if (type === 'opened') visible.value = true
      seedSubscriptions(data)
      if (first) expanded.value.add(data.groups[0]?.name || '')
      if (type === 'opened' && data.refreshOnOpen) void sync(undefined, 'open')
      else if (first && data.background) void sync(undefined, 'background')
      break
    }
    case 'preferences':
      if (payload.language !== data.language) {
        for (const post of data.posts) if (post.translations) post.translations.language = payload.language
      }
      Object.assign(data, payload)
      break
    case 'disconnect':
      void disconnect()
      break
    case 'app-visibility':
      if (!payload) document.querySelectorAll('video').forEach(video => video.pause())
      break
    case 'hidden':
      visible.value = false
      break
    case 'configured': {
      error.value = ''
      if (payload.rss) {
        const { author, posts } = payload.rss
        add([author], payload.group || '')
        const a = authors.value.get(author.id)!
        resetSource(a.id)
        mergePosts(data, a, posts, author.avatar)
        expanded.value.add(a.group)
        go('all')
      } else {
        resetSource('api')
        api.value = payload.kind
        void sync(data.authors.filter((a) => /^\d+$/.test(a.id)))
      }
      break
    }
    case 'following':
      following.value = payload
      manage('import')
      break
    case 'translating':
      translating.add(payload)
      break
    case 'translated':
      translating.delete(payload.id)
      if (payload.error) error.value = '翻译失败，' + message(payload.error)
      else cacheTranslation(data, payload)
      break
    case 'clear-translations':
      translating.clear()
      clearTranslations(data.posts)
      break
    case 'post':
    case 'author':
      go(type, payload)
      break
    case 'group':
      go('group', payload)
      expanded.value.add(payload)
      break
    case 'edit':
    case 'remove':
      if (authors.value.has(payload)) manage(type, authors.value.get(payload))
      break
    case 'manage':
    case 'unread':
    case 'all':
      go(type)
      break
    case 'sync':
      sync(undefined, 'manual')
      break
    case 'summary':
      ai('今日摘要')
      break
    case 'add':
      manage('add')
      break
  }
})
onUnmounted(() => {
  stop()
  narrow.removeEventListener('change', resize)
  window.removeEventListener('keydown', escape)
})
</script>
<template>
  <div class="x-app">
    <button v-if="rail" class="x-shade" aria-label="收起订阅栏" @click="rail = false"></button>
    <nav v-if="rail" class="x-rail">
      <div class="r x-add">
        <button class="btn blue" @click="manage('add')"><I name="plus" :size="16" />添加订阅</button>
        <button class="btn blue" :aria-pressed="page === 'discover'" @click="go('discover')">
          <Compass :size="16" />发现订阅
        </button>
      </div>
      <button
        v-for="[key, icon] in nav"
        class="x-nav"
        :class="{ chosen: page === key }"
        @click="go(key)"
      >
        <I :name="icon" />{{ names[key]
        }}<small v-if="key === 'unread' && unread.length">{{ unread.length }}</small>
      </button>
      <div class="sp x-groups">
        <div class="x-cap">
          订阅分组<span class="sp"></span
          ><button title="新建分组" @click="manage('group')"><I name="plus" /></button>
        </div>
        <template v-for="g in groups" :key="g.name">
          <button
            class="x-nav"
            :class="{ chosen: page === 'group' && group === g.name }"
            :aria-expanded="expanded.has(g.name)"
            @click="go('group', g.name)"
          >
            <I name="folder" :style="{ color: g.color }" /><span class="cut">{{
              g.name || '未分组'
            }}</span
            ><small>{{ count(g.name) || '' }}</small>
            <I :name="expanded.has(g.name) ? 'down' : 'right'" :size="14" />
          </button>
          <template v-if="expanded.has(g.name)">
            <button
              v-for="a in byGroup.get(g.name)"
              :key="a.id"
              class="x-nav x-indent"
              v-bind="starSource(a)"
              :class="{ chosen: page === 'author' && focused === a.id }"
              @click="go('author', a.id)"
            >
              <Portrait :author="a" :size="23" /><span class="cut">{{ a.name }}</span
              ><small>{{ counts.get(a.id) || '' }}</small>
              <I v-if="a.star" name="star" :size="14" style="color: #ea9800" aria-label="已特别关注" />
            </button>
          </template>
        </template>
        <div v-if="data.authors.length" v-bind="starTarget">
          <div class="x-cap">
            <I name="star" style="color: #ea9800" :size="16" />特别关注
            <span class="sp"></span><span v-if="!starred.length">拖到这里</span>
          </div>
          <button
            v-for="a in starred"
            :key="a.id"
            class="x-nav"
            @click="go('author', a.id)"
          >
            <Portrait :author="a" :size="23" /><span class="cut">{{ a.name }}</span
            ><small>{{ counts.get(a.id) || '' }}</small>
          </button>
        </div>
      </div>
      <button class="x-nav" :class="{ chosen: page === 'manage' }" @click="go('manage')">
        <I name="profile" />管理订阅
      </button>
    </nav>
    <div class="sp x-main">
      <div class="x-head r">
        <button v-if="['post', 'author', 'search'].includes(page)" title="返回" @click="back">
          <I name="back" />
        </button>
        <button v-else title="订阅栏" @click="rail = !rail"><I name="panel" /></button>
        <h1 class="cut">{{ title }}</h1>
        <small class="muted x-count" v-if="page === 'group'">{{ activeGroup.length }} 位博主</small>
        <small v-if="page === 'all'" class="muted x-count" role="status">
          {{ syncing ? '正在同步…' : synced ? displayTime(synced, now) + '更新' : '' }}
        </small>
        <small class="muted x-count" v-if="['saved', 'unread', 'recent'].includes(page)"
          >{{ items.length }} 条</small
        >
        <span class="sp"></span>
        <template v-if="page === 'manage' && !rail">
          <button class="btn" @click="manage('group')"><I name="folderplus" />新建分组</button>
          <button class="btn primary" @click="manage('add')"><I name="plus" />添加订阅</button>
        </template>
        <template v-else-if="page === 'author' && current">
          <button title="刷新" :disabled="refreshing" @click="sync(scope, 'manual')">
            <I name="refresh" :class="{ 'x-spin': refreshing }" />
          </button>
          <button class="btn" @click="manage('edit', current)">编辑订阅</button>
          <button title="博主资料" @click="panel(current.id)"><I name="panel" /></button>
        </template>
        <template v-else-if="feedPage || page === 'saved'">
          <button
            v-if="page === 'unread'"
            class="btn"
            :disabled="!unread.length"
            @click="popup('mark')"
          >
            <I name="check" />全部标为已读
          </button>
          <button v-else title="搜索" @click="go('search')"><I name="search" /></button>
          <button
            v-if="feedPage"
            title="内容筛选"
            :class="{ blue: data.mediaOnly || data.kinds.join() !== kinds.slice(0, 2).join() }"
            @click="popup('filter')"
          >
            <I name="filter" />
          </button>
          <template v-if="['all', 'recent', 'group'].includes(page)">
            <button
              title="刷新"
              :disabled="refreshing"
              @click="sync(scope, 'manual')"
            >
              <I name="refresh" :class="{ 'x-spin': refreshing }" />
            </button>
            <button
              v-if="page !== 'recent'"
              data-assistant-entry class="r blue x-summary"
              :title="page === 'group' ? '分组摘要' : '今日摘要'"
              @click="ai(page === 'group' ? '分组摘要' : '今日摘要')"
            >
              <I name="spark" /><span>{{ page === 'group' ? '分组摘要' : '今日摘要' }}</span>
            </button>
          </template>
        </template>
      </div>
      <div v-if="error" role="alert" class="r x-error">
        <span class="sp">{{ error }}</span>
        <button title="关闭提示" @click="error = ''"><I name="close" /></button>
      </div>
      <div v-else-if="!dismissed && (sourceNotices.length || failed.length)" role="alert" class="r x-error">
        <div class="sp">
          <p v-for="notice in sourceNotices" :key="notice">{{ notice }}</p>
          <p v-if="failed.length">
            {{ failed[0].name }} 更新失败 · {{ failures.get(failed[0].id) }}
            <span v-if="failed.length > 1">（共 {{ failed.length }} 个订阅失败）</span>
            <button v-if="failed.length > 1" class="blue" @click="go('manage')">查看详情</button>
          </p>
        </div>
        <button v-if="retryable.length" class="blue" :disabled="!canRetry" @click="sync(retryable, 'manual')">
          {{ !canRetry ? '等待限流解除' : sourceNotices.length ? '立即重试' : '重试' }}
        </button>
        <button title="关闭提示" @click="dismissed = true"><I name="close" /></button>
      </div>
      <div
        v-if="page === 'manage' || page === 'search' || page === 'discover'"
        class="x-content r x-tools"
        :class="{ 'x-discovery': page === 'discover' }"
      >
        <input
          class="sp"
          ref="search"
          type="search"
          v-model="query"
          :placeholder="page === 'discover' ? '搜索博主、@用户名或主题' : page === 'manage' ? '搜索已订阅的博主' : '搜索本地推文或博主'"
        />
        <select v-if="page === 'manage'" aria-label="筛选分组" v-model="managed">
          <option :value="undefined">全部分组</option>
          <option v-for="g in groups" :value="g.name">{{ g.name || '未分组' }}</option>
        </select>
        <select v-else-if="page === 'discover'" aria-label="筛选主题" v-model="managed">
          <option :value="undefined">全部主题</option>
          <option v-for="t in topics" :key="t.title">{{ t.title }}</option>
        </select>
        <GlassTrack v-else class="x-tabs"
          ><button :aria-pressed="!searchAuthors" @click="searchAuthors = false">推文</button
          ><button :aria-pressed="searchAuthors" @click="searchAuthors = true">
            博主
          </button></GlassTrack
        >
      </div>
      <div class="sp x-scroll" ref="scroller" @scroll.passive="scroll">
        <div class="x-content" :class="{ 'x-discovery': page === 'discover' }">
          <Discovery
            v-if="page === 'discover'"
            :query="query"
            :topic="managed"
            :authors="data.authors"
            @subscribe="manage('add', undefined, $event)"
            @author="go('author', $event)"
            @open="open({ handle: $event })"
          />
          <template v-else-if="page === 'manage' || (page === 'search' && searchAuthors)">
            <div class="x-user muted">
              <span>博主</span><span>订阅分组</span><span>最近同步</span><span>操作</span>
            </div>
            <div v-for="a in people" :key="a.id" class="x-user">
              <button class="r x-gap" @click="go('author', a.id)">
                <Portrait :author="a" :size="36" /><span class="cut"
                  ><b>{{ a.name }}</b
                  ><small v-if="a.handle">@{{ a.handle }}</small></span
                >
              </button>
              <span class="cut"
                ><I
                  name="folder"
                  :style="{ color: groups.find((g) => g.name === a.group)?.color }"
                  :size="15"
                />
                {{ a.group || '未分组' }}</span
              >
              <span v-if="waiting.has(a.id)" class="muted" :title="waiting.get(a.id)?.reason">
                {{ waiting.get(a.id)?.until === Infinity ? '检查连接配置' : '等待补同步' }}
              </span>
              <span v-else-if="failures.has(a.id)" class="x-danger">{{ failures.get(a.id) }}</span>
              <span v-else class="muted">{{ displayTime(a.synced || 0, now) || '尚未同步' }}</span>
              <div class="r x-gap">
                <button title="编辑订阅" @click="manage('edit', a)"><I name="edit" /></button
                ><button title="取消订阅" @click="manage('remove', a)"><I name="close" /></button>
              </div>
            </div>
            <div class="x-empty" v-if="!people.length">没有找到匹配的博主</div>
          </template>
          <template v-else>
            <div v-if="page === 'group'" class="r x-strip x-gap">
              <button
                v-for="a in activeGroup.slice(0, 4)"
                class="r"
                :key="a.id"
                @click="go('author', a.id)"
              >
                <Portrait :author="a" :size="23" /><span class="cut">{{ a.name }}</span>
              </button>
              <span class="sp"></span
              ><button
                class="blue"
                @click="manageGroup"
              >
                管理分组
              </button>
            </div>
            <div class="x-profile" v-if="page === 'author' && current">
              <div class="r x-gap">
                <Portrait :author="current" :size="64" />
                <div>
                  <h2>{{ current.name }}</h2>
                  <span v-if="current.handle" class="muted">@{{ current.handle }}</span>
                </div>
              </div>
              <p v-if="current.bio">{{ current.bio }}</p>
              <div class="r x-gap muted">
                <I name="folder" />{{ current.group || '未分组'
                }}<button
                  v-if="current.handle"
                  class="blue"
                  @click="open({ handle: current.handle })"
                >
                  在 X 查看主页 ↗
                </button>
              </div>
            </div>
            <button v-if="newCount && feedPage" class="x-reveal btn" @click="reveal">
              {{ newCount }} 条新动态 <I name="arrow" :size="15" />
            </button>
            <template v-for="(p, n) in items.slice(0, limit)" :key="p.id">
              <h3 class="muted x-more" v-if="page === 'post' && n === 1">这位博主的更多动态</h3>
              <PostRow
                :post="p"
                :visible="visible"
                :now="now"
                :author="authors.get(p.author)"
                :detail="page === 'post' && n === 0"
                :translating="translating.has(p.id)"
                @open="go('post', $event)"
                @author="go('author', p.author)"
                @profile="panel(p.author)"
                @ai="ai($event, p)"
                @external="open({ id: $event })"
                @toggle="p[$event] = !p[$event]"
                @media="previewMedia"
              />
            </template>
            <div v-if="!items.length" class="x-empty">
              <template v-if="page === 'all' && !data.authors.length">
                <I name="profile" :size="42" class="blue" />
                <h2>订阅第一位博主</h2>
                <p>添加公开账号，开始阅读他们的最新推文。</p>
                <button class="btn primary" @click="manage('add')"><I name="plus" />添加订阅</button>
              </template>
              <template v-else>
                <I
                  :name="page === 'unread' ? 'check' : page === 'saved' ? 'bookmark' : 'layers'"
                  :size="34"
                />{{ empty }}
                <button v-if="page === 'unread'" class="blue" @click="go('all')">
                  查看全部动态
                </button>
              </template>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
  <Subscriptions
    v-if="subs"
    :mode="subs"
    :read-public="readPublic"
    :suggestion="suggestion"
    :target="target"
    :group="page === 'group' ? group : ''"
    :api="api"
    :data="data"
    :following="following"
    @close="manage(undefined)"
    @added="added"
    @remove="remove"
    @connect="connect"
  />
  <dialog
    v-if="options"
    class="x-dialog"
    :class="{ 'x-lightbox': options === 'media' }"
    :data-awh-preview="options === 'media' || undefined"
    :closedby="options === 'media' ? 'any' : undefined"
    ref="dialog"
    @cancel.prevent="options = undefined"
  >
    <template v-if="options === 'media'">
      <div class="r">
        <span class="sp">{{ index + 1 }} / {{ media.length }}</span>
        <ZoomControls v-if="!media[index].video" :photo />
        <button title="关闭预览" @click="options = undefined"><I name="close" /></button>
      </div>
      <video
        v-if="media[index].video"
        :src="media[index].video"
        :poster="media[index].image"
        controls
        autoplay
      ></video>
      <div v-else class="x-photo">
        <img :key="index" ref="photo" :src="media[index].image" referrerpolicy="no-referrer" alt="推文配图" />
      </div>
      <GlassTrack actions v-if="media.length > 1"
        ><button :disabled="!index" title="上一张" @click="index--"><I name="left" /></button
        ><button :disabled="index === media.length - 1" title="下一张" @click="index++">
          <I name="right" /></button
      ></GlassTrack>
    </template>
    <form v-else @submit.prevent="apply">
      <template v-if="options === 'filter'">
        <h2>内容筛选</h2>
        <label class="r x-gap" v-for="kind in kinds"
          ><input type="checkbox" v-model="checked" :value="kind" />{{ kind }}</label
        >
        <label class="x-field"
          >仅显示带媒体的推文<input type="checkbox" role="switch" v-model="mediaOnly"
        /></label>
      </template>
      <template v-else
        ><h2>将 {{ unread.length }} 条推文标为已读？</h2>
        <p>这些推文仍会保留在全部动态中。</p></template
      >
      <div class="r x-gap">
        <span class="sp"></span
        ><button type="button" class="btn" @click="options = undefined">取消</button
        ><button class="btn primary" :disabled="options === 'filter' && !checked.length">
          {{ options === 'filter' ? '应用筛选' : '全部标为已读' }}
        </button>
      </div>
    </form>
  </dialog>
</template>
