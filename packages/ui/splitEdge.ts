export type SplitEdge = 'left' | 'right' | 'top' | 'bottom'

// Normalize both axes so corners divide diagonally even in a narrow pane.
export function splitEdge(point: Pick<MouseEvent, 'clientX' | 'clientY'>, box: DOMRect): SplitEdge | undefined {
  if (!box.width || !box.height) return
  const u = (point.clientX - box.x) / box.width
  const v = (point.clientY - box.y) / box.height
  const distance = Math.min(u, 1 - u, v, 1 - v)
  if (distance < 0 || distance > 0.25) return
  return distance === u ? 'left' : distance === 1 - u ? 'right' : distance === v ? 'top' : 'bottom'
}
