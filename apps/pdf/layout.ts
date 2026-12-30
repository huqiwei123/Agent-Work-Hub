export interface Size { width: number; height: number }
export interface Frame extends Size { page: number; top: number; inset: number; ratio: number }

// In this reader 100% means a whole page, regardless of the paper size or orientation.
export function arrange(count: number, sizes: Map<number, Size>, space: Size, rotation: number, zoom: number | 'width') {
  const fallback = sizes.get(1) ?? { width: 595, height: 842 }
  let top = 0
  let width = space.width
  const frames: Frame[] = []
  for (let page = 1; page <= count; page++) {
    const base = sizes.get(page) ?? fallback
    const w = rotation % 180 ? base.height : base.width
    const h = rotation % 180 ? base.width : base.height
    const fit = Math.min(space.width / w, space.height / h)
    const scale = zoom === 'width' ? space.width / w : fit * zoom
    const inset = zoom === 1 ? Math.max(0, (space.height - h * scale) / 2) : 0
    const frame = { page, top, inset, width: w * scale, height: h * scale, ratio: scale / fit }
    frames.push(frame)
    width = Math.max(width, frame.width)
    top += frame.height + 2 * inset + 20
  }
  return { frames, width, height: top - 20 }
}

export function at(frames: Frame[], y: number) {
  let low = 0
  let high = frames.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const f = frames[mid]
    if (y < f.top + f.height + 2 * f.inset + 10) high = mid
    else low = mid + 1
  }
  return low
}
