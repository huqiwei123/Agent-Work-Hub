import type { AppInfo } from './model.ts'

export const feedId = 'x-feed'
export const isFeed = (app?: AppInfo) =>
  !!(app?.enabled && app.builtin && app.id === feedId && app.permissions.includes('feed.read'))

export type FeedSource = 'official' | 'custom' | 'rss'
export const publicHosts = ['teapawt.org', 'nitter.netbub.com', 'ruf.st']
export const publicId = (handle: string) => 'public-' + username(handle).toLowerCase()
export const feedDefaults = {
  refreshOnOpen: true,
  background: true,
  interval: 60,
  autoRead: true,
  language: '简体中文',
  notify: false,
  starredOnly: true,
  showText: false,
}
export type Author = {
  id: string
  name: string
  handle: string
  avatar?: string
  bio?: string
  verified?: boolean
}
export type Media = { image: string; video?: string }
type PostContent = {
  id: string
  text: string
  links?: { label: string; href: string }[]
  media?: Media[]
}
export type PublicVideos = {
  media: Media[]
  avatar?: string
  verified: boolean
  time: number
}
export type Post = PostContent & {
  author: string
  time: number
  kind: '原创推文' | '引用推文' | '转推' | '回复'
  quote?: PostContent & { name: string; handle?: string; avatar?: string; verified?: boolean; time?: number }
  counts?: number[]
  read?: boolean
  saved?: boolean
  translations?: { language: string; texts: Record<string, string> }
}
export type FeedSection = Pick<Author, 'id' | 'name' | 'avatar'> & {
  unread: number
  posts: (Pick<Post, 'id' | 'text' | 'time' | 'read'> & { quote?: { name: string; text: string } })[]
}
export type FeedPreview = {
  preferences: typeof feedDefaults
  api?: FeedSource
  syncing: boolean
  translationBytes: number
  translating: boolean
  unread: number
  sections: FeedSection[]
  groups: string[]
  author?: Author & { group: string; star: boolean; alert: boolean }
  count: number
}
export type FeedAI = {
  task: '翻译' | '解读' | '今日摘要' | '分组摘要'
  language: string
  cached?: string[]
  posts: { id: string; text: string }[]
}
export const redirectURI = 'http://127.0.0.1:53687/callback'
export const official = 'https://api.x.com/2'
export const validId = (id: unknown): id is string =>
  typeof id === 'string' && /^\d{1,22}$/.test(id)
