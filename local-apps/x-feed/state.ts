import type { Author, Post } from '../../packages/shared/feed.ts'
export const kinds = ['原创推文', '引用推文', '转推', '回复'] as const
export const colors = ['#386cf7', '#8e69df', '#1caa88', '#de833f', '#dd5d87', '#6c809b']
export type Subscription = Author & {
  group: string
  star: boolean
  alert: boolean
  since?: string
  synced?: number
}
export function initial() {
  return {
    onboarded: false,
    authors: [] as Subscription[],
    groups: [] as { name: string; color: string }[],
    posts: [] as Post[],
    kinds: ['原创推文', '引用推文'] as Post['kind'][],
    mediaOnly: false,
    refreshOnOpen: true,
    background: true,
    interval: 15,
    autoRead: true,
    language: '简体中文',
    notify: false,
    starredOnly: true,
    showText: false,
  }
}
export type FeedState = ReturnType<typeof initial>
export function restore(saved: unknown) {
  const state = initial()
  if (saved === null || (Array.isArray(saved) && !saved.length)) return state
  const input = saved as FeedState
  if (
    !Array.isArray(input?.authors) ||
    !Array.isArray(input?.posts) ||
    !Array.isArray(input?.groups)
  )
    throw Error('订阅数据无法读取，请检查工作空间备份。')
  return Object.assign(state, input)
}
export function mergePosts(state: FeedState, author: Subscription, rows: Post[], avatar?: string) {
  if (avatar) author.avatar = avatar
  const entries = new Map(state.posts.map((p) => [p.id, p]))
  const added: Post[] = []
  const cursor = author.since
  for (const post of rows) {
    const prev = entries.get(post.id)
    // A bounded cache can evict older RSS items that still appear in the next response.
    if (!prev && (!cursor || BigInt(post.id) > BigInt(cursor))) added.push(post)
    if (!prev || prev.author === author.id || !state.authors.some((a) => a.id === prev.author))
      entries.set(post.id, { ...post, read: prev?.read, saved: prev?.saved })
    if (!author.since || BigInt(post.id) > BigInt(author.since))
      author.since = post.id
  }
  author.synced = Date.now()
  state.posts = [...entries.values()].sort((a, b) => b.time - a.time || b.id.localeCompare(a.id))
  return added
}
// Keep saved links and subscriptions ahead of expendable cache in the SDK's 2M state row.
export function snapshot(data: FeedState) {
  const posts: Post[] = []
  let available = 1900000 - JSON.stringify({ ...data, posts: [] }).length
  for (const p of data.posts.filter((p) => p.saved).concat(data.posts.filter((p) => !p.saved))) {
    const size = JSON.stringify(p).length + 1
    if (size > available && !p.saved) continue
    available -= size
    posts.push(p)
  }
  if (available < 0) throw Error('收藏和订阅已超出容量，请清理后再试')
  return JSON.parse(
    JSON.stringify({ ...data, posts: posts.sort((a, b) => b.time - a.time) })
  ) as FeedState
}
export function matches(p: Post, state: FeedState) {
  return state.kinds.includes(p.kind) && (!state.mediaOnly || !!p.media?.length)
}
export function displayTime(time: number, now: number) {
  if (!time) return ''
  const seconds = (now - time) / 1000
  if (seconds < 60) return '刚刚'
  if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟前'
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时前'
  return new Date(time).toLocaleDateString('zh-CN')
}
export const message = (error: unknown) =>
  String(error).replace(/^(Error: )?(Error invoking remote method '.+?': )?(Error: )?/, '')
