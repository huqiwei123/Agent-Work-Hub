import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import {
  feedDefaults, parseFeed, publicHosts, publicId, username,
  type Author, type Post, type FeedSection, type FeedSource,
} from '../../packages/shared/feed'
import { mergePosts, matches, message, refreshDue, snapshot, translationBytes, type FeedState, type Subscription } from './state'

export async function readPublic(input: string, unavailable = new Set<string>()) {
  const name = username(input)
  for (const host of publicHosts) {
    if (unavailable.has(host)) continue
    try {
      const xml = await window.awh.feed('public', { host, name })
      return parseFeed(xml, publicId(name), host)
    } catch (e) {
      if (/过于频繁|无法连接|授权失效/.test(message(e))) unavailable.add(host)
    }
  }
  throw Error('暂时无法读取公开 RSS，请确认用户名或稍后重试')
}

export function useFeed(initial: FeedState) {
  const data = reactive(initial)
  const api = ref<FeedSource>()
  const now = ref(Date.now())
  const syncing = ref(false)
  const translating = reactive(new Set<string>())
  const cacheSize = computed(() => translationBytes(data.posts))
  const error = ref('')
  const failures = reactive(new Map<string, string>())
  const pending = ref<string[]>([])
  const focused = ref('')
  const visible = ref(false)
  const authors = computed(() => new Map(data.authors.map((a) => [a.id, a])))
  const groups = computed(() => [
    ...data.groups,
    ...(data.authors.some(a => !a.group) ? [{ name: '', color: '#73829b' }] : []),
  ])
  const available = computed(() =>
    data.posts.filter((p) => authors.value.has(p.author) && matches(p, data))
  )
  const unread = computed(() => available.value.filter((p) => !p.read))
  const current = computed(
    () =>
      authors.value.get(focused.value) ||
      authors.value.get(available.value[0]?.author) ||
      data.authors[0]
  )
  const synced = computed(() => Math.max(0, ...data.authors.map((a) => a.synced || 0)))
  const preferences = computed(() => Object.fromEntries(
    (Object.keys(feedDefaults) as (keyof typeof feedDefaults)[]).map(key => [key, data[key]])
  ))
  function preview() {
    const sections: FeedSection[] = data.authors.filter(a => a.star)
      .map(({ id, name, avatar }) => ({ id, name, avatar, unread: 0, posts: [] }))
    const byAuthor = new Map(sections.map(section => [section.id, section]))
    for (const post of available.value) {
      const section = byAuthor.get(post.author)
      if (!section) continue
      if (!post.read) section.unread++
      if (section.posts.length >= 8) continue
      const { id, text, time, read, quote } = post
      section.posts.push({ id, text, time, read, quote: quote && { name: quote.name, text: quote.text } })
    }
    sections.sort((a, b) => (b.posts[0]?.time ?? 0) - (a.posts[0]?.time ?? 0))
    window.awh.request(
      'feed-preview',
      JSON.parse(
        JSON.stringify({
          preferences: preferences.value,
          api: api.value,
          syncing: syncing.value,
          translationBytes: cacheSize.value,
          translating: translating.size > 0,
          groups: data.groups.map((g) => g.name),
          author: current.value,
          count: data.authors.length,
          unread: sections.reduce((sum, section) => sum + section.unread, 0),
          sections,
        })
      )
    )
  }
  let lastSave = Promise.resolve()
  function persist() {
    try {
      const copy = snapshot(data)
      if (copy.posts.length < data.posts.length ||
          copy.posts.some((post, i) => !post.translations && data.posts[i].translations))
        data.posts = copy.posts
      lastSave = lastSave
        .then(() => window.awh.save(copy))
        .catch((e) => {
          error.value = '保存失败，' + message(e)
        })
    } catch (e) {
      error.value = message(e)
    }
  }
  watch(data, persist, { deep: true })
  watch([current, api, unread, synced, syncing, preferences, groups, authors, cacheSize, () => translating.size], preview, {
    immediate: true,
    deep: true,
  })
  function add(list: Author[], group: string, star = false) {
    const created: Subscription[] = []
    const ids = new Set(authors.value.keys())
    for (const a of list) {
      if (ids.has(a.id)) continue
      ids.add(a.id)
      const item = { ...a, group, star, alert: star }
      data.authors.push(item)
      created.push(item)
    }
    return created
  }
  async function unsubscribe(author: Subscription) {
    if (author.id.startsWith('rss-')) await window.awh.feed('forget', { id: author.id })
    failures.delete(author.id)
    attempts.delete(author.id)
    data.authors = data.authors.filter((a) => a.id !== author.id)
    data.posts = data.posts.filter((p) => p.author !== author.id || p.saved)
  }
  const paused = new Set<string>()
  function resume() {
    paused.clear()
  }
  const queue = new Set<string>()
  const attempts = new Map<string, number>()
  async function sync(only?: Subscription[], automatic?: 'open' | 'background') {
    // New subscriptions may arrive while a background refresh is awaiting a response.
    if (syncing.value && !only) return
    const minutes = automatic === 'background' ? data.interval : 0
    for (const a of only ?? data.authors) {
      if (automatic && !refreshDue(a, minutes, Date.now(), attempts.get(a.id))) continue
      queue.add(a.id)
    }
    if (syncing.value || !queue.size) return
    syncing.value = true
    const unavailable = new Set<string>()
    async function refresh(id: string) {
      const a = authors.value.get(id)
      if (!a) return
      const key = /^\d+$/.test(id) ? 'api' : id
      if (paused.has(key) || unavailable.has(key)) return
      attempts.set(id, Date.now())
      try {
        let update: { posts: Post[]; avatar?: string }
        if (id.startsWith('public-')) {
          const { author, posts } = await readPublic(a.handle, unavailable)
          if (authors.value.get(id) !== a || author.id !== id) return
          a.name = author.name
          a.bio = author.bio
          update = { posts, avatar: author.avatar }
        } else if (id.startsWith('rss-')) {
          const { author, posts } = parseFeed(await window.awh.feed('rss', { id }), id)
          update = { posts, avatar: author.avatar }
        } else {
          update = await window.awh.feed('posts', { id, since: a.since })
        }
        if (authors.value.get(id) !== a) return
        failures.delete(id)
        const notify = !!a.synced
        const added = mergePosts(data, a, update.posts, update.avatar).filter((p) => matches(p, data))
        if (!added.length || !notify) return
        if (visible.value) pending.value.push(...added.map((p) => p.id))
        if (data.notify && (!data.starredOnly || (a.star && a.alert))) {
          window.awh.request('feed-alert', {
            id: added[0].id,
            name: a.name,
            text: data.showText ? added[0].text.slice(0, 90) : '',
            count: added.length,
          })
        }
      } catch (e) {
        if (authors.value.get(id) !== a) return
        failures.set(id, message(e))
        if (/授权失效|额度不足/.test(message(e))) paused.add(key)
        if (/过于频繁/.test(message(e))) unavailable.add(key)
      }
    }
    try {
      while (queue.size) {
        const batch: string[] = []
        for (const id of queue) {
          if (!id.startsWith('public-') && batch.length) break
          queue.delete(id)
          batch.push(id)
          if (!id.startsWith('public-') || batch.length === 3) break
        }
        await Promise.all(batch.map(refresh))
      }
    } finally {
      syncing.value = false
      now.value = Date.now()
    }
  }
  const timer = setInterval(() => {
    now.value = Date.now()
    if (data.seeded && data.background) void sync(undefined, 'background')
  }, 30000)
  onUnmounted(() => clearInterval(timer))
  async function status() {
    try {
      api.value = (await window.awh.feed('status')).kind
    } catch (e) {
      error.value = message(e)
    }
    if (data.seeded && data.background) await sync(undefined, 'background')
  }
  void status()
  return {
    data,
    api,
    now,
    syncing,
    translating,
    resume,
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
  }
}
