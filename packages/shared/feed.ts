import type { AppInfo } from './model.ts'

export const feedId = 'x-feed'
export const isFeed = (app?: AppInfo) =>
  !!(app?.bundled && !app.builtin && app.enabled && app.id === feedId && app.permissions.includes('feed.read'))

export type FeedSource = 'official' | 'custom' | 'rss'
export type Author = {
  id: string
  name: string
  handle: string
  avatar?: string
  bio?: string
  verified?: boolean
}
export type Media = { image: string; video?: string }
export type Post = {
  id: string
  author: string
  text: string
  time: number
  kind: '原创推文' | '引用推文' | '转推' | '回复'
  quote?: { name: string; text: string; id: string }
  media?: Media[]
  counts?: number[]
  read?: boolean
  saved?: boolean
}
export type FeedPreview = {
  unread: number
  latest: { id: string; name: string; avatar?: string; text: string; time: number }[]
  groups: string[]
  author?: Author & { group: string; star: boolean; alert: boolean }
  source: string
  count: number
  synced: number
}
export type FeedAI = {
  task: '翻译' | '解读' | '今日摘要' | '分组摘要'
  language: string
  posts: { id: string; text: string }[]
}
export const redirectURI = 'http://127.0.0.1:53687/callback'
export const official = 'https://api.x.com/2'
export const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^\d{1,22}$/.test(id)
export function username(input: string) {
  const match = /^(?:@|https?:\/\/(?:www\.)?(?:x|twitter)\.com\/)?(\w{1,15})\/?(?:[?#].*)?$/i.exec(
    input.trim()
  )
  if (!match) throw Error('请输入有效的 X 用户名或主页链接')
  return match[1]
}

// Only X profile images may be used as avatars, including in the host sidebar and widgets.
export function profileImage(value: unknown) {
  const url = cdn(value)
  if (!url || !URL.canParse(url)) return
  const path = new URL(url).pathname
  if (/^\/(?:profile_images|sticky\/default_profile_images)\//.test(path)) return url
}

export function xAuthor(user: any): Author {
  if (!validId(user?.id) || typeof user.username !== 'string' || !/^\w{1,15}$/.test(user.username))
    throw Error('未找到公开博主')
  return {
    id: user.id,
    name: String(user.name || user.username).slice(0, 80),
    handle: user.username,
    bio: String(user.description || '').slice(0, 500),
    avatar: profileImage(user.profile_image_url),
    verified: user.verified === true,
  }
}
function cdn(value: unknown, video = false) {
  if (typeof value !== 'string' || value.length > 2048) return
  const domain = video ? 'video.twimg.com' : 'pbs.twimg.com'
  if (value.startsWith('https://' + domain + '/')) return value
}
const body = (post: any) => String(post.note_tweet?.text || post.text || '').slice(0, 25000)
export function timeline(data: any, author: string): Post[] {
  if (!Array.isArray(data?.data)) {
    if (data?.meta?.result_count === 0 && !data.errors) return []
    throw Error('无法读取推文，请检查接口权限和响应格式')
  }
  const includes = data.includes ?? {}
  return data.data
    .filter((p: any) => validId(p?.id) && (!p.author_id || p.author_id === author))
    .map((p: any) => {
      const ref = p.referenced_tweets?.[0]
      const quoted = ref && includes.tweets?.find((q: any) => q.id === ref.id)
      const user = quoted && includes.users?.find((u: any) => u.id === quoted.author_id)
      const media: Media[] = []
      for (const key of p.attachments?.media_keys?.slice(0, 4) || []) {
        const m = includes.media?.find((v: any) => v.media_key === key)
        const image = cdn(m?.url || m?.preview_image_url)
        const video = m?.variants
          ?.filter((v: any) => v.content_type === 'video/mp4' && cdn(v.url, true))
          .sort((a: any, b: any) => b.bit_rate - a.bit_rate)[0]?.url
        if (image && !p.possibly_sensitive) media.push({ image, video })
      }
      const metrics = p.public_metrics
      return {
        id: p.id,
        author,
        text: body(p),
        time: Date.parse(p.created_at) || 0,
        media,
        kind:
          ref?.type === 'retweeted'
            ? '转推'
            : ref?.type === 'replied_to'
              ? '回复'
              : ref?.type === 'quoted'
                ? '引用推文'
                : '原创推文',
        quote:
          quoted && validId(quoted.id)
            ? { id: quoted.id, name: String(user?.name || '原文').slice(0, 80), text: body(quoted) }
            : undefined,
        counts:
          metrics &&
          ['reply_count', 'retweet_count', 'like_count', 'impression_count'].map(
            (k) => Number(metrics[k]) || 0
          ),
      }
    })
}

// XML is parsed in an inert document. Only plain text, X status IDs and approved CDN images leave it.
export function parseFeed(xml: string, id: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持带有文档类型声明的订阅源')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const channel = root.localName === 'feed' ? root : root.querySelector('channel')
  if (!channel || doc.querySelector('parsererror')) throw Error('无法识别 RSS 或 Atom 订阅源')
  const get = (node: Element, name: string) =>
    Array.from(node.children)
      .find((v) => v.localName === name)
      ?.textContent?.trim() ?? ''
  const posts: Post[] = []
  let handle = ''
  for (const el of Array.from(root.querySelectorAll('item, entry')).slice(0, 200)) {
    const link = el.querySelector('link[rel="alternate"],link:not([rel])')
    const address =
      link?.getAttribute('href') || link?.textContent || get(el, 'guid') || get(el, 'id')
    const match =
      /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(\w{1,15}|i\/web)\/status\/(\d{1,22})(?:[/?#]|$)/i.exec(
        address.trim()
      )
    if (!match) continue
    if (!handle && !match[1].includes('/')) handle = match[1]
    const html =
      get(el, 'encoded') ||
      get(el, 'content') ||
      get(el, 'description') ||
      get(el, 'summary') ||
      get(el, 'title')
    const template = document.createElement('template')
    template.innerHTML = html.replace(/<br\s*\/?>|<\/p>/gi, '\n')
    const media: Media[] = []
    for (const img of template.content.querySelectorAll('img')) {
      const image = cdn(img.getAttribute('src'))
      if (image && media.length < 4) media.push({ image })
    }
    const text = (template.content.textContent || '').trim().slice(0, 25000)
    posts.push({
      id: match[2],
      author: id,
      text,
      media,
      time: Date.parse(get(el, 'pubDate') || get(el, 'published') || get(el, 'updated')) || 0,
      kind: /^RT @/i.test(text) ? '转推' : /^R to @/i.test(text) ? '回复' : '原创推文',
    })
  }
  if (!posts.length) throw Error('订阅源中没有包含 X 原文链接的推文')
  const image = Array.from(channel.children).find((node) => node.localName === 'image')
  const author: Author = {
    id,
    avatar:
      profileImage(image && get(image, 'url')) ||
      profileImage(get(channel, 'logo')) ||
      profileImage(get(channel, 'icon')),
    name: get(channel, 'title').slice(0, 80) || handle || 'RSS',
    handle,
    bio: get(channel, 'description').slice(0, 500),
  }
  return { author, posts }
}
