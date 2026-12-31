export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Tool = 'select' | 'pen' | 'highlighter' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'number' | 'cover' | 'pixel' | 'sticker' | 'crop'
export type Mark = Box & {
  type: Tool
  angle: number
  flip: boolean
  color: string
  stroke: number
  opacity: number
  points?: Point[]
  text?: string
  src?: string
  curve?: number
  outline?: boolean
}
export type Scene = { width: number; height: number; base: Mark; marks: Mark[] }
export type Draft = { id: string; name: string; time: number; preview: string; scene: Scene }
export type Change = 'left' | 'right' | 'half' | 'horizontal' | 'vertical'
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const angle = (degrees: number) => ((degrees + 540) % 360) - 180
export function checkDimensions(w: number, h: number) {
  if (![w, h].every(n => Number.isInteger(n) && n > 0 && n <= 16384) || w * h > 40_000_000)
    throw Error('图片尺寸无效或太大，最长边为 16384 像素，最多 4000 万像素')
}
export function mark(type: Tool, p: Point, color = '#ef4139', stroke = 5): Mark {
  return { type, ...p, w: 1, h: 1, color, stroke, opacity: 1, angle: 0, flip: false }
}
export function original(src: string, width: number, height: number): Scene {
  checkDimensions(width, height)
  return { width, height, marks: [], base: {
    ...mark('sticker', { x: width / 2, y: height / 2 }), src, w: width, h: height,
  } }
}
// Mark-local coordinates keep each overlay editable through a canvas transform.
export function local(m: Mark, p: Point): Point {
  const t = m.angle * Math.PI / 180
  const x = p.x - m.x, y = p.y - m.y
  return { x: (x * Math.cos(t) + y * Math.sin(t)) * (m.flip ? -1 : 1), y: y * Math.cos(t) - x * Math.sin(t) }
}
export function transform(scene: Scene, action: Change) {
  const { width: w, height: h } = scene
  const quarter = action === 'left' || action === 'right'
  function apply(m: Mark): Mark {
    if (action === 'right') return { ...m, x: h - m.y, y: m.x, angle: angle(m.angle + 90) }
    if (action === 'left') return { ...m, x: m.y, y: w - m.x, angle: angle(m.angle - 90) }
    if (action === 'half') return { ...m, x: w - m.x, y: h - m.y, angle: angle(m.angle + 180) }
    if (action === 'horizontal') return { ...m, x: w - m.x, angle: angle(-m.angle), flip: !m.flip }
    return { ...m, y: h - m.y, angle: angle(180 - m.angle), flip: !m.flip }
  }
  return { width: quarter ? h : w, height: quarter ? w : h, base: apply(scene.base), marks: scene.marks.map(apply) }
}
export function crop(scene: Scene, box: Box) {
  const x = clamp(Math.round(box.x), 0, scene.width - 1), y = clamp(Math.round(box.y), 0, scene.height - 1)
  const move = (m: Mark) => ({ ...m, x: m.x - x, y: m.y - y })
  return { width: clamp(Math.round(box.w), 1, scene.width - x), height: clamp(Math.round(box.h), 1, scene.height - y),
    base: move(scene.base), marks: scene.marks.map(move) }
}
export function resize(scene: Scene, width: number, height: number) {
  checkDimensions(width, height)
  const ratio = width / scene.width
  const scale = (m: Mark): Mark => ({ ...m, x: m.x * ratio, y: m.y * ratio, w: m.w * ratio, h: m.h * ratio,
    stroke: m.stroke * ratio, points: m.points?.map(p => ({ x: p.x * ratio, y: p.y * ratio })) })
  return { width, height, base: scale(scene.base), marks: scene.marks.map(scale) }
}
export function fitCrop(w: number, h: number, ratio: number): Box {
  const width = ratio ? Math.min(w, h * ratio) : w
  const height = ratio ? width / ratio : h
  return { x: Math.round((w - width) / 2), y: Math.round((h - height) / 2), w: Math.round(width), h: Math.round(height) }
}
export function dragBox(start: Point, end: Point, ratio = 0): Box {
  const dx = end.x - start.x, dy = end.y - start.y
  const w = ratio ? Math.min(Math.abs(dx), Math.abs(dy) * ratio) : Math.abs(dx)
  const h = ratio ? w / ratio : Math.abs(dy)
  return { x: start.x - (dx < 0 ? w : 0), y: start.y - (dy < 0 ? h : 0), w, h }
}
export function pathMark(m: Mark, points: Point[]): Mark {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  for (const p of points) {
    x = Math.min(x, p.x)
    y = Math.min(y, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  const cx = (x + right) / 2, cy = (y + bottom) / 2
  return { ...m, x: cx, y: cy, w: Math.max(1, right - x), h: Math.max(1, bottom - y),
    points: points.map(p => ({ x: p.x - cx, y: p.y - cy })) }
}
export function hit(m: Mark, p: Point, pad: number) {
  const q = local(m, p)
  return Math.abs(q.x) <= m.w / 2 + pad && Math.abs(q.y) <= m.h / 2 + pad
}
