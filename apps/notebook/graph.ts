import type { JSONContent } from '@tiptap/core'
import { referenceId, type Note } from './book.ts'

export type Edge = { from: string; to: string; mutual: boolean }
export type Graph = {
  notes: Note[]
  edges: Edge[]
  neighbors: Map<string, Set<string>>
}

export function noteGraph(notes: Note[]): Graph {
  const live = notes.filter(n => !n.deleted)
  const neighbors = new Map(live.map(n => [n.id, new Set<string>()]))
  const edges: Edge[] = []
  const outgoing = new Map<string, Map<string, Edge>>()
  for (const source of live) {
    const links = new Map<string, Edge>()
    outgoing.set(source.id, links)
    function visit(node: JSONContent) {
      const id = referenceId(node)
      if (id && id !== source.id && neighbors.has(id) && !links.has(id)) {
        const reverse = outgoing.get(id)?.get(source.id)
        if (reverse) {
          reverse.mutual = true
          links.set(id, reverse)
        } else {
          const edge = { from: source.id, to: id, mutual: false }
          edges.push(edge)
          links.set(id, edge)
          neighbors.get(source.id)!.add(id)
          neighbors.get(id)!.add(source.id)
        }
      }
      node.content?.forEach(visit)
    }
    visit(source.body)
  }
  return { notes: live, edges, neighbors }
}

type Point = { x: number; y: number }
type Size = { width: number; height: number }

// The tooltip may cover labels. Only the stage edges can displace it.
export function placePreview({ x, y }: Point, stage: Size, card: Size) {
  const gap = 24
  const maxLeft = stage.width - card.width - 8, maxTop = stage.height - card.height - 4
  const left = Math.max(8, Math.min(maxLeft, x - card.width / 2))
  const above = y - gap - card.height
  if (above >= 4) return { left, top: above }
  if (y + gap <= maxTop) return { left, top: y + gap }

  const top = Math.max(4, Math.min(maxTop, y - card.height / 2))
  if (x + gap <= maxLeft) return { left: x + gap, top }
  if (x - gap - card.width >= 8) return { left: x - gap - card.width, top }
  return { left, top: y < stage.height / 2 ? maxTop : 4 }
}

export function arrange(graph: Graph) {
  const degree = (id: string) => graph.neighbors.get(id)!.size
  const ids = graph.notes.map(n => n.id).sort((a, b) =>
    degree(b) - degree(a) || a.localeCompare(b))
  const points = new Map<string, Point>()
  ids.forEach((id, i) => {
    const angle = i * 2.39996 + .5
    const radius = Math.sqrt(i) * 1.1
    points.set(id, i ? { x: radius * Math.cos(angle), y: radius * Math.sin(angle) } : { x: 0, y: 0 })
  })
  const nodes = [...points.values()]
  // Relax once per topology change. Only nearby pairs repel each other.
  const links = graph.edges.map(e => [points.get(e.from)!, points.get(e.to)!])
  const iterations = Math.min(65, Math.ceil(26000 / (ids.length + links.length || 1)))
  for (let step = 0; step < iterations; step++) {
    const bins = new Map<string, Point[]>()
    const cooling = 1 - step / iterations
    for (const [a, b] of links) {
      const dx = b.x - a.x, dy = b.y - a.y
      const k = Math.max(0, 1 - 1.65 / Math.hypot(dx, dy)) * .16 * cooling
      a.x += dx * k; a.y += dy * k
      b.x -= dx * k; b.y -= dy * k
    }
    for (const a of nodes) {
      a.x *= .995; a.y *= .995
      const x = Math.floor(a.x / 2), y = Math.floor(a.y / 2)
      for (let i = x - 1; i <= x + 1; i++) {
        for (let j = y - 1; j <= y + 1; j++) {
          for (const b of bins.get(i + ',' + j) ?? []) {
            const dx = b.x - a.x, dy = b.y - a.y
            const k = Math.max(0, 1.85 / (Math.hypot(dx, dy) || 1) - 1) * .32 * cooling
            a.x -= dx * k; a.y -= dy * k
            b.x += dx * k; b.y += dy * k
          }
        }
      }
      const key = x + ',' + y
      if (!bins.has(key)) bins.set(key, [])
      bins.get(key)!.push(a)
    }
  }
  const xs = nodes.map(p => p.x), ys = nodes.map(p => p.y)
  const cx = !nodes.length ? 0 : (Math.max(...xs) + Math.min(...xs)) / 2
  const cy = !nodes.length ? 0 : (Math.max(...ys) + Math.min(...ys)) / 2
  let width = 3.5, height = 3.5
  for (const p of nodes) {
    p.x -= cx; p.y -= cy
    width = Math.max(width, Math.abs(p.x) * 2)
    height = Math.max(height, Math.abs(p.y) * 2)
  }
  return { points, width, height }
}

const hues = ['#72caff', '#ffca7c', '#a699ff', '#65e6c9', '#ff90ad', '#b1de78', '#f6a0fa', '#ff9966']
export function groupColor(index: number) {
  return hues[index] ?? 'hsl(' + (index * 137.508 % 360) + ' 85% 74%)'
}
