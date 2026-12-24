import { feedDefaults, publicId, type Author, type Post } from '../../packages/shared/feed.ts'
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
    seeded: false,
    authors: [] as Subscription[],
    groups: [] as { name: string; color: string }[],
    posts: [] as Post[],
    kinds: ['原创推文', '引用推文'] as Post['kind'][],
    mediaOnly: false,
    ...feedDefaults,
  }
}
export type FeedState = ReturnType<typeof initial>
const starters = {
  LLM: [
    ['karpathy', 'Andrej Karpathy', '1296667294148382721/9Pr6XrPB_400x400.jpg'],
    ['rasbt', 'Sebastian Raschka', '1661187442043486209/a3E4t1eV_400x400.jpg'],
    ['natolambert', 'Nathan Lambert', '2051823244832083968/Nr0pT8-V_400x400.jpg'],
    ['OpenAI', 'OpenAI', '1885410181409820672/ztsaR0JW_400x400.jpg'],
  ],
  Agent: [
    ['hwchase17', 'Harrison Chase', '1569345624935485442/R67C4wCQ_400x400.jpg'],
    ['jerryjliu0', 'Jerry Liu', '1283610285031460864/1Q4zYhtb_400x400.jpg'],
    ['swyx', 'swyx', '2073162797354217472/hNny55eF_400x400.jpg'],
    ['AnthropicAI', 'Anthropic', '1798110641414443008/XP8gyBaY_400x400.jpg'],
  ],
  'Agent 应用': [
    ['simonw', 'Simon Willison', '378800000261649705/be9cc55e64014e6d7663c50d7cb9fc75_400x400.jpeg'],
    ['steipete', 'Peter Steinberger', '1131851609774985216/OcsssQ9J_400x400.png'],
    ['bcherny', 'Boris Cherny', '1902044548936953856/J2jeik0t_400x400.jpg'],
  ],
  'AI 前沿': [
    ['demishassabis', 'Demis Hassabis', '1990472620614053888/xrAu0wQL_400x400.jpg'],
    ['AndrewYNg', 'Andrew Ng', '733174243714682880/oyG30NEH_400x400.jpg'],
    ['DrJimFan', 'Jim Fan', '1554922493101559808/SYSZhbcd_400x400.jpg'],
    ['GoogleDeepMind', 'Google DeepMind', '1695024885070737408/-M-HSH5P_400x400.jpg'],
  ],
}
export function seedSubscriptions(state: FeedState) {
  if (state.seeded) return
  state.seeded = true
  const existing = new Set(state.authors.map(a => a.handle.toLowerCase()))
  for (const [index, [group, accounts]] of Object.entries(starters).entries()) {
    for (const [handle, name, image] of accounts) {
      if (existing.has(handle.toLowerCase())) continue
      if (!state.groups.some(g => g.name === group)) state.groups.push({ name: group, color: colors[index] })
      state.authors.push({
        id: publicId(handle), handle, name, group, star: false, alert: false,
        avatar: 'https://pbs.twimg.com/profile_images/' + image,
      })
    }
  }
}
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
export function refreshDue(author: Subscription, minutes: number, now: number, attempted = 0) {
  // Both public RSS providers advertise a 40-minute cache lifetime.
  const interval = author.id.startsWith('public-') ? Math.max(40, minutes) : minutes
  return now - Math.max(author.synced || 0, attempted) >= interval * 60000
}
export function mergePosts(state: FeedState, author: Subscription, rows: Post[], avatar?: string) {
  if (avatar) author.avatar = avatar
  const entries = new Map(state.posts.map((p) => [p.id, p]))
  const added: Post[] = []
  const cursor = author.since
  const publicFeed = author.id.startsWith('public-')
  const firstDay = Date.now() - 86400000
  for (const post of rows) {
    const prev = entries.get(post.id)
    // A bounded cache can evict older RSS items that still appear in the next response.
    const newer = !cursor || BigInt(post.id) > BigInt(cursor)
    if (!prev && newer) added.push(post)
    const read = prev ? prev.read : publicFeed && (cursor ? !newer : post.time < firstDay)
    if (!prev || prev.author === author.id || !state.authors.some((a) => a.id === prev.author) ||
        (prev.kind === '转推' && post.kind !== '转推'))
      entries.set(post.id, {
        ...post, read, saved: prev?.saved,
        translations: prev?.text === post.text ? prev.translations : undefined,
      })
    if (!author.since || BigInt(post.id) > BigInt(author.since))
      author.since = post.id
  }
  author.synced = Date.now()
  state.posts = [...entries.values()].sort((a, b) => b.time - a.time || b.id.localeCompare(a.id))
  return added
}
export function cacheTranslation(state: FeedState, result: {
  id: string; source: string; language: string; defaultLanguage: string; text?: string
}) {
  const post = state.posts.find(p => p.id === result.id)
  if (!post || post.text !== result.source) return
  const { language, defaultLanguage, text } = result
  if (text?.trim()) {
    post.translations ??= { language: state.language, texts: {} }
    post.translations.texts[language] = text.trim()
  }
  if (state.language === defaultLanguage && post.translations?.texts[language])
    post.translations.language = language
}
export function translationBytes(posts: Post[]) {
  const encoder = new TextEncoder()
  let bytes = 0
  for (const post of posts)
    if (post.translations) bytes += encoder.encode(JSON.stringify(post.translations)).length
  return bytes
}
export function clearTranslations(posts: Post[]) {
  for (const post of posts) delete post.translations
}
// Keep saved links and subscriptions ahead of expendable cache in the SDK's 2M state row.
export function snapshot(data: FeedState) {
  const posts: Post[] = []
  let available = 1900000 - JSON.stringify({ ...data, posts: [] }).length
  for (const p of data.posts.filter((p) => p.saved).concat(data.posts.filter((p) => !p.saved))) {
    const size = JSON.stringify(p.translations ? { ...p, translations: undefined } : p).length + 1
    if (size > available && !p.saved) continue
    available -= size
    posts.push(p)
  }
  if (available < 0) throw Error('收藏和订阅已超出容量，请清理后再试')
  // Fit translations into the remaining space without displacing original posts.
  available += 100000
  for (const [index, post] of posts.entries()) {
    if (!post.translations) continue
    const cost = JSON.stringify({ translations: post.translations }).length
    if (cost > available) posts[index] = { ...post, translations: undefined }
    else available -= cost
  }
  return JSON.parse(
    JSON.stringify({ ...data, posts: posts.sort((a, b) => b.time - a.time) })
  ) as FeedState
}
export function matches(p: Post, state: FeedState) {
  return state.kinds.includes(p.kind) && (!state.mediaOnly || !!p.media?.length || !!p.quote?.media?.length)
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
