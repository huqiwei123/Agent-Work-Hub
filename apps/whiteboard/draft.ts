import { Graph, layout } from '@dagrejs/dagre'
import type { AppCall } from '../../packages/shared/model.ts'
import { bounds, center, fills, newBoard, resolved, shape, type Element, type Point } from './scene.ts'

export const createBoardTool = 'whiteboard_create'
const kinds = ['白板', '流程图', '思维导图', '组织架构图', '架构图', '时序图', '时间线']
const palette = ['#6741d9', '#1971c2', '#087f5b', '#d9480f', '#c2255c', '#5c940d']
const paper = ['#e5dbff', '#d0ebff', '#c3fae8', '#ffe8cc', '#ffdeeb', '#e9fac8']
type Edge = { from: number; to: number; text: string }
const lines = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean)

export function boardFromArgs({ title, kind, nodes, links = '', direction = '', style = '手绘' }: AppCall['args']) {
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 80 || /[\r\n]/.test(title))
    throw Error('请提供 80 字以内的白板名称。')
  if (typeof kind !== 'string' || !kinds.includes(kind) || typeof nodes !== 'string' || typeof links !== 'string' ||
      typeof direction !== 'string' || !['', 'TB', 'LR', 'RL', 'BT'].includes(direction) || !['手绘', '简洁'].includes(String(style)))
    throw Error('无法识别白板草稿的类型、方向或样式，请重新生成。')
  const labels = lines(nodes)
  const limit = kind === '白板' ? 64 : 36
  if (labels.length > 80 || labels.some(text => [...text].length > limit))
    throw Error(`请将草稿精简到 80 项以内，每项不超过 ${limit} 字。`)
  const board = newBoard(title.trim())
  if (kind === '白板') {
    if (links.trim()) throw Error('带连线的草稿请按流程图生成。')
    const columns = Math.ceil(Math.sqrt(labels.length))
    board.elements = labels.map((text, i) => ({
      ...shape('sticky', { x: i % columns * 272, y: Math.floor(i / columns) * 214 }, text, fills[i % 6]),
      w: 244, h: 186,
    }))
  } else {
    if (labels.length < 2) throw Error('请至少提供两个节点。')
    const tree = kind === '思维导图' || kind === '组织架构图'
    const connections = links.trim() ? lines(links) : labels.slice(1).map((_, i) => (tree ? 1 : i + 1) + '>' + (i + 2))
    if (connections.length > 140) throw Error('请将连线精简到 140 条以内。')
    const children = labels.map(() => [] as number[])
    const edges = connections.map(line => {
      const match = line.match(/^(\d+)\s*(?:-?>|→)\s*(\d+)(?:\s+(.+))?$/)
      const from = Number(match?.[1]) - 1, to = Number(match?.[2]) - 1
      const text = match?.[3] ?? ''
      if (!children[from] || !children[to] || from === to || text.length > (kind === '时序图' ? 24 : 16) ||
          (kind === '时序图' ? !text : children[from].includes(to)))
        throw Error('连线无效，请检查节点编号、重复连线和文字。')
      children[from].push(to)
      return { from, to, text }
    })
    if (kind === '时序图') board.elements = sequence(labels, edges)
    else {
      const reached = new Set([0])
      for (const i of reached) children[i].forEach(n => reached.add(n))
      if (kind !== '架构图' && reached.size !== labels.length) throw Error('部分节点无法从第一项到达，请补全连线。')
      if (tree && edges.length !== labels.length - 1) throw Error('每个分支只能有一个上级，不能形成循环。')
      board.elements = kind === '思维导图'
        ? mindmap(labels, children, edges, direction)
        : graph(kind, labels, children, edges, direction)
    }
  }
  if (style === '手绘') for (const e of board.elements) e.sketch = true
  board.center = center(bounds(board.elements))
  return board
}

function connect(nodes: Element[], edge: Edge, arrow = true) {
  const a = nodes[edge.from], b = nodes[edge.to]
  return { ...shape(arrow ? 'arrow' : 'line', center(a), edge.text), from: a.id, to: b.id, size: 16 }
}

