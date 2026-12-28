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

export function localGraph(graph: Graph, center: string): Graph {
  const adjacent = graph.neighbors.get(center)
  if (!adjacent) return graph
  const included = (id: string) => id === center || adjacent.has(id)
  return {
    notes: graph.notes.filter(n => included(n.id)),
    edges: graph.edges.filter(e => included(e.from) && included(e.to)),
    neighbors: graph.neighbors,
  }
}

type Point = { x: number; y: number }
export function arrange(graph: Graph, center = '') {
  const degree = (id: string) => graph.neighbors.get(id)!.size
  const ids = graph.notes.map(n => n.id).sort((a, b) =>
    Number(b === center) - Number(a === center) || degree(b) - degree(a) || a.localeCompare(b))
  const points = new Map<string, Point>()
  const ring = !!center && ids.length <= 13
  ids.forEach((id, i) => {
    const angle = ring ? (i - 1) * Math.PI * 2 / (ids.length - 1 || 1) - .32 : i * 2.39996 + .5
    const radius = ring && i ? Math.max(1.8, ids.length / 4) : Math.sqrt(i) * 1.1
    points.set(id, i ? { x: radius * Math.cos(angle), y: radius * Math.sin(angle) } : { x: 0, y: 0 })
  })
  const nodes = [...points.values()]
  // Relax once per topology change. Only nearby pairs repel each other.
  const links = graph.edges.map(e => [points.get(e.from)!, points.get(e.to)!])
  const iterations = ring ? 0 : Math.min(65, Math.ceil(26000 / (ids.length + links.length || 1)))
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
    if (center) Object.assign(nodes[0], { x: 0, y: 0 })
  }
  const xs = nodes.map(p => p.x), ys = nodes.map(p => p.y)
  const cx = center || !nodes.length ? 0 : (Math.max(...xs) + Math.min(...xs)) / 2
  const cy = center || !nodes.length ? 0 : (Math.max(...ys) + Math.min(...ys)) / 2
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
