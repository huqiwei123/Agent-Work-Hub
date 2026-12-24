import { computed, watch } from 'vue'

export type Link = { url: string; title: string }
export type Bookmarks = { items: Link[]; gallery?: boolean; icons?: Record<string, string> }

function canvas() {
  const el = document.createElement('canvas')
  el.width = el.height = 96
  return el.getContext('2d')!
}

async function rasterize(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const w = image.naturalWidth, h = image.naturalHeight
  if (Math.min(w, h) < 8 || Math.max(w, h) > 4096) return
  const ctx = canvas()
  const scale = 80 / Math.max(w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.beginPath()
  ctx.roundRect(8, 8, 80, 80, 12)
  ctx.clip()
  ctx.drawImage(image, (96 - w * scale) / 2, (96 - h * scale) / 2, w * scale, h * scale)
  if (!ctx.getImageData(0, 0, 96, 96).data.some(byte => byte)) return
  return ctx.canvas.toDataURL('image/webp', .92)
}

function drawIcon(raw: string) {
  const { color, path } = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  if (!/^#[\da-f]{6}$/i.test(color) || typeof path !== 'string' || path.length > 1400 ||
      !/^M[MLHVCSQTAZ\d.,\s-]+$/i.test(path)) return
  const ctx = canvas()
  ctx.scale(4, 4)
  ctx.lineWidth = 2
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.strokeStyle = 'white'
  ctx.stroke(new Path2D(path))
  if (!ctx.getImageData(0, 0, 96, 96).data.some(byte => byte)) return
  ctx.globalCompositeOperation = 'destination-over'
  const bg = ctx.createLinearGradient(0, 0, 12, 24)
  bg.addColorStop(0, color + 'ca')
  bg.addColorStop(1, color)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 24, 24)
  return ctx.canvas.toDataURL('image/webp', .92)
}

function resolution(link: HTMLLinkElement) {
  if (link.type === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(link.href)) return 256
  return Math.min(192, parseInt(link.sizes.value) || (link.rel.includes('apple-touch-icon') ? 180 : 32))
}

async function fetchIcon(host: string, needed: () => boolean) {
  const site = 'https://' + host + '/'
  const page = await window.awh.builtin('bookmarkSite', site)
  const candidates = new Set<string>()
  let theme = ''
  if (page) {
    const doc = new DOMParser().parseFromString(page.text, 'text/html')
    theme = [doc.title, doc.querySelector<HTMLMetaElement>('meta[name="description" i]')?.content].join(' ').trim()
    const links = doc.querySelectorAll<HTMLLinkElement>('link[rel~="icon" i], link[rel~="apple-touch-icon" i]')
    for (const link of [...links].sort((a, b) => resolution(b) - resolution(a))) {
      const href = link.getAttribute('href')
      if (href && URL.canParse(href, page.url)) candidates.add(new URL(href, page.url).href)
      if (candidates.size === 3) break
    }
  }
  candidates.add(new URL('/favicon.ico', page?.url || site).href)
  for (const url of candidates) {
    if (!needed()) return
    const src = url.startsWith('data:image/') && url.length < 128000 ? url : await window.awh.builtin('bookmarkIcon', url)
    const icon = src && await rasterize(src).catch(() => undefined)
    if (icon) return icon
  }
  if (!needed()) return
  const art = await window.awh.builtin('bookmarkArt', { site, theme: theme.slice(0, 240) })
  if (art) return drawIcon(art)
}

export function useSiteIcons(data: Bookmarks) {
  const links = computed(() => data.items.map(item => ({ item, host: new URL(item.url).hostname })))
  const sites = computed(() => new Set(links.value.map(link => link.host)))
  const attempted = new Set<string>()
  data.icons ??= {}
  const icons = data.icons
  watch(sites, async current => {
    for (const host of Object.keys(icons)) if (!current.has(host)) delete icons[host]
    for (const host of attempted) if (!current.has(host)) attempted.delete(host)
    for (const host of current) {
      const needed = () => sites.value.has(host)
      if (!needed() || icons[host] || attempted.has(host)) continue
      attempted.add(host)
      const icon = await fetchIcon(host, needed).catch(() => undefined)
      if (icon && needed()) icons[host] = icon
    }
  }, { immediate: true })
  return links
}
