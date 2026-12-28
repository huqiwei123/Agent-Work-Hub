import type { WebContents } from 'electron'

// These functions run in a separate JavaScript world. Keep them self-contained.
function documentText(selectionOnly: boolean) {
  const skip = 'script,style,noscript,template,iframe,object,embed,textarea,input,select,[contenteditable],[role=textbox],[hidden],[aria-hidden=true]'
  const body = document.body
  if (!body || body.closest(skip)) return ''
  const selection = window.getSelection()
  if (selectionOnly && (!selection?.rangeCount || selection.isCollapsed || document.activeElement?.closest(skip))) return ''
  const range = selectionOnly ? selection!.getRangeAt(0) : undefined
  const root = range?.commonAncestorContainer ?? body
  const start = root instanceof Element ? root : root.parentElement
  if (!start || start.closest(skip) || !body.contains(start)) return ''
  const limit = selectionOnly ? 24000 : 80000
  const walker = document.createTreeWalker(start, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (range && !range.intersectsNode(node)) return NodeFilter.FILTER_REJECT
      if (node instanceof Element) return node.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let result = ''
  let previous: Element | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!parent?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
    const from = node === range?.startContainer ? range.startOffset : 0
    const to = node === range?.endContainer ? range.endOffset : undefined
    const value = (node.nodeValue ?? '').slice(from, Math.min(to ?? Infinity, from + limit + 1)).replace(/\s+/g, ' ')
    if (!value.trim()) continue
    const block = parent.closest('p,div,li,pre,blockquote,h1,h2,h3,h4,h5,h6,tr,article,section,main')
    if (result) result += previous === block ? ' ' : '\n'
    previous = block
    result += value.trim()
    if (result.length > limit) return result.slice(0, limit) + '\n[内容已截断]'
  }
  return result
}

function imageAt(x: number, y: number) {
  const image = document.elementFromPoint(x, y)
  if (!(image instanceof HTMLImageElement) || !image.naturalWidth || image.closest('[contenteditable]')) return
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  try {
    return { src: image.currentSrc, data: canvas.toDataURL('image/jpeg', 0.9) }
  } catch {
    // Cross-origin pixels cannot be read by canvas. Use just the visible image region.
    const rect = image.getBoundingClientRect()
    for (const el of document.querySelectorAll('input,textarea,select,[contenteditable],[role=textbox],iframe,object,embed')) {
      const box = el.getBoundingClientRect()
      if (box.width && box.height && box.left < rect.right && box.right > rect.left &&
          box.top < rect.bottom && box.bottom > rect.top) return
    }
    return { src: image.currentSrc, left: Math.max(0, rect.left), top: Math.max(0, rect.top),
      right: Math.min(innerWidth, rect.right), bottom: Math.min(innerHeight, rect.bottom) }
  }
}

export function browserText(wc: WebContents, selectionOnly: boolean): Promise<string> {
  return wc.executeJavaScriptInIsolatedWorld(1001, [{ code: '(' + documentText.toString() + ')(' + selectionOnly + ')' }])
}

export async function browserImage(wc: WebContents, params: Electron.ContextMenuParams) {
  const zoom = wc.getZoomFactor()
  const point = [params.x / zoom, params.y / zoom]
  const image: ReturnType<typeof imageAt> = await wc.executeJavaScriptInIsolatedWorld(1001, [
    { code: '(' + imageAt.toString() + ')(...' + JSON.stringify(point) + ')' },
  ])
  if (!image || image.src !== params.srcURL) throw Error('无法单独读取这张图片，请重新选择。')
  if (image.data !== undefined) return image.data
  const x = Math.ceil(image.left * zoom), y = Math.ceil(image.top * zoom)
  const width = Math.floor(image.right * zoom) - x, height = Math.floor(image.bottom * zoom) - y
  if (width < 1 || height < 1) throw Error('请将图片滚动到可见区域。')
  const crop = await wc.capturePage({ x, y, width, height }, { stayHidden: true })
  if (crop.isEmpty()) throw Error('无法读取这张图片。')
  const scaled = Math.max(width, height) > 1600 ? crop.resize(width > height ? { width: 1600 } : { height: 1600 }) : crop
  return 'data:image/jpeg;base64,' + scaled.toJPEG(90).toString('base64')
}
