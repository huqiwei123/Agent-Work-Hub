import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { LibraryItems } from '@excalidraw/excalidraw/types'

export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Geometry = 'rect' | 'ellipse' | 'diamond'
export type Shape = Geometry | 'sticky' | 'text' | 'image' | 'pen' | 'line' | 'arrow'
export interface Element extends Box {
  id: string
  kind: Shape
  fill: string
  stroke: string
  width: number
  dashed?: boolean
  sketch?: boolean
  text: string
  size: number
  align: 'left' | 'center' | 'right'
  src?: string
  from?: string
  to?: string
  bend?: number
  via?: Point[]
  angle?: number
  nativeText?: boolean
  points?: Point[]
  group?: string
  locked?: boolean
}
export interface Scene {
  elements: readonly ExcalidrawElement[]
  images: Record<string, string>
  background: string
  scrollX?: number
  scrollY?: number
  grid?: boolean
  snap?: boolean
}
export interface Board {
  source?: string
  scene?: Scene
  id: string; name: string; elements: Element[]; center: Point; zoom: number; updated: number
}
export type Boards = { boards: Board[]; current: string; grid: boolean; snap: boolean; library?: LibraryItems }
export const fills = ['#fff09e', '#ffceab', '#ffc8d5', '#dccffa', '#bfddff', '#acf0d9', '#ffffff', 'none']
export const strokes = ['#334155', '#e05151', '#c26b16', '#067866', '#2773dc', '#7754ca', '#c74f8e', '#ffffff']
export const uuid = () => crypto.randomUUID() as string
export const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const end = (b: Box) => ({ x: b.x + b.w, y: b.y + b.h })
export const box = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
})
export function bounds(items: (Box & Partial<Element>)[]): Box {
  if (!items.length) return { x: 0, y: 0, w: 0, h: 0 }
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  for (const b of items) {
    x = Math.min(x, b.x, b.x + b.w)
    y = Math.min(y, b.y, b.y + b.h)
    right = Math.max(right, b.x, b.x + b.w)
    bottom = Math.max(bottom, b.y, b.y + b.h)
    for (const p of b.via ?? []) {
      x = Math.min(x, p.x)
      y = Math.min(y, p.y)
      right = Math.max(right, p.x)
      bottom = Math.max(bottom, p.y)
    }
    if (b.bend) {
      const turn = bendX(b), half = (b.text?.length || 0) * (b.size || 0) / 2
      x = Math.min(x, turn - half)
      right = Math.max(right, turn + half)
    }
  }
  return { x, y, w: right - x, h: bottom - y }
}
export const wire = (e: Element) => e.kind === 'line' || e.kind === 'arrow'
export const sketchable = (e: Element) => wire(e) || ['rect', 'diamond', 'ellipse'].includes(e.kind)
export const gridPoint = (n: number) => Math.round(n / 24) * 24
export function alignMove(frame: Box, delta: Point, targets: Box[], zoom: number) {
  const guides: { x1: number; y1: number; x2: number; y2: number }[] = []
  const adjusted = { ...delta }
  for (const a of ['x', 'y'] as const) {
    const length = a === 'x' ? 'w' : 'h'
    const start = frame[a] + delta[a]
    let distance = 5 / zoom, guide: number | undefined
    adjusted[a] = gridPoint(start) - frame[a]
    for (const t of targets) {
      for (const offset of [0, .5, 1]) {
        const g = t[a] + t[length] * offset
        const diff = g - (start + frame[length] * offset)
        if (Math.abs(diff) >= distance) continue
        guide = g
        distance = Math.abs(diff)
        adjusted[a] = delta[a] + diff
      }
    }
    if (guide !== undefined) {
      const all = bounds([{ ...frame, x: frame.x + delta.x, y: frame.y + delta.y },
        ...targets.filter(t => [0, .5, 1].some(n => t[a] + t[length] * n === guide))])
      guides.push(a === 'x' ? { x1: guide, y1: all.y, x2: guide, y2: end(all).y }
        : { x1: all.x, y1: guide, x2: end(all).x, y2: guide })
    }
  }
  return { delta: adjusted, guides }
}
export function defaultSize(kind: Shape) {
  if (kind === 'text') return { w: 240, h: 50 }
  if (kind === 'sticky') return { w: 204, h: 184 }
  if (kind === 'diamond') return { w: 182, h: 144 }
  return { w: 200, h: 108 }
}
export function shape(kind: Shape, p: Point, text = '', fill?: string): Element {
  return {
    id: uuid(), kind, x: p.x, y: p.y, ...defaultSize(kind),
    fill: fill || (kind === 'sticky' ? fills[0] : kind === 'text' ? 'none' : fills[6]),
    stroke: strokes[0], width: kind === 'pen' ? 3 : 2, text, size: kind === 'text' ? 24 : 18,
    align: kind === 'text' || kind === 'sticky' ? 'left' : 'center',
  }
}
export function anchor(e: Element, toward: Point) {
  const c = center(e)
  const dx = toward.x - c.x, dy = toward.y - c.y
  const a = Math.abs(dx) * 2 / Math.max(1, e.w), b = Math.abs(dy) * 2 / Math.max(1, e.h)
  const f = e.kind === 'ellipse' ? Math.hypot(a, b) : e.kind === 'diamond' ? a + b : Math.max(a, b)
  if (!f) return c
  return { x: c.x + dx / f, y: c.y + dy / f }
}
export function resolveWire(el: Element, map: Map<string, Element>) {
  if (!wire(el)) return el
  const from = el.from && map.get(el.from)
  const to = el.to && map.get(el.to)
  const bend = el.bend
  if (bend && from && to) {
    const side = (e: Element) => e.x + (bend > 0 ? e.w : 0)
    return { ...el, x: side(from), y: center(from).y, w: side(to) - side(from), h: center(to).y - center(from).y }
  }
  const a = from ? anchor(from, el.via?.[0] ?? (to ? center(to) : end(el))) : el
  const b = to ? anchor(to, el.via?.at(-1) ?? (from ? center(from) : el)) : end(el)
  return { ...el, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
}
export function resolved(elements: Element[]) {
  const map = new Map(elements.map(e => [e.id, e]))
  return elements.map(e => resolveWire(e, map))
}
// Offset from the outermost endpoint so the return path follows both nodes.
export function bendX({ x, w, bend = 0 }: Box & { bend?: number }) {
  return x + (bend > 0 ? Math.max(0, w) : Math.min(0, w)) + bend
}
export function wirePath(el: Element) {
  const turn = el.bend ? ' H' + bendX(el) + ' V' + end(el).y : (el.via || []).map(p => ' L' + p.x + ' ' + p.y).join('')
  return 'M' + el.x + ' ' + el.y + turn + ' L' + end(el).x + ' ' + end(el).y
}
export function arrowHead(el: Element) {
  const prev = el.via?.at(-1) ?? el
  const angle = el.bend ? (el.bend > 0 ? Math.PI : 0) : Math.atan2(end(el).y - prev.y, end(el).x - prev.x)
  const size = Math.min(12 + el.width, (el.bend ? Math.abs(el.bend) : Math.hypot(el.w, el.h)) * .6)
  const b = end(el)
  const pt = (r: number) => [b.x - Math.cos(angle + r) * size, b.y - Math.sin(angle + r) * size].join(',')
  return pt(-.42) + ' ' + b.x + ',' + b.y + ' ' + pt(.42)
}
export function pathFor(el: Element) {
  const points = el.points || []
  const xy = (p: Point) => [el.x + p.x * el.w, el.y + p.y * el.h].join(',')
  if (!points.length) return ''
  let path = 'M' + xy(points[0])
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1]
    path += ' Q' + xy(a) + ' ' + xy({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  }
  return path + ' L' + xy(points.at(-1)!)
}
export function normalizePath(el: Element, path: Point[]) {
  const b = bounds(path.map(p => ({ ...p, w: 0, h: 0 })))
  const w = b.w || 1, h = b.h || 1
  Object.assign(el, b, { w, h })
  el.points = path.map(p => ({ x: (p.x - b.x) / w, y: (p.y - b.y) / h }))
}
export function duplicate(items: Element[], dx: number, dy: number) {
  const ids = new Map(items.map(e => [e.id, uuid()]))
  const groups = new Map(items.filter(e => e.group).map(e => [e.group!, uuid()]))
  return items.map(e => ({
    ...e, id: ids.get(e.id)!, x: e.x + dx, y: e.y + dy, locked: false,
    group: e.group && groups.get(e.group), from: e.from && ids.get(e.from), to: e.to && ids.get(e.to),
  }))
}
export function newBoard(name: string, template = ''): Board {
  const elements: Element[] = []
  function add(kind: Shape, x: number, y: number, text: string, color: number) {
    const el = shape(kind, { x, y }, text, fills[color])
    elements.push(el)
    return el
  }
  function connect(a: Element, b: Element) {
    const edge = shape('arrow', center(a))
    edge.from = a.id
    edge.to = b.id
    elements.unshift(edge)
  }
  if (template === '思维导图') {
    const topic = add('ellipse', -112, -55, '核心想法', 3)
    for (const [i, title] of ['想解决的问题', '目标用户', '可能的方案', '下一步行动'].entries()) {
      const node = add('rect', i < 2 ? -410 : 192, i % 2 ? 65 : -179, title, [4, 5, 1, 0][i])
      connect(topic, node)
    }
  } else if (template === '项目复盘' || template === '头脑风暴') {
    const topics = template === '项目复盘' ? ['继续保持', '遇到的阻力', '下次试试'] : ['观察', '想法', '验证']
    for (const [i, title] of topics.entries()) {
      const x = -343 + i * 241
      add('text', x, -157, title, 7).size = 25
      add('sticky', x, -84, ['双击编辑便签', '', ''][i], [5, 2, 0][i])
    }
  } else if (template === '流程图') {
    const start = add('ellipse', -480, -60, '开始', 5)
    const task = add('rect', -215, -60, '执行步骤', 4)
    const branch = add('diamond', 55, -78, '符合条件？', 0)
    connect(start, task)
    connect(task, branch)
    connect(branch, add('rect', 314, -165, '完成', 3))
    connect(branch, add('rect', 314, 60, '重新调整', 2))
  }
  return { id: uuid(), name, elements, center: { x: 0, y: 0 }, zoom: 1, updated: Date.now() }
}
export function readBoard(json: string) {
  const { format, board } = JSON.parse(json)
  const kinds: Shape[] = ['rect','ellipse','diamond','sticky','text','line','arrow','pen','image']
  const paint = (s: string) => typeof s === 'string' && /^(none|#[0-9a-f]{6})$/i.test(s)
  const safeNumber = (n: number) => Number.isFinite(n) && Math.abs(n) < 1e8
  const valid = (e: Element) => e && typeof e.id === 'string' && kinds.includes(e.kind) &&
    [e.x, e.y, e.w, e.h, e.width, e.size].every(safeNumber) &&
    e.width >= 1 && e.width <= 24 && e.size >= 8 && e.size <= 200 &&
    typeof e.text === 'string' && e.text.length <= 12000 && paint(e.fill) && paint(e.stroke) &&
    ['left', 'center', 'right'].includes(e.align) && !!e.id &&
    (wire(e) || (e.w > 0 && e.h > 0 && !e.from && !e.to)) &&
    (e.via == null || (wire(e) && Array.isArray(e.via) && e.via.every(p => p && safeNumber(p.x) && safeNumber(p.y)))) &&
    (e.bend == null || (wire(e) && safeNumber(e.bend))) &&
    [e.from, e.to, e.group].every(v => v == null || typeof v === 'string') &&
    [e.sketch, e.locked, e.dashed].every(v => v == null || typeof v === 'boolean') &&
    (e.kind === 'image' ? typeof e.src === 'string' && e.src.startsWith('data:image/webp;base64,') : !e.src) &&
    (e.kind === 'pen' ? Array.isArray(e.points) && e.points.length > 0 &&
      e.points.every(p => p && [p.x, p.y].every(v => safeNumber(v) && v >= 0 && v <= 1)) : !e.points)
  if (format !== 'awh-board-1' || typeof board?.name !== 'string' ||
      !Array.isArray(board.elements) || !board.elements.every(valid) || board.elements.length > 10000 ||
      new Set(board.elements.map((e: Element) => e.id)).size !== board.elements.length)
    throw Error('请选择灵感白板导出的 JSON 文件')
  return { ...newBoard(board.name.slice(0, 80)), elements: board.elements as Element[] }
}
