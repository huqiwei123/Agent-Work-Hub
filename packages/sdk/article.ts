import { Readability } from '@mozilla/readability'

export type Link = { start: number; end: number; href: string }
export type Block = {
  kind: 'h' | 'p' | 'li' | 'quote' | 'code' | 'image' | 'video'
  text: string
  links?: Link[]
  src?: string
  video?: string
  poster?: string
}
export type Highlight = { index: number; start: number; text: string }

export function urlFor(value: string, base: string, https = false) {
  if (!value || !URL.canParse(value, base || undefined)) return ''
  const u = new URL(value, base || undefined)
  if (u.username || u.password || u.href.length > 4096 ||
      !(u.protocol === 'https:' || (!https && u.protocol === 'http:'))) return ''
  return u.href
}

function imageUrl(node: Element, base: string) {
  for (const key of ['data-src', 'data-original', 'data-lazy-src', 'data-actualsrc', 'src']) {
    const url = urlFor(node.getAttribute(key)?.trim() || '', base, true)
    if (url) return url
  }
  const set = node.getAttribute('data-srcset') || node.getAttribute('srcset') ||
    node.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset') || ''
  for (const candidate of set.split(/,\s+/).reverse()) {
    const url = urlFor(candidate.trim().split(/\s+/)[0], base, true)
    if (url) return url
  }
  return ''
}

function videoUrl(node: Element, base: string) {
  const sources = [node, ...node.querySelectorAll('source')]
  for (const el of sources) {
    const url = urlFor(el.getAttribute('data-src') || el.getAttribute('src') || '', base, true)
    if (url && !/\.(m3u8|mpd)$/i.test(new URL(url).pathname) && !/mpegurl|dash\+xml/i.test(el.getAttribute('type') || ''))
      return url
  }
  return ''
}

// Convert in a detached document. Only text and validated link targets reach the UI.
export function articleBlocks(html: string, plain = false, base = '', videos = false) {
  const blocks: Block[] = []
  let left = 75000
  let pending = ''
  let links: Link[] = []
  function flush(kind: Block['kind'] = 'p') {
    const text = pending.trimEnd().slice(0, left)
    if (text && blocks.length < 900) {
      const block: Block = { kind, text }
      if (links.length) block.links = links.filter(l => l.end <= text.length)
      blocks.push(block)
      left -= text.length
    }
    pending = ''
    links = []
  }
  if (plain || !/<[a-z][^>]*>|&\w+;|&#/i.test(html)) {
    for (const line of html.split(/\n+/)) {
      pending = line.trim()
      flush()
      if (!left || blocks.length >= 900) break
    }
    return blocks
  }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.querySelectorAll('style,script,template,svg,iframe,noscript,form,button,nav,audio,aside,object,embed,[hidden]'))
    el.remove()
  function append(raw: string) {
    const text = raw.replace(/\s+/g, ' ')
    pending += !pending || pending.endsWith(' ') ? text.trimStart() : text
  }
  function walk(node: Node) {
    if (left <= 0 || blocks.length >= 900) return
    if (node.nodeType === Node.TEXT_NODE) { append(node.textContent || ''); return }
    if (!(node instanceof Element)) return
    const name = node.localName
    if (name === 'br') return flush()
    if (name === 'video' || (videos && name === 'img' && node.hasAttribute('data-awh-clip'))) {
      if (!videos) return
      const video = videoUrl(node, base)
      if (!video) return
      const poster = urlFor(node.getAttribute('poster') || node.getAttribute('data-awh-clip') || '', base, true) || undefined
      flush()
      blocks.push({ kind: 'video', video, poster, text: '视频' })
      left -= video.length + (poster?.length || 0)
      return
    }
    if (name === 'img') {
      if (node.getAttribute('width') === '1' || node.getAttribute('height') === '1') return
      const alt = node.getAttribute('alt')?.trim() || ''
      const src = imageUrl(node, base)
      if (!src) { if (alt) append('〔' + alt + '〕'); return }
      flush()
      blocks.push({ kind: 'image', src, text: alt.slice(0, 200) })
      left -= Math.min(left, src.length + alt.length)
      return
    }
    if (name === 'a' && !node.querySelector('img,video')) {
      const start = pending.length
      append(node.textContent || '')
      const href = urlFor(node.getAttribute('href') || '', base)
      if (href && pending.length > start) links.push({ start, end: pending.length, href })
      return
    }
    if (/^(h[1-6]|pre|li|blockquote)$/.test(name)) {
      flush()
      if (name === 'pre') pending = node.textContent || ''
      else for (const child of node.childNodes) walk(child)
      flush(name === 'pre' ? 'code' : name === 'li' ? 'li' : name === 'blockquote' ? 'quote' : 'h')
      return
    }
    const block = /^(p|div|tr|figure|section|article|hr|figcaption|ul|ol)$/.test(name)
    if (block) flush()
    for (const child of node.childNodes) walk(child)
    if (block) flush()
  }
  walk(doc.body)
  flush()
  return blocks
}

export function extractArticle(doc: Document, base: string, videos = false) {
  for (const a of doc.querySelectorAll('a[href]')) a.setAttribute('href', urlFor(a.getAttribute('href')!, base))
  for (const img of doc.querySelectorAll('img[src]')) img.setAttribute('src', urlFor(img.getAttribute('src')!, base, true))
  // Readability may drop video-only paragraphs. Keep an inert marker at the
  // original position and restore only the validated media attributes.
  const clips: Block[] = []
  if (videos) for (const node of doc.querySelectorAll('video')) {
    const src = videoUrl(node, base)
    if (!src) continue
    const poster = urlFor(node.getAttribute('poster') || '', base, true) || undefined
    const marker = doc.createElement('img')
    marker.setAttribute('data-awh-clip', poster || '')
    marker.setAttribute('src', src)
    if (clips.length < 32 && node.closest('article,main') && !node.closest('aside,nav,[hidden]'))
      clips.push({ kind: 'video', video: src, poster, text: '视频' })
    node.replaceWith(marker)
  }
  const result = new Readability(doc, { maxElemsToParse: 35000, charThreshold: 90 }).parse()
  const blocks = result?.content ? articleBlocks(result.content, false, base, videos) : []
  // A short page with just a player may have no readable text at all.
  if (!blocks.some(b => b.video)) blocks.push(...clips.slice(0, 900 - blocks.length))
  return blocks
}

export function locateHighlights(blocks: Block[], marks: Highlight[]) {
  return marks.map(h => {
    if (blocks[h.index]?.text.startsWith(h.text, h.start)) return h
    const index = blocks.findIndex(b => !b.src && b.text.includes(h.text))
    return { ...h, index, start: index < 0 ? 0 : blocks[index].text.indexOf(h.text) }
  })
}

export function runs(block: Block, highlights: Highlight[]) {
  const boundaries = new Set([0, block.text.length])
  for (const link of block.links || []) {
    boundaries.add(link.start)
    boundaries.add(link.end)
  }
  const marks = highlights.filter(h => block.text.startsWith(h.text, h.start))
  for (const h of marks) {
    boundaries.add(h.start)
    boundaries.add(h.start + h.text.length)
  }
  const offsets = [...boundaries].sort((a,b) => a - b)
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i]
    return {
      start,
      text: block.text.slice(start, end),
      href: block.links?.find(l => start >= l.start && end <= l.end)?.href,
      marked: marks.some(h => start >= h.start && end <= h.start + h.text.length),
    }
  })
}
