import { box, type Box } from './document'

export type Excerpt = { page: number; text: string; boxes: Box[]; image?: string }

export function localBox(rect: DOMRect, bounds: DOMRect) {
  return box(Math.max(0, rect.left - bounds.left), Math.max(0, rect.top - bounds.top),
    Math.min(bounds.width, rect.right - bounds.left), Math.min(bounds.height, rect.bottom - bounds.top))
}

export function crop(canvas: HTMLCanvasElement, r: Box) {
  const scale = canvas.width / canvas.getBoundingClientRect().width
  const target = document.createElement('canvas')
  const density = Math.min(scale, 2000 / Math.max(r.width, r.height))
  target.width = Math.max(1, Math.round(r.width * density))
  target.height = Math.max(1, Math.round(r.height * density))
  target.getContext('2d')!.drawImage(canvas, r.x * scale, r.y * scale, r.width * scale, r.height * scale,
    0, 0, target.width, target.height)
  return target.toDataURL('image/jpeg', .92)
}

// Inspect glyph positions only for intersecting runs. Do not include the rest of a line.
export function regionText(layer: HTMLElement, bounds: DOMRect, r: Box) {
  const range = document.createRange()
  const parts: string[] = []
  for (const span of layer.querySelectorAll('span')) {
    const rect = span.getBoundingClientRect()
    if (rect.right < bounds.x + r.x || rect.bottom < bounds.y + r.y ||
        rect.left > bounds.x + r.x + r.width || rect.top > bounds.y + r.y + r.height) continue
    const node = span.firstChild
    if (!(node instanceof Text)) continue
    let selected = ''
    let i = 0
    for (const char of node.data) {
      range.setStart(node, i)
      i += char.length
      range.setEnd(node, i)
      const g = range.getBoundingClientRect()
      const x = g.x + g.width / 2 - bounds.x
      const y = g.y + g.height / 2 - bounds.y
      if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) selected += char
    }
    if (selected) parts.push(selected)
  }
  return parts.join('\n')
}

export function matches(layer: HTMLElement, term: string) {
  const ranges: Range[] = []
  if (term) {
    for (const span of layer.querySelectorAll('span')) {
      const node = span.firstChild
      if (!(node instanceof Text)) continue
      const text = node.data.toLowerCase()
      for (let start = text.indexOf(term); start >= 0; start = text.indexOf(term, start + term.length)) {
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, Math.min(start + term.length, node.length))
        ranges.push(range)
      }
    }
  }
  const found = CSS.highlights.get('found') ?? new Highlight()
  CSS.highlights.set('found', found)
  ranges.forEach(r => found.add(r))
  return () => ranges.forEach(r => found.delete(r))
}
