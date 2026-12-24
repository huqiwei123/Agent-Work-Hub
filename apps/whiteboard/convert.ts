import { convertToExcalidrawElements, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform'
import type { ExcalidrawFreeDrawElement, FileId } from '@excalidraw/excalidraw/element/types'
import { bendX, end, resolved, type Board, type Element, type Scene } from './scene'

function skeleton(e: Element): ExcalidrawElementSkeleton {
  const props = {
    id: e.id, x: e.x, y: e.y, width: e.w, height: e.h,
    strokeColor: e.kind === 'sticky' ? 'transparent' : e.stroke,
    backgroundColor: e.fill === 'none' ? 'transparent' : e.fill,
    fillStyle: 'solid', strokeStyle: e.dashed ? 'dashed' : 'solid', strokeWidth: e.width,
    locked: !!e.locked, roughness: e.sketch ? 1 : 0, groupIds: e.group ? [e.group] : [],
  } as const
  const label = e.text ? { text: e.text, fontSize: e.size, textAlign: e.align, strokeColor: e.stroke } : undefined
  if (e.kind === 'image') return { ...props, type: 'image', fileId: e.id as FileId, status: 'saved' }
  if (e.kind === 'text') return { ...props, type: 'text', text: e.text, fontSize: e.size, textAlign: e.align }
  if (e.kind === 'pen') {
    return restoreElements([{ ...props, type: 'freedraw', simulatePressure: true, pressures: [],
      points: e.points!.map(p => [p.x * e.w, p.y * e.h]) } as unknown as ExcalidrawFreeDrawElement], null)[0] as ExcalidrawElementSkeleton
  }
  if (e.kind === 'arrow' || e.kind === 'line') {
    const via = e.bend ? [{ x: bendX(e), y: e.y }, { x: bendX(e), y: end(e).y }] : e.via ?? []
    const points = [e, ...via, end(e)].map(p => [p.x - e.x, p.y - e.y])
    return { ...props, type: e.kind === 'line' && !e.from && !e.to ? 'line' : 'arrow',
      points, endArrowhead: e.kind === 'arrow' ? 'arrow' : null, label,
      start: e.from ? { id: e.from } : undefined, end: e.to ? { id: e.to } : undefined,
      roundness: via.length ? { type: 2 } : null } as ExcalidrawElementSkeleton
  }
  const type = e.kind === 'sticky' || e.kind === 'rect' ? 'rectangle' : e.kind
  return { ...props, type, label, roundness: type === 'rectangle' ? { type: 3 } : null }
}

export function toScene(board: Board): Scene {
  const images: Record<string, string> = {}
  for (const e of board.elements) if (e.kind === 'image' && e.src) images[e.id] = e.src
  const elements = convertToExcalidrawElements(resolved(board.elements).map(skeleton), { regenerateIds: false })
  return { elements, images, background: '#ffffff' }
}