function graph(kind: string, labels: string[], children: number[][], edges: Edge[], direction: string) {
  const rankdir = direction || (kind === '时间线' || kind === '架构图' ? 'LR' : 'TB')
  const g = new Graph().setGraph({ rankdir, ranksep: 102, nodesep: 64, edgesep: 36 })
  const nodes = labels.map((label, i) => {
    const prefix = label.match(/^(判断|矩形|椭圆|便签)[：:]\s*(?=\S)/)
    const text = label.slice(prefix?.[0].length ?? 0)
    const flow = kind === '流程图'
    const choice = prefix ? prefix[1] === '判断' : flow && (children[i].length > 1 || /[?？]$/.test(text))
    const terminal = prefix ? prefix[1] === '椭圆' : flow && (!i || !children[i].length)
    const type = choice ? 'diamond' : terminal ? 'ellipse' : prefix?.[1] === '便签' ? 'sticky' : 'rect'
    const w = choice ? 286 : 222, h = (choice ? 158 : 94) + (text.length > 21 ? 50 : 0)
    const color = choice ? 3 : !i ? 0 : terminal ? 2 : flow ? 1 : i % paper.length
    const node = shape(type, { x: 0, y: 0 }, text, paper[color])
    g.setNode(String(i), { width: w, height: h })
    return { ...node, w, h, size: text.length <= 14 ? 20 : 17, stroke: palette[color] }
  })
  // Long chains exceed the editor's minimum zoom. Fold only if no direction was requested.
  if (!direction && nodes.length > 10 && (kind === '流程图' || kind === '时间线') &&
      edges.length === nodes.length - 1 && edges.every(({ from, to }) => to === from + 1)) {
    const count = Math.ceil(Math.sqrt(nodes.length))
    const dx = Math.max(...nodes.map(n => n.w)) + 116
    const dy = Math.max(...nodes.map(n => n.h)) + 98
    nodes.forEach((node, i) => {
      const band = Math.floor(i / count)
      const step = band % 2 ? count - 1 - i % count : i % count
      node.x = (rankdir === 'LR' ? step : band) * dx - node.w / 2
      node.y = (rankdir === 'LR' ? band : step) * dy - node.h / 2
    })
    return resolved([...edges.map(edge => connect(nodes, edge)), ...nodes])
  }
  // Route feedback outside the graph so it doesn't change the forward ranks.
  const visited = new Set<number>(), active = new Set<number>()
  function visit(i: number) {
    if (visited.has(i)) return
    visited.add(i)
    active.add(i)
    for (const j of [...children[i]].reverse()) {
      if (active.has(j)) continue
      g.setEdge(String(i), String(j), {})
      visit(j)
    }
    active.delete(i)
  }
  nodes.forEach((_, i) => visit(i))
  layout(g)
  nodes.forEach((e, i) => {
    const { x, y } = g.node(String(i))
    e.x = x - e.w / 2
    e.y = y - e.h / 2
  })
  const frame = bounds(nodes)
  let returns = 0
  const arrows = edges.map(edge => {
    const { from, to } = edge
    const line = connect(nodes, edge, kind !== '组织架构图')
    const path: Point[] | undefined = g.edge(String(from), String(to))?.points
    if (!path) {
      const a = nodes[from], b = nodes[to]
      const gap = 82 + 42 * returns++
      if (rankdir === 'TB' || rankdir === 'BT') {
        line.bend = center(a).x < center(frame).x ? frame.x - gap - Math.min(a.x, b.x)
          : frame.x + frame.w + gap - Math.max(a.x + a.w, b.x + b.w)
      } else {
        const y = frame.y + frame.h + gap
        line.via = [{ x: center(a).x, y }, { x: center(b).x, y }]
      }
    } else if (path.length > 3) line.via = path.slice(1, -1)
    return line
  })
  return resolved([...arrows, ...nodes])
}

function mindmap(labels: string[], children: number[][], edges: Edge[], direction: string) {
  const nodes = labels.map((text, i) => ({
    ...shape('rect', { x: -112, y: -42 }, text, '#e5dbff'), w: 224, h: text.length > 20 ? 110 : 84,
    size: i && text.length > 10 ? 17 : 20, stroke: '#5f3dc4',
  }))
  // Reserve each subtree's leaf span and balance complete branches across both sides.
  const spans: number[] = []
  function measure(i: number): number {
    return spans[i] = Math.max(1, children[i].reduce((n, j) => n + measure(j), 0))
  }
  measure(0)
  const sides = [0, 0]
  const branches = children[0].map((i, k) => {
    const side = direction === 'RL' || (!direction && sides[1] < sides[0]) ? 1 : 0
    const top = sides[side]
    sides[side] += spans[i]
    return { i, side, top, color: k % palette.length }
  })
  function place(i: number, x: number, top: number, color: number) {
    const e = nodes[i]
    e.x += x
    e.y = (top + spans[i] / 2) * 138 - e.h / 2
    e.stroke = palette[color]
    e.fill = paper[color]
    for (const j of children[i]) {
      place(j, x + Math.sign(x) * 332, top, color)
      top += spans[j]
    }
  }
  for (const b of branches) place(b.i, b.side ? -332 : 332, b.top - sides[b.side] / 2, b.color)
  const lines = edges.map(edge => {
    const a = center(nodes[edge.from]), b = center(nodes[edge.to])
    const line = connect(nodes, edge, false)
    if (a.y !== b.y) {
      const dx = b.x - a.x, dy = b.y - a.y
      line.via = [{ x: a.x + dx * .45, y: a.y + dy * .16 }, { x: a.x + dx * .55, y: a.y + dy * .84 }]
    }
    line.stroke = nodes[edge.to].stroke
    return line
  })
  return resolved([...lines, ...nodes])
}

function sequence(labels: string[], messages: Edge[]) {
  const items: Element[] = []
  const spacing = Math.max(258, ...messages.map(e => e.text.length * 17 + 54))
  labels.forEach((text, i) => {
    const x = i * spacing
    const actor = shape('rect', { x: x - 110, y: 0 }, text, paper[i % paper.length])
    const lane = shape('line', { x, y: 94 })
    actor.group = lane.group = crypto.randomUUID()
    items.push({ ...actor, w: 220, h: 94 }, { ...lane, w: 0, h: messages.length * 90 + 56,
      stroke: '#868e96', dashed: true })
  })
  messages.forEach(({ from, to, text }, i) => {
    const line = shape('arrow', { x: from * spacing, y: 161 + i * 90 }, text)
    items.push({ ...line, w: (to - from) * spacing, h: 0, size: 16, stroke: palette[from % palette.length] })
  })
  return items
}
