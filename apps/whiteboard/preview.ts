import { normalizePath, type Board, type Element } from './scene.ts'

// Keep React, the full scene and image bytes out of the notebook and widget.
export function previewElements(board: Board): Element[] {
  if (!board.scene) return board.elements
  const { elements, images } = board.scene
  return elements.map(e => {
    const item: Element = {
      id: e.id, kind: e.type === 'ellipse' || e.type === 'diamond' ? e.type : 'rect',
      x: e.x, y: e.y, w: e.width, h: e.height, angle: e.angle, size: 18, text: '', align: 'center',
      fill: e.backgroundColor === 'transparent' ? 'none' : e.backgroundColor,
      stroke: e.strokeColor, width: e.strokeWidth, sketch: !!e.roughness, dashed: e.strokeStyle !== 'solid',
    }
    if (e.type === 'text') {
      item.kind = 'text'
      item.text = e.text
      item.size = e.fontSize
      item.align = e.textAlign as Element['align']
      item.nativeText = true
    } else if (e.type === 'image' && e.fileId) {
      item.kind = 'image'
      item.src = images[e.fileId]
    } else if (e.type === 'line' || e.type === 'arrow' || e.type === 'freedraw') {
      const points = e.points.map(([x, y]) => ({ x: e.x + x, y: e.y + y }))
      if (e.type === 'freedraw') {
        item.kind = 'pen'
        normalizePath(item, points)
      } else if (points.length) {
        item.kind = e.endArrowhead ? 'arrow' : 'line'
        item.w = points.at(-1)!.x - e.x
        item.h = points.at(-1)!.y - e.y
        if (points.length > 2) item.via = points.slice(1, -1)
      }
    }
    return item
  })
}
