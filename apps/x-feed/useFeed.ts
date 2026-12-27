import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import {
  feedDefaults, parseFeed,
  type Author, type Post, type FeedSection, type FeedSource,
} from '../../packages/shared/feed'
import { mergePosts, matches, message, refreshDue, snapshot, translationBytes, type FeedState, type Subscription } from './state'
import { createSources, sourceKey, SourceUnavailable } from './sources'

export function useFeed(initial: FeedState) {
  const data = reactive(initial)
  const api = ref<FeedSource>()
  const now = ref(Date.now())
  const syncing = ref(false)
  const translating = reactive(new Set<string>())
  const cacheSize = computed(() => translationBytes(data.posts))
  const error = ref('')
  const sources = createSources()
  const deferred = reactive(new Set<string>())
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
  const queue = reactive(new Map<string, boolean>())
  const busy = new Set<string>()
  const attempts = new Map<string, number>()
  let rssBusy = 0
  let disposed = false

  function resetSource(id: string) {
    sources.reset(id)
    deferred.delete(id)
    failures.delete(id)
  }
  async function unsubscribe(author: Subscription) {
    if (author.id.startsWith('rss-')) {
      await window.awh.feed('forget', { id: author.id })
      sources.reset(author.id)
    }
    deferred.delete(author.id)
    failures.delete(author.id)
    attempts.delete(author.id)
    data.authors = data.authors.filter((a) => a.id !== author.id)
    data.posts = data.posts.filter((p) => p.author !== author.id || p.saved)
  }

  async function refresh(a: Subscription, key: string, manual: boolean) {
    const id = a.id
    attempts.set(id, Date.now())
    try {
      let update: { posts: Post[]; avatar?: string }
      if (id.startsWith('public-')) {
        const { author, posts } = await sources.readPublic(a.handle, manual)
        if (authors.value.get(id) !== a || author.id !== id) return
        a.name = author.name
        a.bio = author.bio
        update = { posts, avatar: author.avatar }
      } else if (id.startsWith('rss-')) {
        const { author, posts } = parseFeed(await sources.request(key, 'rss', { id }, manual), id)
        update = { posts, avatar: author.avatar }
      } else {
        update = await sources.request(key, 'posts', { id, since: a.since }, manual)
      }
      if (authors.value.get(id) !== a) return
      deferred.delete(id)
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
      if (e instanceof SourceUnavailable) {
        failures.delete(id)
        deferred.add(id)
      } else {
        deferred.delete(id)
        failures.set(id, message(e))
      }
    }
  }

  // Keep each source serial. Slow public mirrors must not hold up API or custom feeds.
  function drain() {
    if (disposed) return
    for (const [id, manual] of queue) {
      const a = authors.value.get(id)
      if (!a) {
        queue.delete(id)
        continue
      }
      const key = sourceKey(id)
      const custom = key.startsWith('rss-')
      if (busy.has(key) || (custom && rssBusy >= 2)) continue
      if (!manual && (sources.issue(id)?.until ?? 0) > Date.now()) {
        failures.delete(id)
        deferred.add(id)
        queue.delete(id)
        continue
      }
      busy.add(key)
      if (custom) rssBusy++
      void refresh(a, key, manual).finally(() => {
        if (custom) rssBusy--
        busy.delete(key)
        queue.delete(id)
        now.value = Date.now()
        drain()
      })
    }
    syncing.value = busy.size > 0
  }
  function sync(only?: Subscription[], mode?: 'open' | 'background' | 'manual') {
    const minutes = mode === 'background' ? data.interval : 0
    const automatic = mode === 'open' || mode === 'background'
    const probes = new Set<string>()
    for (const a of only ?? data.authors) {
      if (queue.has(a.id)) continue
      if (automatic && (deferred.has(a.id) || !refreshDue(a, minutes, Date.now(), attempts.get(a.id)))) continue
      // A manual refresh may probe each blocked source once, not once per subscriber.
      const key = sourceKey(a.id)
      const manual = mode === 'manual' && !probes.has(key) && !!sources.issue(a.id)
      if (manual) probes.add(key)
      // A queued retry must not keep its expired deadline ahead of other sources.
      deferred.delete(a.id)
      queue.set(a.id, manual)
    }
    drain()
  }

  // Failed requests have no new cached content. Retry them separately from the normal RSS interval.
  const waiting = computed(() => new Map([...deferred].map(id => [id, sources.issue(id)])))
  const nextRetry = computed(() => Math.min(...[...waiting.value.values()].map(item => item?.until ?? 0)))
  watch([nextRetry, () => visible.value || data.background], ([at, enabled], _, cleanup) => {
    if (!enabled || !Number.isFinite(at)) return
    let retry: ReturnType<typeof setTimeout>
    function wake() {
      const remaining = at - Date.now()
      if (remaining > 0) retry = setTimeout(wake, Math.min(2147483647, remaining))
      else sync(data.authors.filter(a => deferred.has(a.id) && (sources.issue(a.id)?.until ?? 0) <= Date.now()))
    }
    wake()
    cleanup(() => clearTimeout(retry))
  })

  const timer = setInterval(() => {
    now.value = Date.now()
    if (data.seeded && data.background) void sync(undefined, 'background')
  }, 30000)
  onUnmounted(() => {
    disposed = true
    clearInterval(timer)
  })
  async function status() {
    try {
      api.value = (await window.awh.feed('status')).kind
    } catch (e) {
      error.value = message(e)
    }
    if (data.seeded && data.background) sync(undefined, 'background')
  }
  void status()
  return {
    data,
    api,
    now,
    syncing,
    translating,
    resetSource,
    queue,
    readPublic: sources.readPublic,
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
  }
}
