import { checkDimensions, type Mark, type Scene } from './scene'

export type Pictures = Map<string, HTMLImageElement>

export async function decode(src: string) {
  if (!/^data:image\/(png|jpeg|webp|gif|bmp|avif|svg\+xml);base64,/i.test(src)) throw Error('图片格式不受支持')
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { throw Error('图片损坏或格式不受支持') }
  checkDimensions(img.naturalWidth, img.naturalHeight)
  return img
}
export function source(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('读取图片失败'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}
export function mime(name: string) {
  const ext = name.split('.').at(-1)?.toLowerCase()
  return 'image/' + (ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext)
}
export function canvas(width: number, height: number) {
  checkDimensions(width, height)
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return el
}
function context(el: HTMLCanvasElement) {
  const ctx = el.getContext('2d')
  if (!ctx) throw Error('无法创建画布，请缩小图片后再试')
  return ctx
}
export function encode(el: HTMLCanvasElement, format = 'png', quality = 0.92) {
  return new Promise<Blob>((resolve, reject) => {
    el.toBlob(b => b ? resolve(b) : reject(Error('图片编码失败，请减小尺寸后重试')), 'image/' + format, quality)
  })
}
function draw(ctx: CanvasRenderingContext2D, m: Mark, images: Pictures) {
  const { w, h, stroke, type, points } = m
  ctx.save()
  ctx.translate(m.x, m.y)
  ctx.rotate(m.angle * Math.PI / 180)
  if (m.flip) ctx.scale(-1, 1)
  ctx.lineJoin = ctx.lineCap = 'round'
  ctx.strokeStyle = ctx.fillStyle = m.color
  ctx.lineWidth = stroke
  ctx.globalAlpha = type === 'cover' ? 1 : m.opacity
  ctx.beginPath()
  if (type === 'sticker') {
    const image = images.get(m.src!)
    if (!image) throw Error('贴图加载失败')
    ctx.drawImage(image, -w / 2, -h / 2, w, h)
  } else if (type === 'cover') ctx.fillRect(-w / 2, -h / 2, w, h)
  else if (type === 'pixel') {
    // Sample only already-composited pixels, including pasted images.
    const matrix = ctx.getTransform()
    const a = matrix.transformPoint({ x: -w / 2, y: -h / 2 }), b = matrix.transformPoint({ x: w / 2, y: h / 2 })
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
    const sw = Math.abs(a.x - b.x), sh = Math.abs(a.y - b.y)
    const thumb = canvas(Math.max(1, Math.ceil(w / 16)), Math.max(1, Math.ceil(h / 16)))
    context(thumb).drawImage(ctx.canvas, x, y, sw, sh, 0, 0, thumb.width, thumb.height)
    ctx.resetTransform()
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(thumb, x, y, sw, sh)
  } else if (type === 'text' || type === 'number') {
    const number = type === 'number'
    if (number) {
      ctx.arc(0, 0, h / 2, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'white'
      ctx.lineWidth = h * 0.055
      ctx.stroke()
      ctx.fillStyle = ['#ffffff', '#ffca28'].includes(m.color) ? '#151e30' : '#fff'
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold ' + h * (number ? 0.58 : 0.8) + 'px "Segoe UI","Microsoft YaHei",sans-serif'
    if (m.outline && !number) {
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = h * 0.1
      ctx.strokeText(m.text!, 0, 0, w)
    }
    ctx.fillText(m.text!, 0, 0, number ? w * 0.8 : w)
  } else {
    if (type === 'rect') ctx.rect(-w / 2, -h / 2, w, h)
    if (type === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
    if (points?.length) {
      const [a, b] = points
      ctx.moveTo(a.x, a.y)
      if (type === 'arrow' && b) {
        const dx = b.x - a.x, dy = b.y - a.y
        const cx = -dy * (m.curve ?? 0), cy = dx * (m.curve ?? 0)
        ctx.quadraticCurveTo(cx, cy, b.x, b.y)
        const theta = Math.atan2(b.y - cy, b.x - cx)
        const size = Math.min(Math.hypot(dx, dy) * 0.45, 5 * stroke)
        for (const t of [theta - 0.5, theta + 0.5]) {
          ctx.moveTo(b.x, b.y)
          ctx.lineTo(b.x - size * Math.cos(t), b.y - size * Math.sin(t))
        }
      } else for (const p of points) ctx.lineTo(p.x, p.y)
    }
    if (m.outline) {
      ctx.strokeStyle = 'white'
      ctx.lineWidth = stroke * 1.65
      ctx.stroke()
      ctx.strokeStyle = m.color
      ctx.lineWidth = stroke
    }
    ctx.stroke()
  }
  ctx.restore()
}
export function paint(el: HTMLCanvasElement, scene: Scene, images: Pictures, compare = false, white = false) {
  const ctx = context(el)
  ctx.reset()
  if (white) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, el.width, el.height)
  }
  ctx.scale(el.width / scene.width, el.height / scene.height)
  draw(ctx, scene.base, images)
  for (const m of scene.marks) if (m.type !== 'cover' && (!compare || m.type === 'pixel')) draw(ctx, m, images)
  for (const m of scene.marks) if (m.type === 'cover') draw(ctx, m, images)
  return el
}
