import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { parseFeed, type Author, type Post, type FeedSource } from '../../packages/shared/feed'
import { mergePosts, matches, message, snapshot, type FeedState, type Subscription } from './state'

export function useFeed(initial: FeedState) {
  const data = reactive(initial)
  const api = ref<FeedSource>()
  const now = ref(Date.now())
  const syncing = ref(false)
  const error = ref('')
  const pending = ref<string[]>([])
  const focused = ref('')
  const visible = ref(false)
  const authors = computed(() => new Map(data.authors.map((a) => [a.id, a])))
  const available = computed(() =>
    data.posts.filter((p) => authors.value.has(p.author) && matches(p, data))
  )
  const unread = computed(() => available.value.filter((p) => !p.read))
  const source = computed(
    () =>
      [
        api.value === 'official' ? 'X 官方 API' : api.value ? '兼容服务' : '',
        data.authors.some((a) => a.id.startsWith('rss-')) ? 'RSS' : '',
      ]
        .filter(Boolean)
        .join(' · ') || '未连接'
  )
  const current = computed(
    () =>
      authors.value.get(focused.value) ||
      authors.value.get(available.value[0]?.author) ||
      data.authors[0]
  )
  const synced = computed(() => Math.max(0, ...data.authors.map((a) => a.synced || 0)))
  function preview() {
    window.awh.request(
      'feed-preview',
      JSON.parse(
        JSON.stringify({
          groups: data.groups.map((g) => g.name),
          author: current.value,
          source: source.value,
          count: data.authors.length,
          synced: synced.value,
          unread: unread.value.length,
          latest: available.value
            .slice(0, 3)
            .map((p) => ({
              id: p.id,
              text: p.text.slice(0, 200),
              name: authors.value.get(p.author)?.name,
              avatar: authors.value.get(p.author)?.avatar,
              time: p.time,
            })),
        })
      )
    )
  }
  let lastSave = Promise.resolve()
  function persist() {
    try {
      const copy = snapshot(data)
      if (copy.posts.length < data.posts.length) data.posts = copy.posts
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
  watch([current, source, unread, synced, () => data.groups], preview, {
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
    data.authors = data.authors.filter((a) => a.id !== author.id)
    data.posts = data.posts.filter((p) => p.author !== author.id || p.saved)
  }
  const paused = new Set<string>()
  function resume() {
    paused.clear()
  }
  const queue = new Set<string>()
  let lastAttempt = 0
  async function sync(only?: Subscription[], background = false) {
    // New subscriptions may arrive while a background refresh is awaiting a response.
    if (syncing.value && !only) return
    for (const a of only ?? data.authors) queue.add(a.id)
    if (syncing.value || !queue.size) return
    lastAttempt = Date.now()
    syncing.value = true
    if (!paused.size) error.value = ''
    const failures: string[] = []
    try {
      for (const id of queue) {
        queue.delete(id)
        const a = authors.value.get(id)
        if (!a) continue
        const key = a.id.startsWith('rss-') ? a.id : 'api'
        if (paused.has(key)) {
          if (!background && !error.value) error.value = '同步已暂停，请检查数据源授权和额度'
          continue
        }
        try {
          let update: { posts: Post[]; avatar?: string }
          if (a.id.startsWith('rss-')) {
            const { author, posts } = parseFeed(await window.awh.feed('rss', { id: a.id }), a.id)
            update = { posts, avatar: author.avatar }
          } else {
            update = await window.awh.feed('posts', { id: a.id, since: a.since })
          }
          if (authors.value.get(a.id) !== a) continue
          const notify = !!a.synced
          const added = mergePosts(data, a, update.posts, update.avatar).filter((p) => matches(p, data))
          if (!added.length || !notify) continue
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
          failures.push(a.name + ' · ' + message(e))
          if (/授权失效|额度不足/.test(message(e))) paused.add(key)
          if (/过于频繁/.test(message(e))) {
            queue.clear()
            break
          }
        }
      }
      if (failures.length)
        error.value =
          failures[0] + (failures.length > 1 ? ' 等 ' + failures.length + ' 个订阅更新失败' : '')
    } finally {
      syncing.value = false
      if (!background) now.value = Date.now()
    }
  }
  const timer = setInterval(() => {
    now.value = Date.now()
    if (data.background && now.value - Math.max(lastAttempt, synced.value) >= data.interval * 60000)
      void sync(undefined, true)
  }, 30000)
  onUnmounted(() => clearInterval(timer))
  async function status() {
    try {
      api.value = (await window.awh.feed('status')).kind
      if (!data.authors.length) return
      if (data.background && Date.now() - synced.value >= data.interval * 60000)
        await sync(undefined, true)
    } catch (e) {
      error.value = message(e)
    }
  }
  void status()
  return {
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
  }
}
