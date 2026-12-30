import { articleBlocks, locateHighlights, urlFor, type Block, type Highlight } from '../../packages/sdk/article.ts'
import { aiTopics } from './aiTopics.ts'
import { readingTopics } from './readingTopics.ts'

export type Feed = { id: string; name: string; url: string; group: string; last: number; error: string; star?: boolean; iconUrl?: string; icon?: string }
// Keep the first range in the original single-paragraph format.
export type Annotation = Highlight & { id?: string; rest?: Highlight[]; note?: string; translated?: boolean }
export interface Story {
  id: string
  feed: string
  key: string
  title: string
  author: string
  url: string
  time: number
  blocks: Block[]
  read: boolean
  favorite: boolean
  later: boolean
  note: string
  full?: boolean | 'feed'
  videoChecked?: boolean
  feedBlocks?: Block[]
  chinese?: string[]
  highlights?: Annotation[]
}
export type Reader = {
  feeds: Feed[]; items: Story[]; interval: number; size: number; serif: boolean
  newest: boolean; compact: boolean; muted: string
}
export type Parsed = { name: string; items: Story[]; iconUrl?: string }
const featured = [
  { name: '少数派', hint: '效率工具与数字生活', group: '效率', url: 'https://sspai.com/feed', color: '#d74d43', tile: 0 },
  { name: 'OpenAI News', hint: 'AI 研究与产品动态', group: 'AI', url: 'https://openai.com/news/rss.xml', color: '#167b66', tile: 1 },
  { name: 'GitHub Blog', hint: '开发工具和开源社区', group: '开发', url: 'https://blog.github.com/feed/', color: '#435574', tile: 2 },
  { name: 'IT之家', hint: '科技资讯与硬件新品', group: '科技', url: 'https://www.ithome.com/rss/', color: '#be3e57', tile: 3 },
  { name: 'Simon Willison', hint: '大模型与软件实践', group: 'AI', url: 'https://simonwillison.net/atom/everything/', color: '#7162d2', tile: 4 },
  { name: 'The Verge', hint: '科技、设计与文化', group: '科技', url: 'https://www.theverge.com/rss/index.xml', color: '#3575ca', tile: 5 },
]
export const recommendationGroups = [{ title: '推荐订阅', feeds: featured }, ...readingTopics, ...aiTopics]
export const recommendations = recommendationGroups.flatMap(group => group.feeds)
export const recommendationByUrl = new Map(recommendations.map(r => [r.url, r]))

