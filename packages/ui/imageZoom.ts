// Shared by the Vue toolbar and standalone apps using a native media dialog.
export function imageZoom(photo: HTMLImageElement, changed?: (zoom: number) => void) {
  const events = new AbortController()
  const { signal } = events
  let zoom = 1, x = 0, y = 0
  let drag: { id: number; x: number; y: number } | undefined
  const frame = photo.parentElement!
  const { overflow } = frame.style
  const { cursor, transform, touchAction } = photo.style
  function updateCursor() {
    photo.style.cursor = drag ? 'grabbing' : zoom > 1 ? 'grab' : 'zoom-in'
  }
  function move(left: number, top: number) {
    const clamp = (n: number, size: number) => Math.sign(n) * Math.min(Math.abs(n), size * (zoom - 1) / 2)
    x = clamp(left, photo.width)
    y = clamp(top, photo.height)
    photo.style.transform = zoom === 1 ? transform : `translate(${x}px, ${y}px) scale(${zoom})`
  }
  function adjust(value: number, event?: MouseEvent) {
    const next = Math.min(8, Math.max(1, value))
    const factor = next / zoom
    const rect = photo.getBoundingClientRect()
    const dx = event ? event.clientX - rect.left - rect.width / 2 : -x
    const dy = event ? event.clientY - rect.top - rect.height / 2 : -y
    zoom = next
    move(x + dx * (1 - factor), y + dy * (1 - factor))
    updateCursor()
    changed?.(zoom)
  }
  frame.style.overflow = 'clip'
  photo.style.touchAction = 'none'
  updateCursor()
  photo.addEventListener('dragstart', e => e.preventDefault(), { signal })
  photo.addEventListener('load', () => adjust(1), { signal })
  photo.addEventListener('dblclick', e => adjust(zoom > 1 ? 1 : 2, e), { signal })
  frame.addEventListener('wheel', e => {
    e.preventDefault()
    adjust(zoom * Math.exp(-e.deltaY * .003), e)
  }, { passive: false, signal })
  photo.addEventListener('pointerdown', e => {
    if (zoom === 1 || e.button !== 0 || !e.isPrimary) return
    drag = { id: e.pointerId, x: e.clientX - x, y: e.clientY - y }
    photo.setPointerCapture(e.pointerId)
    updateCursor()
  }, { signal })
  photo.addEventListener('pointermove', e => {
    if (drag?.id === e.pointerId) move(e.clientX - drag.x, e.clientY - drag.y)
  }, { signal })
  photo.addEventListener('lostpointercapture', () => {
    drag = undefined
    updateCursor()
  }, { signal })
  function dispose() {
    events.abort()
    frame.style.overflow = overflow
    Object.assign(photo.style, { cursor, transform, touchAction })
  }
  return { adjust, dispose }
}
