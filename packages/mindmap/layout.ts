import { palettes, type Sheet, type Topic } from './map.ts'

type Rect = { x: number; y: number; w: number; h: number }
export type NodeBox = Rect & {
  item: Topic; depth: number; color: string; font: number; lines: string[]
  side: number; frame?: Rect; summary?: Rect
}
type Line = { d: string; color: string; width: number }
type Branch = Rect & { node: NodeBox; children: Branch[] }

function wrap(text: string, font: number) {
  const lines = ['']
  let width = 0, widest = 0
  for (const ch of text) {
    const size = /[\x20-\x7e]/.test(ch) ? (/[MW@#%]/.test(ch) ? 1 : .65) : 1
    if (width + size > 14) {
      lines.push('')
      width = 0
    }
    lines[lines.length - 1] += ch
    width += size
    widest = Math.max(width, widest)
  }
  return { lines, width: Math.ceil(widest * font) }
}

export function layout(sheet: Sheet) {
  const palette = palettes[sheet.theme]
  const org = sheet.structure === '组织结构图'
  const tree = sheet.structure === '树形图'
  const fish = sheet.structure === '鱼骨图'
  const axis = sheet.structure === '时间轴' || fish
  const brace = sheet.structure === '括号图'
  const boxes: NodeBox[] = [], lines: Line[] = []

  // Measure bottom up. Each subtree reserves its full area, including its frame and summary.
  function measure(item: Topic, depth: number, color: string, side: number, below = false): Branch {
    const font = depth === 0 ? 24 : depth === 1 ? 17 : 15
    const label = wrap([item.marker, item.text].filter(Boolean).join(' '), font)
    const w = label.width + (depth === 0 ? 48 : depth === 1 ? 34 : 20) + (item.note ? 18 : 0)
    const h = (font + 6) * label.lines.length + (depth === 0 ? 32 : depth === 1 ? 21 : 12)
    const node: NodeBox = { x: 0, y: 0, w, h, item, depth, side, font, lines: label.lines, color: item.color || color }
    const children = item.folded ? [] : item.children.map((child, i) => {
      const left = sheet.structure === '左向逻辑图' || (sheet.structure === '思维导图' && i >= Math.ceil(item.children.length / 2))
      return measure(child, depth + 1, depth ? node.color : palette[i % 6 + 1], depth ? side : left ? -1 : 1, i % 2 === 1)
    })
    const branch = { node, children, x: 0, y: 0, w, h }
    const gap = depth ? 11 : 36
    if (org && children.length) {
      const total = children.reduce((sum, c) => sum + c.w + 28, -28)
      branch.w = Math.max(w, total)
      node.x = (branch.w - w) / 2
      let x = (branch.w - total) / 2
      for (const c of children) {
        c.x = x
        c.y = h + 58
        x += c.w + 28
        branch.h = Math.max(branch.h, c.y + c.h)
      }
    } else if (axis && !depth && children.length) {
      const above = Math.max(...children.map((c, i) => i % 2 ? 0 : c.h))
      node.y = above + (fish ? 12 : 48)
      branch.h = node.y + h
      const ends = [w + 60, w + 60]
      let last = w
      children.forEach((c, i) => {
        const row = i % 2
        c.x = fish ? (row ? children[i-1].x : Math.max(...ends)) : Math.max(last + 100, ends[row])
        c.y = row ? node.y + h + (fish ? 12 : 48) : above - c.h
        ends[row] = c.x + c.w + 36
        last = c.x
        branch.h = Math.max(branch.h, c.y + c.h)
      })
      branch.w = Math.max(...ends)
    } else if (fish && depth === 1) {
      for (const c of children) {
        c.x = Math.max(96, w/2 + 30)
        c.y = below ? branch.h-h : branch.h + 16
        branch.w = Math.max(branch.w, c.x+c.w)
        branch.h += c.h + 16
      }
      if (below) node.y = branch.h - h
    } else if (tree) {
      for (const c of children) {
        c.x = 44
        c.y = branch.h + 18
        branch.h = c.y + c.h
        branch.w = Math.max(branch.w, c.x + c.w)
      }
    } else {
      const sides = [-1, 1].map(dir => {
        const list = children.filter(c => c.node.side === dir)
        const span = list.reduce((n, c) => n + c.h + gap, -gap)
        branch.h = Math.max(branch.h, span)
        const space = list.length ? Math.max(...list.map(c => c.w)) + (depth ? 48 : 86) : 0
        branch.w += space
        if (dir < 0) node.x = space
        return { list, span, dir }
      })
      node.y = (branch.h - h) / 2
      for (const { list, span, dir } of sides) {
        let y = (branch.h - span) / 2
        for (const c of list) {
          c.x = dir < 0 ? node.x - c.w - (depth ? 48 : 86) : node.x + w + (depth ? 48 : 86)
          c.y = y
          y += c.h + gap
        }
      }
    }
    if (item.boundary) {
      for (const part of [node, ...children]) { part.x += 12; part.y += 12 }
      branch.w += 24
      branch.h += 24
      node.frame = { x: 0, y: 0, w: branch.w, h: branch.h }
    }
    if (item.summary) {
      node.summary = { x: 0, y: branch.h + 5, w: Math.max(branch.w, item.summary.length * 14 + 16), h: 34 }
      branch.w = node.summary.w
      branch.h += 39
    }
    return branch
  }

  function place(branch: Branch, x: number, y: number, spine = 0) {
    const { node: a, children } = branch
    for (const part of [a, a.frame, a.summary]) if (part) { part.x += x; part.y += y }
    boxes.push(a)
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2
    if (axis && !a.depth && children.length)
      lines.push({ d: `M${ax} ${ay}H${x + branch.w}`, color: a.color, width: 4 })
    children.forEach((c, i) => {
      place(c, x + c.x, y + c.y, ay)
      const b = c.node
      const bx = b.x + b.w / 2, by = b.y + b.h / 2
      let d: string
      if (org) {
        const mid = (a.y + a.h + b.y) / 2
        d = `M${ax} ${a.y+a.h}V${mid}H${bx}V${b.y}`
      } else if (tree) {
        d = `M${a.x+18} ${a.y+a.h}V${by-10}q0 10 10 10H${b.x}`
      } else if (axis && !a.depth) {
        d = `M${fish ? x + c.x - 22 : bx} ${ay}L${bx} ${i % 2 ? b.y : b.y + b.h}`
      } else if (fish && a.depth === 1) {
        const tip = ay < spine ? a.y + a.h : a.y
        const joint = ax + (x - 22 - ax) * (by - tip) / (spine - tip)
        d = `M${joint} ${by}H${b.x}`
      } else {
        const start = b.side > 0 ? a.x + a.w : a.x
        const end = b.side > 0 ? b.x : b.x + b.w
        const mid = (start + end) / 2
        const r = Math.sign(by-ay) * Math.min(11, Math.abs(by-ay)/2)
        d = brace ? `M${start} ${ay}H${mid-11}q11 0 11 ${r}V${by-r}q0 ${r} 11 ${r}H${end}`
          : `M${start} ${ay}C${mid} ${ay} ${mid} ${by} ${end} ${by}`
      }
      lines.push({ d, color: b.color, width: a.depth ? 2 : 4 })
    })
  }
  const root = measure(sheet.root, 0, palette[0], 1)
  place(root, 0, 0)
  const links = sheet.relations.flatMap(link => {
    const a = boxes.find(b => b.item.id === link.from), b = boxes.find(b => b.item.id === link.to)
    if (!a || !b) return []
    const x = a.x + a.w / 2, y = a.y + a.h / 2
    const dx = b.x + b.w / 2 - x, dy = b.y + b.h / 2 - y
    const bend = Math.min(100, Math.hypot(dx, dy) * .28)
    const cx = x + dx / 2 + (Math.abs(dx) < Math.abs(dy) ? bend : 0)
    const cy = y + dy / 2 - (Math.abs(dx) >= Math.abs(dy) ? bend : 0)
    const tx = x + dx, ty = y + dy
    const scale = Math.min(b.w / 2 / Math.abs(tx - cx), b.h / 2 / Math.abs(ty - cy))
    const ex = tx + (cx - tx) * scale, ey = ty + (cy - ty) * scale
    return [{ link, d: `M${x} ${y}Q${cx} ${cy} ${ex} ${ey}`, x: (x + ex + 2*cx)/4, y: (y + ey + 2*cy)/4,
      ex, ey, angle: Math.atan2(ey - cy, ex - cx) * 180 / Math.PI }]
  })
  const pad = links.length ? 88 : 24
  const w = root.w + pad * 2, h = root.h + pad * 2
  return { boxes, lines, links, w, h, pad, viewBox: [-pad, -pad, w, h].join(' ') }
}
export type Drawing = ReturnType<typeof layout>
