import type { Reader, Story } from '../apps/reader/feeds.ts'

function unique<T>(rows: T[], key: (row: T) => string) {
  const index = new Map<string, T | undefined>()
  for (const row of rows) {
    const id = key(row)
    if (id) index.set(id, index.has(id) ? undefined : row)
  }
  return index
}

// Feed and article IDs are generated on each device. Keep existing references
// (including article conversations) intact on both sides of a normal merge.
export function readerOnDevice(source: Reader, device: Reader): Reader {
  const feeds = unique(device.feeds, f => f.url)
  const urls = unique(source.feeds, f => f.url)
  const references = new Map<string, string>()
  const article = (item: Story) => item.key && JSON.stringify([item.feed, item.key])
  const items = unique(device.items, article)
  const stories = unique(source.items, article)
  const result = { ...source }
  result.feeds = source.feeds.map(feed => {
    const match = feeds.get(feed.url)
    if (!match || !urls.get(feed.url)) return feed
    references.set(feed.id, match.id)
    return {
      ...feed, id: match.id, last: match.last, error: match.error,
      icon: match.icon, iconUrl: match.iconUrl,
    }
  })
  result.items = source.items.map(item => {
    const feed = references.get(item.feed) ?? item.feed
    const match = stories.get(article(item)) && items.get(JSON.stringify([feed, item.key]))
    return { ...item, feed, id: match ? match.id : item.id }
  })
  return result
}

type Choose = (path: string, base: unknown, left: unknown, right: unknown) => any

// A subscription refresh can change the cached body while a different device
// edits reading state. Keep annotations attached to their version of the text.
export function mergeStory(path: string, base: Story | undefined, left: Story, right: Story, choose: Choose) {
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const marked = (story: Story) => story.highlights?.length ? story.highlights : undefined
  const highlights = choose(path + '/标注', base && marked(base), marked(left), marked(right))
  const annotated = highlights && (highlights === marked(left) ? left : right)
  const body = annotated || (left.full === true && right.full !== true ? left : right)
  const merged = { ...body }
  for (const field of ['read', 'favorite', 'later'] as const)
    merged[field] = choose(path + '/' + field, base?.[field] ?? false, left[field], right[field])
  merged.note = choose(path + '/笔记', base?.note ?? '', left.note, right.note)
  merged.highlights = highlights
  if (equal(left.blocks, right.blocks) && left.title === right.title && !merged.chinese)
    merged.chinese = left.chinese ?? right.chinese
  return merged
}