export function username(input: string) {
  const match = /^(?:@|(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/)?(\w{1,15})\/?(?:[?#].*)?$/i.exec(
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
export function cdn(value: unknown, video = false) {
  if (typeof value !== 'string' || value.length > 2048) return
  const domain = video ? 'video.twimg.com' : 'pbs.twimg.com'
  if (value.startsWith('https://' + domain + '/')) return value
}
export function videoPoster(image: string) {
  return /^https:\/\/pbs\.twimg\.com\/(?:amplify_video|ext_tw_video|tweet_video)_thumb\//.test(image)
}
export function webLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096 || !URL.canParse(value)) return
  const url = new URL(value)
  if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
}
function apiContent(post: any, includes: any, quoteId?: string): PostContent {
  const media: Media[] = []
  for (const key of post.attachments?.media_keys?.slice(0, 4) || []) {
    const m = includes.media?.find((v: any) => v.media_key === key)
    const image = cdn(m?.url || m?.preview_image_url)
    const video = m?.variants
      ?.filter((v: any) => v.content_type === 'video/mp4' && cdn(v.url, true))
      .sort((a: any, b: any) => b.bit_rate - a.bit_rate)[0]?.url
    if ((image || video) && !post.possibly_sensitive) media.push({ image: image || '', video })
  }
  const body = post.note_tweet?.text ? post.note_tweet : post
  const links: PostContent['links'] = []
  let text = String(body.text || '').slice(0, 25000)
  for (const entity of body.entities?.urls || []) {
    const href = webLink(entity.expanded_url || entity.url)
    if (!href || !entity.url || !text.includes(entity.url)) continue
    const id = statusLink(href)?.id
    if ((id && id === quoteId) || (id === post.id && /\/(?:photo|video)\/\d+/.test(href))) {
      text = text.replace(entity.url, '').trimEnd()
      continue
    }
    const label = String(entity.display_url || href)
    text = text.replace(entity.url, () => label)
    links.push({ label, href })
  }
  return { id: post.id, text, media, ...(links.length && { links }) }
}
export function timeline(data: any, author: string): Post[] {
  if (!Array.isArray(data?.data)) {
    if (data?.meta?.result_count === 0 && !data.errors) return []
    throw Error('无法读取推文，请检查接口权限和响应格式')
  }
  const includes = data.includes ?? {}
  return data.data
    .filter((p: any) => validId(p?.id) && (!p.author_id || p.author_id === author))
    .map((p: any) => {
      const ref = p.referenced_tweets?.find((r: any) => r.type === 'quoted') ?? p.referenced_tweets?.[0]
      const quoted = ref && includes.tweets?.find((q: any) => q.id === ref.id)
      const user = quoted && includes.users?.find((u: any) => u.id === quoted.author_id)
      const metrics = p.public_metrics
      return {
        ...apiContent(p, includes, quoted?.id),
        author,
        time: Date.parse(p.created_at) || 0,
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
            ? {
                ...apiContent(quoted, includes),
                name: String(user?.name || '原文').slice(0, 80),
                handle: user?.username,
                avatar: profileImage(user?.profile_image_url),
                verified: user?.verified === true,
                time: Date.parse(quoted.created_at) || 0,
              }
            : undefined,
        counts:
          metrics &&
          ['reply_count', 'retweet_count', 'like_count', 'impression_count'].map(
            (k) => Number(metrics[k]) || 0
          ),
      }
    })
}

function statusLink(address: string, mirror?: string) {
  const match = /^https?:\/\/([^/]+)\/(\w{1,15}|i\/web)\/status\/(\d{1,22})(?:[/?#]|$)/i.exec(address.trim())
  if (!match) return
  const host = match[1].toLowerCase()
  if (!/^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(host) &&
      !(host === mirror && publicHosts.includes(host))) return
  return { handle: match[2], id: match[3] }
}

// Read the quote separately before removing the mirror's generated link preview.
function rssContent(node: DocumentFragment | Element, id: string, mirror?: string): PostContent {
  if (mirror) {
    for (const rule of node.querySelectorAll('hr')) {
      const label = rule.nextElementSibling
      if (label?.tagName !== 'B' || label.textContent?.trim() !== 'Link') continue
      while (rule.nextSibling && rule.nextSibling.nodeName !== 'HR') rule.nextSibling.remove()
    }
    for (const a of node.querySelectorAll('a')) {
      const image = a.querySelector('img')
      if (image && a.textContent?.trim() === 'Video') a.replaceWith(image)
    }
  }
  const media: Media[] = []
  for (const el of node.querySelectorAll('img, video')) {
    const movie = el.tagName === 'VIDEO'
    const image = cdn(el.getAttribute(movie ? 'poster' : 'src'))
    const video = movie
      ? cdn(el.getAttribute('src') ||
          el.querySelector('source[type="video/mp4"],source:not([type])')?.getAttribute('src'), true)
      : undefined
    if (image || video) media.push({ image: image || '', video })
    if (media.length === 4) break
  }
  const links: PostContent['links'] = []
  for (const anchor of node.querySelectorAll('a[href]')) {
    let href = webLink(anchor.getAttribute('href'))
    if (mirror && href?.startsWith('https://' + mirror + '/'))
      href = href.replace('https://' + mirror + '/', 'https://x.com/').replace('https://x.com/t.co/', 'https://t.co/')
    const label = anchor.textContent?.trim()
    if (href && label) links.push({ label, href })
  }
  let text = (node.textContent || '').trim().slice(0, 25000)
  if (mirror) text = text.replaceAll('https://' + mirror + '/t.co/', 'https://t.co/')
    .replace(/^Article\s*\n/, '').replace(/\n{3,}/g, '\n\n')
  return { id, text, media, ...(links.length && { links }) }
}

// The HTML stays in an inert template. Only text, validated links and X media leave it.
export function parseFeed(xml: string, id: string, mirror?: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持带有文档类型声明的订阅源')
  // ruf.st still publishes item and quote links under its former hostname.
  if (mirror === 'ruf.st') xml = xml.replace(/https?:\/\/nitter\.mizuki\.st\//gi, 'https://ruf.st/')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const channel = root.localName === 'feed' ? root : root.querySelector('channel')
  if (!channel || doc.querySelector('parsererror')) throw Error('无法识别 RSS 或 Atom 订阅源')
  const get = (node: Element, name: string) =>
    Array.from(node.children)
      .find((v) => v.localName === name)
      ?.textContent?.trim() ?? ''
  const posts: Post[] = []
  const title = get(channel, 'title')
  const profile = mirror && /^(.*) \/ @(\w{1,15})$/.exec(title)
  if (mirror && (!profile || publicId(profile[2]) !== id)) throw Error('订阅源与博主不匹配')
  let handle = profile ? profile[2] : ''
  for (const el of Array.from(root.querySelectorAll('item, entry')).slice(0, 200)) {
    const link = el.querySelector('link[rel="alternate"],link:not([rel])')
    const address =
      link?.getAttribute('href') || link?.textContent || get(el, 'guid') || get(el, 'id')
    const status = statusLink(address, mirror)
    if (!status) continue
    const headline = get(el, 'title')
    const repost = /^RT by @(\w{1,15}):/i.exec(headline)
    if (mirror && (repost?.[1] ?? status.handle).toLowerCase() !== handle.toLowerCase()) continue
    if (!handle && !status.handle.includes('/')) handle = status.handle
    const html =
      get(el, 'encoded') ||
      get(el, 'content') ||
      get(el, 'description') ||
      get(el, 'summary') ||
      headline
    const template = document.createElement('template')
    template.innerHTML = html.replace(/<br\s*\/?>\r?\n?/gi, '\n').replace(/<\/p>\s*/gi, '</p>\n')
    const content = template.content
    content.querySelectorAll('script, style').forEach(el => el.remove())
    let quote: Post['quote']
    const block = content.querySelector('blockquote')
    const cited = statusLink(block?.querySelector('cite a')?.getAttribute('href') || '', mirror)
    if (block && cited) {
      const by = block.querySelector('b')
      const name = by?.textContent?.trim().replace(/\s*\(@\w+\)$/, '').slice(0, 80) || cited.handle
      by?.remove()
      block.querySelector('footer')?.remove()
      block.remove()
      quote = { ...rssContent(block, cited.id, mirror), name, handle: cited.handle }
    }
    const body = rssContent(content, status.id, mirror)
    const { text } = body
    if (mirror && !text && !quote && !body.media?.length) continue
    const time = Date.parse(get(el, 'pubDate') || get(el, 'published') || get(el, 'updated')) || 0
    if (mirror && (!time || time > Date.now() + 300000)) continue
    posts.push({
      ...body,
      author: id,
      quote,
      time,
      kind: repost || /^RT @/i.test(text) ? '转推'
        : /^R to @/i.test(headline) || /^R to @/i.test(text) ? '回复' : quote ? '引用推文' : '原创推文',
    })
    if (mirror && posts.length === 30) break
  }
  if (!posts.length) throw Error('订阅源中没有包含 X 原文链接的推文')
  const image = Array.from(channel.children).find((node) => node.localName === 'image')
  const author: Author = {
    id,
    avatar:
      profileImage(image && get(image, 'url')) ||
      profileImage(get(channel, 'logo')) ||
      profileImage(get(channel, 'icon')),
    name: (profile ? profile[1] : title).slice(0, 80) || handle || 'RSS',
    handle,
    bio: get(channel, 'description').replace(/(?:\s*\|\s*)?Twitter feed for: @\w+\. Generated by .*/s, '').slice(0, 500),
  }
  return { author, posts }
}