export const feedUrl = (url: string) => urlFor(url.trim(), '', true)
function xml(raw: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error('订阅文件包含不支持的文档类型或实体')
  const doc = new DOMParser().parseFromString(raw, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('XML 格式有误，请检查订阅地址')
  return doc
}
export function discover(raw: string, base: string) {
  if (!/^\s*(?:<!doctype\s+html|<html)/i.test(raw)) return ''
  const doc = new DOMParser().parseFromString(raw, 'text/html')
  const match = [...doc.querySelectorAll('link[rel~="alternate"][href]')]
    .find(a => /(?:rss\+xml|atom\+xml|feed\+json)/i.test(a.getAttribute('type') || ''))
  const href = urlFor(match?.getAttribute('href') || '', base, true)
  if (!href) throw Error('页面中找不到订阅源，请粘贴 RSS、Atom 或 JSON Feed 地址')
  return href
}

const children = (node: Element, key: string) => Array.from(node.children).filter(c => c.localName === key)
const field = (node: Element, key: string) => children(node, key)[0]?.textContent?.trim() || ''
function content(node: Element, base: string) {
  for (const key of ['encoded', 'content', 'description', 'summary']) {
    const el = children(node, key)[0]
    if (!el) continue
    const text = el.children.length ? el.innerHTML : el.textContent
    if (text?.trim()) return articleBlocks(text, el.getAttribute('type') === 'text', base, true)
  }
  return []
}
function addVideo(blocks: Block[], src: unknown, mime: unknown, base: string) {
  if (typeof src !== 'string' || blocks.length >= 900) return
  const video = urlFor(src.trim(), base, true)
  if (!video || blocks.some(b => b.video === video)) return
  const path = new URL(video).pathname
  if (/\.(m3u8|mpd)$/i.test(path)) return
  if (/^video\/(mp4|webm|ogg|x-m4v)\b/i.test(String(mime)) || /\.(mp4|m4v|webm|ogv)$/i.test(path))
    blocks.push({ kind: 'video', video, text: '视频' })
}
export function parseFeed(raw: string, base: string): Parsed {
  const text = raw.trim()
  const items: Story[] = []
  const seen = new Set<string>()
  let name = ''
  const iconUrl = (value: unknown) => base && typeof value === 'string' ? urlFor(value.trim(), base, true) || undefined : undefined
  let icon: string | undefined
  const timestamp = Date.now()
  function add(id: string, title: string, author: string, link: string, date: string, blocks: Block[]) {
    const url = urlFor(link, base)
    const key = (id.trim() || url || title + '|' + date + '|' + (blocks[0]?.text || '').slice(0, 80)).slice(0, 2048)
    if (seen.has(key) || !(title || url || blocks.length)) return
    seen.add(key)
    const parsed = Date.parse(date)
    items.push({
      id: crypto.randomUUID(), key, feed: '', title: (title || blocks[0]?.text || url).slice(0, 400),
      author: author.slice(0, 200), url, time: Number.isFinite(parsed) ? parsed : timestamp - items.length,
      read: false, favorite: false, later: false, note: '', blocks,
    })
  }
  if (text.startsWith('{')) {
    const feed = JSON.parse(text)
    if (!Array.isArray(feed?.items) || typeof feed.title !== 'string') throw Error('无法识别 JSON Feed')
    name = feed.title
    icon = iconUrl(feed.icon) || iconUrl(feed.favicon)
    for (const i of feed.items.slice(0, 180)) {
      if (!i || typeof i !== 'object') continue
      const html = typeof i.content_html === 'string' && i.content_html
      const link = String(i.url || i.external_url || '')
      const blocks = articleBlocks(html || String(i.content_text || i.summary || ''), !html, urlFor(link, base) || base, true)
      if (Array.isArray(i.attachments))
        for (const file of i.attachments.slice(0, 32)) addVideo(blocks, file?.url, file?.mime_type, base)
      add(String(i.id ?? ''), String(i.title || ''), String(i.authors?.[0]?.name || i.author?.name || ''),
        link, String(i.date_published || i.date_modified || ''), blocks)
    }
  } else {
    const root = xml(text).documentElement
    const atom = root.localName === 'feed'
    const channel = atom ? root : children(root, 'channel')[0]
    if (!channel) throw Error('无法识别订阅源，请检查 RSS 或 Atom 文件')
    name = field(channel, 'title')
    const image = children(channel, 'image')[0] || children(root, 'image')[0]
    icon = iconUrl(field(channel, 'icon')) || iconUrl(field(channel, 'logo')) ||
      (image && (iconUrl(field(image, 'url')) || iconUrl(image.getAttribute('href'))))
    const entries = children(root.localName === 'RDF' ? root : channel, atom ? 'entry' : 'item')
    for (const el of entries.slice(0, 180)) {
      const link = children(el, 'link').find(a => !a.getAttribute('rel') || a.getAttribute('rel') === 'alternate')
      const author = children(el, 'author')[0]
      const page = link?.getAttribute('href') || link?.textContent?.trim() || ''
      const blocks = content(el, urlFor(page, base) || base)
      const enclosures = [...children(el, 'enclosure'), ...children(el, 'link').filter(a => a.getAttribute('rel') === 'enclosure'),
        ...el.getElementsByTagNameNS('*', 'content')]
      for (const file of enclosures.slice(0, 32))
        addVideo(blocks, file.getAttribute('url') || file.getAttribute('href') || file.getAttribute('src'), file.getAttribute('type'), base)
      add(field(el, 'guid') || field(el, 'id'), field(el, 'title'), (author && field(author, 'name')) || field(el, 'creator') || field(el, 'author'),
        page, field(el, 'published') || field(el, 'pubDate') || field(el, 'date') || field(el, 'updated'), blocks)
    }
  }
  return { name: name.trim().slice(0, 80) || (base ? new URL(base).hostname : '本地订阅'), items, iconUrl: icon }
}
// Append without shifting existing annotation indices or replacing cached prose.
export function appendVideos(blocks: Block[], source: Block[]) {
  const known = new Set(blocks.map(b => b.video))
  for (const block of source) {
    if (blocks.length >= 900) break
    if (!block.video || known.has(block.video)) continue
    known.add(block.video)
    blocks.push(block)
  }
}
export function mergeFeed(data: Reader, feed: Feed, parsed: Parsed) {
  if (feed.iconUrl !== parsed.iconUrl) {
    feed.iconUrl = parsed.iconUrl
    feed.icon = undefined
  }
  const old = new Map(data.items.filter(i => i.feed === feed.id).map(i => [i.key, i]))
  const fresh: Story[] = []
  for (const item of parsed.items) {
    const existing = old.get(item.key)
    if (existing) {
      if (existing.title !== item.title) existing.chinese = undefined
      if (existing.full === true && item.blocks.length) existing.feedBlocks = item.blocks
      if (existing.full === true || existing.highlights?.length) appendVideos(existing.blocks, item.blocks)
      if (existing.full !== true && !existing.highlights?.length && item.blocks.length &&
          JSON.stringify(existing.blocks) !== JSON.stringify(item.blocks)) {
        existing.blocks = item.blocks
        existing.full = undefined
        existing.chinese = undefined
      }
      existing.title = item.title
      existing.author = item.author
      existing.url = item.url
    } else fresh.push({ ...item, feed: feed.id })
  }
  data.items.unshift(...fresh)
  feed.last = Date.now()
  feed.error = ''
  return fresh.length
}
export function cacheBytes(items: Story[]) {
  const encoder = new TextEncoder()
  let bytes = 0
  for (const item of items) {
    if (item.full === true) bytes += encoder.encode(JSON.stringify(item.blocks)).length
    if (item.chinese) bytes += encoder.encode(JSON.stringify(item.chinese)).length
  }
  return bytes
}
export function clearCache(items: Story[]) {
  for (const item of items) {
    delete item.chinese
    if (item.full !== true) continue
    // Older downloads replaced the feed body without keeping a copy.
    item.blocks = item.feedBlocks || []
    delete item.feedBlocks
    delete item.full
    delete item.videoChecked
    relocateAnnotations(item)
  }
}
export function trimCache(items: Story[]) {
  const totals = new Map<string, number>()
  let size = 0
  return [...items].sort((a, b) => b.time - a.time).filter(i => {
    if (i.favorite || i.later || i.note || i.highlights?.length) return true
    const n = totals.get(i.feed) || 0
    if (n >= 180 || size >= 16000000) return false
    totals.set(i.feed, n + 1)
    size += JSON.stringify(i).length
    return true
  })
}
export function ranges(mark: Annotation) {
  return [mark, ...(mark.rest || [])]
}
export function excerpt(mark: Annotation) {
  return ranges(mark).map(part => part.text).join('\n\n')
}
export function relocateAnnotations(item: Story) {
  for (const mark of item.highlights || []) {
    if (mark.translated) continue
    const [first, ...rest] = locateHighlights(item.blocks, ranges(mark))
    mark.index = first.index
    mark.start = first.start
    if (rest.length) mark.rest = rest
  }
}
export function excerptsMarkdown(item: Story) {
  return item.highlights?.map(h => ['> ' + excerpt(h).replaceAll('\n', '\n> '), h.note]
    .filter(Boolean).join('\n\n')).join('\n\n')
}
export function notesMarkdown(rows: Story[], names: Map<string, string>) {
  return rows.map(i => ['## ' + i.title, [names.get(i.feed), i.author, i.url].filter(Boolean).join(' · '),
    excerptsMarkdown(i), i.note]
    .filter(Boolean).join('\n\n')).join('\n\n---\n\n')
}
export function parseOpml(raw: string) {
  const doc = xml(raw)
  const sources: Feed[] = []
  const seen = new Set<string>()
  for (const node of doc.querySelectorAll('outline')) {
    const url = feedUrl(node.getAttribute('xmlUrl') || node.getAttribute('xmlurl') || '')
    if (!url || seen.has(url)) continue
    seen.add(url)
    const parent = node.parentElement
    const group = parent?.localName === 'outline' ? parent.getAttribute('text') || parent.getAttribute('title') : ''
    const name = node.getAttribute('title') || node.getAttribute('text') || new URL(url).hostname
    sources.push({ id: crypto.randomUUID(), name: name.slice(0, 80), url, group: (group || '').slice(0, 36), last: 0, error: '' })
  }
  if (!sources.length) throw Error('未找到 HTTPS 订阅源')
  return sources
}
export function opml(feeds: Feed[]) {
  const result = document.implementation.createDocument('', 'opml')
  result.documentElement.setAttribute('version', '2.0')
  const body = result.documentElement.appendChild(result.createElement('body'))
  const groups = new Map<string, Element>()
  for (const f of feeds.filter(f => f.url)) {
    let parent: Element = body
    if (f.group) {
      if (!groups.has(f.group)) {
        const outer = body.appendChild(result.createElement('outline'))
        outer.setAttribute('text', f.group)
        groups.set(f.group, outer)
      }
      parent = groups.get(f.group)!
    }
    const child = parent.appendChild(result.createElement('outline'))
    child.setAttribute('type', 'rss')
    child.setAttribute('xmlUrl', f.url)
    child.setAttribute('text', f.name)
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(result)
}
