<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import type { Author, FeedAI, FeedSource, Post } from '../../packages/shared/feed'
import { displayTime, kinds, mergePosts, message, type FeedState, type Subscription } from './state'
import { useFeed } from './useFeed'
import Settings from './Settings.vue'
import Portrait from '../../packages/ui/FeedPortrait.vue'
import Subscriptions from './Subscriptions.vue'
import PostRow from './PostRow.vue'
const props = defineProps<{ initial: FeedState }>()
const {
  data,
  api,
  now,
  syncing,
  resume,
  error,
  pending,
  visible,
  authors,
  focused,
  current,
  available,
  unread,
  source,
  synced,
  add,
  unsubscribe,
  sync,
} = useFeed(props.initial)
const names = {
  all: '全部动态',
  unread: '未读',
  saved: '我的收藏',
  group: '分组',
  author: '博主主页',
  post: '推文详情',
  manage: '管理订阅',
  settings: '同步设置',
  search: '搜索',
}
type Page = keyof typeof names
const page = ref<Page>('all'),
  group = ref(''),
  postId = ref('')
const title = computed(() => (page.value === 'group' ? group.value || '未分组' : names[page.value]))
const nav = [
  ['all', 'layers'],
  ['unread', 'mail'],
  ['saved', 'bookmark'],
] as const
const providers = [
  ['official', 'X 官方 API', '使用开发者凭据，按实际用量计费。'],
  ['rss', 'RSS 订阅源', '粘贴已有的 RSS 或 Atom 地址，内容和更新频率取决于订阅源。'],
  ['custom', '第三方服务', '使用兼容 X API v2 的服务地址与密钥。'],
] as const
const groups = computed(() => [
  ...data.groups,
  ...(data.authors.some((a) => !a.group) ? [{ name: '', color: '#73829b' }] : []),
])
const expanded = ref(new Set([data.groups[0]?.name || '']))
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
const intro = ref(!data.onboarded && !data.authors.length)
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
const feedPage = computed(() => ['all', 'group', 'unread', 'author'].includes(page.value))
const empty = computed(() =>
  page.value === 'saved'
    ? '还没有收藏'
    : page.value === 'search'
      ? '没有找到匹配的推文'
      : page.value === 'unread'
        ? '未读已清空'
        : page.value === 'post'
          ? '这条推文已不在本地缓存中'
          : syncing.value
            ? '正在同步…'
            : '暂无动态'
)
const translations = ref<Record<string, string>>({})
const history: {
  page: Page
  offset: number
  id: string
  limit: number
  focused: string
  post: string
}[] = []
function go(next: Page, id = '') {
  if (!['search', 'post', 'author'].includes(next)) history.length = 0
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
  intro.value = false
  page.value = next
  if (narrow.matches) rail.value = false
  limit.value = 40
  reveal()
  if (next === 'search') void nextTick(() => search.value?.focus())
}
function show(next: 'post' | 'author' | 'search', id = '') {
  if (page.value !== next || (next === 'post' && postId.value !== id))
    history.push({
      page: page.value,
      offset: scroller.value?.scrollTop || 0,
      id: group.value,
      limit: limit.value,
      focused: focused.value,
      post: postId.value,
    })
  go(next, id)
}
function back() {
  const p = history.pop()
  if (!p) {
    go('all')
    return
  }
  page.value = p.page
  group.value = p.id
  focused.value = p.focused
  postId.value = p.post
  limit.value = p.limit
  void nextTick(() => scroller.value?.scrollTo(0, p.offset))
}
function reveal() {
  pending.value = []
  scroller.value?.scrollTo(0, 0)
}
watch([query, managed, searchAuthors], () => {
  limit.value = 40
  scroller.value?.scrollTo(0, 0)
})
function scroll() {
  const el = scroller.value!
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 600 && items.value.length > limit.value)
    limit.value += 40
  if (!data.autoRead || !['all', 'author', 'group'].includes(page.value)) return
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
const media = ref<NonNullable<Post['media']>>([]),
  index = ref(0)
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
function dismissIntro() {
  data.onboarded = true
  intro.value = false
}
function manageGroup() {
  go('manage')
  managed.value = group.value
}
function previewMedia(post: Post, selected: number) {
  if (!post.media?.[selected]) return
  index.value = selected
  media.value = post.media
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
  target = ref<Subscription>()
const following = ref<{ me: Author; users: Author[] }>()
function manage(mode: typeof subs.value, a?: Subscription) {
  target.value = a
  subs.value = mode
  if (mode !== 'import') following.value = undefined
}
function added(list: Author[], g: string, star: boolean) {
  const created = add(list, g, star)
  expanded.value.add(g)
  if (page.value !== 'manage') go('all')
  if (api.value) void sync(created)
  else intro.value = true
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
    .map((p) => ({ id: p.id, text: p.text.slice(0, post ? 20000 : 1500) }))
  if (!posts.length) {
    error.value = post ? '没有可发送的推文正文' : '今天暂无可摘要的推文'
    return
  }
  window.awh.request('feed-ai', { task, language: data.language, posts })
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
      visible.value = true
      if (data.refreshOnOpen) void sync()
      break
    case 'hidden':
      visible.value = false
      break
    case 'configured': {
      data.onboarded = true
      intro.value = false
      error.value = ''
      resume()
      if (payload.rss) {
        const { author, posts } = payload.rss
        add([author], payload.group || '')
        const a = authors.value.get(author.id)!
        mergePosts(data, a, posts, author.avatar)
        expanded.value.add(a.group)
        go('all')
      } else {
        api.value = payload.kind
        void sync(data.authors.filter((a) => !a.id.startsWith('rss-')))
      }
      break
    }
    case 'following':
      following.value = payload
      manage('import')
      break
    case 'translated':
      translations.value[payload.id] = payload.text
      break
    case 'post':
    case 'author':
      show(type, payload)
      break
    case 'edit':
    case 'remove':
      if (authors.value.has(payload)) manage(type, authors.value.get(payload))
      break
    case 'unread':
    case 'settings':
    case 'all':
      if (data.onboarded || type === 'settings') go(type)
      break
    case 'sync':
      void sync()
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
  <div v-if="intro" class="x-welcome">
    <div>
      <div class="x-symbol">𝕏</div>
      <h1>选择数据源</h1>
      <button class="provider r" v-for="[kind, label, tip] in providers" @click="connect(kind)">
        <span class="x-provider" :class="kind"
          ><I
            :name="kind === 'official' ? 'profile' : kind === 'rss' ? 'layers' : 'device'"
            :size="21"
        /></span>
        <span class="sp"
          ><b>{{ label }}</b
          ><small>{{ tip }}</small></span
        ><I name="right" />
      </button>
      <button
        class="blue"
        @click="dismissIntro"
      >
        {{ data.onboarded ? '返回' : '稍后设置' }}
      </button>
    </div>
  </div>
  <div v-else class="x-app">
    <button v-if="rail" class="x-shade" aria-label="收起订阅栏" @click="rail = false"></button>
    <nav v-if="rail" class="x-rail">
      <button class="btn blue x-add" @click="manage('add')"><I name="plus" />添加订阅</button>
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
          </button>
          <template v-if="expanded.has(g.name)">
            <button
              v-for="a in byGroup.get(g.name)"
              :key="a.id"
              class="x-nav x-indent"
              :class="{ chosen: page === 'author' && focused === a.id }"
              @click="show('author', a.id)"
            >
              <Portrait :author="a" :size="23" /><span class="cut">{{ a.name }}</span
              ><small>{{ counts.get(a.id) || '' }}</small>
            </button>
          </template>
        </template>
        <template v-if="data.authors.some((a) => a.star)">
          <div class="x-cap">
            特别关注<span class="sp"></span><I name="star" style="color: #ea9800" :size="16" />
          </div>
          <button
            v-for="a in data.authors.filter((a) => a.star)"
            :key="a.id"
            class="x-nav"
            @click="show('author', a.id)"
          >
            <Portrait :author="a" :size="23" /><span class="cut">{{ a.name }}</span
            ><small>{{ counts.get(a.id) || '' }}</small>
          </button>
        </template>
      </div>
      <button class="x-nav" :class="{ chosen: page === 'manage' }" @click="go('manage')">
        <I name="profile" />管理订阅
      </button>
      <button class="x-nav" :class="{ chosen: page === 'settings' }" @click="go('settings')">
        <I name="settings" />同步设置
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
        <small class="muted x-count" v-if="page === 'saved' || page === 'unread'"
          >{{ items.length }} 条</small
        >
        <span class="sp"></span>
        <template v-if="page === 'manage'">
          <button class="btn" @click="manage('group')"><I name="folderplus" />新建分组</button>
          <button class="btn primary" @click="manage('add')"><I name="plus" />添加订阅</button>
        </template>
        <template v-else-if="page === 'author' && current">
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
          <button v-else title="搜索" @click="show('search')"><I name="search" /></button>
          <button
            v-if="feedPage"
            title="内容筛选"
            :class="{ blue: data.mediaOnly || data.kinds.join() !== kinds.slice(0, 2).join() }"
            @click="popup('filter')"
          >
            <I name="filter" />
          </button>
          <template v-if="page === 'all' || page === 'group'">
            <button
              title="刷新"
              :disabled="syncing"
              @click="sync(page === 'group' ? byGroup.get(group) || [] : undefined)"
            >
              <I name="refresh" :class="{ 'x-spin': syncing }" />
            </button>
            <button
              class="r blue x-summary"
              :title="page === 'group' ? '分组摘要' : '今日摘要'"
              @click="ai(page === 'group' ? '分组摘要' : '今日摘要')"
            >
              <I name="spark" /><span>{{ page === 'group' ? '分组摘要' : '今日摘要' }}</span>
            </button>
          </template>
        </template>
      </div>
      <div v-if="error" role="alert" class="r x-error">
        <span class="sp">{{ error }}</span
        ><button class="blue" @click="intro = true">数据源</button
        ><button title="关闭提示" @click="error = ''"><I name="close" /></button>
      </div>
      <div v-if="page === 'manage' || page === 'search'" class="x-content r x-tools">
        <input
          class="sp"
          ref="search"
          type="search"
          v-model="query"
          :placeholder="page === 'manage' ? '搜索已订阅的博主' : '搜索本地推文或博主'"
        />
        <select v-if="page === 'manage'" aria-label="筛选分组" v-model="managed">
          <option :value="undefined">全部分组</option>
          <option v-for="g in groups" :value="g.name">{{ g.name || '未分组' }}</option>
        </select>
        <GlassTrack v-else class="x-tabs"
          ><button :aria-pressed="!searchAuthors" @click="searchAuthors = false">推文</button
          ><button :aria-pressed="searchAuthors" @click="searchAuthors = true">
            博主
          </button></GlassTrack
        >
      </div>
      <div class="sp x-scroll" ref="scroller" @scroll.passive="scroll">
        <div class="x-content">
          <Settings
            v-if="page === 'settings'"
            :api="!!api"
            @disconnect="disconnect"
            :data="data"
            :source="source"
            :synced="synced"
            :now="now"
            @connect="intro = true"
            @filter="popup('filter')"
            @manage="go('manage')"
          />
          <template v-else-if="page === 'manage' || (page === 'search' && searchAuthors)">
            <div class="x-user muted">
              <span>博主</span><span>订阅分组</span><span>最近同步</span><span>操作</span>
            </div>
            <div v-for="a in people" :key="a.id" class="x-user">
              <button class="r x-gap" @click="show('author', a.id)">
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
              <span class="muted">{{ displayTime(a.synced || 0, now) || '尚未同步' }}</span>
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
                v-for="a in activeGroup.slice(0, 3)"
                class="r"
                :key="a.id"
                @click="show('author', a.id)"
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
              <p>{{ current.bio }}</p>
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
                :now="now"
                :author="authors.get(p.author)"
                :detail="page === 'post' && n === 0"
                :translation="translations[p.id]"
                @open="show('post', $event)"
                @author="show('author', p.author)"
                @profile="panel(p.author)"
                @ai="ai($event, p)"
                @external="open({ id: $event })"
                @toggle="p[$event] = !p[$event]"
                @media="previewMedia(p, $event)"
              />
            </template>
            <div v-if="!items.length" class="x-empty">
              <template v-if="page === 'all' && !data.authors.length">
                <I name="profile" :size="42" class="blue" />
                <h2>订阅第一位博主</h2>
                <p>添加公开账号，开始阅读他们的最新推文。</p>
                <div class="r x-gap">
                  <button class="btn primary" @click="manage('add')">
                    <I name="plus" />添加订阅</button
                  ><button class="btn" @click="connect('import')">导入关注</button>
                </div>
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
    ref="dialog"
    @cancel.prevent="options = undefined"
  >
    <template v-if="options === 'media'">
      <div class="r">
        <span class="sp">{{ index + 1 }} / {{ media.length }}</span
        ><button title="关闭预览" @click="options = undefined"><I name="close" /></button>
      </div>
      <video
        v-if="media[index].video"
        :src="media[index].video"
        :poster="media[index].image"
        controls
        autoplay
      ></video>
      <img v-else :src="media[index].image" referrerpolicy="no-referrer" alt="推文配图" />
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
