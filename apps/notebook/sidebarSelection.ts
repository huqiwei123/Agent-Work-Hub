import { onUnmounted, shallowRef } from 'vue'

export function scrollAtEdge(area: HTMLElement, y: number, elapsed: number) {
  const { top, bottom, height } = area.getBoundingClientRect()
  const edge = Math.min(48, height / 4)
  const distance = Math.max(0, Math.min(y - top, bottom - y))
  if (distance >= edge) return false
  const before = area.scrollTop
  const speed = 100 + 560 * (1 - distance / edge) ** 2
  area.scrollTop += (y - top < edge ? -1 : 1) * speed * elapsed / 1000
  return before !== area.scrollTop
}

const selector = 'button[data-sidebar-note]'
const rows = (area: HTMLElement) => Array.from(area.querySelectorAll<HTMLElement>(selector))

export function useSidebarSelection() {
  const picked = shallowRef(new Set<string>())
  const marquee = shallowRef<Record<string, string>>()
  let anchor: HTMLElement | undefined
  let stop: (() => void) | undefined

  function clear() {
    stop?.()
    anchor = undefined
    if (picked.value.size) picked.value = new Set()
  }
  onUnmounted(clear)

  function click(event: MouseEvent, id: string) {
    const row = event.currentTarget as HTMLElement
    const add = event.ctrlKey || event.metaKey
    const next = add ? new Set(picked.value) : new Set<string>()
    if (event.shiftKey && anchor?.isConnected) {
      const list = rows(row.closest('.library-body')!)
      const a = list.indexOf(anchor), b = list.indexOf(row)
      for (const el of list.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(el.dataset.sidebarNote!)
    } else {
      anchor = row
      if (add || event.shiftKey) {
        if (next.has(id)) next.delete(id)
        else next.add(id)
      }
    }
    picked.value = next
    return add || event.shiftKey
  }

  function begin(event: PointerEvent) {
    if (event.button !== 0 || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return
    const area = event.target.closest<HTMLElement>('.library-body')
    const row = event.target.closest<HTMLElement>(selector)
    const add = event.ctrlKey || event.metaKey
    if (!area || (!row && event.target.closest('button, input, .folder-head'))) return clear()
    if (row) {
      if (add || event.shiftKey || picked.value.has(row.dataset.sidebarNote!)) return
      clear()
      // Keep titles, icons and the middle of a row available for single-file dragging.
      const box = row.getBoundingClientRect()
      if (event.target !== row || event.clientX < box.right - box.width * .25) return
    }
    const bounds = area.getBoundingClientRect()
    if (event.clientX >= bounds.left + area.clientWidth) return
    if (!add) clear()
    event.preventDefault()
    const { pointerId, clientX: x, clientY: y } = event
    const start = y + area.scrollTop
    const base = picked.value
    let frame = 0, last = 0, left = x, top = y
    let items: { el: HTMLElement; top: number; bottom: number }[] | undefined
    // Measure once per gesture. Row positions in scroll coordinates stay fixed while scrolling.
    const draw = (now: number) => {
      frame = 0
      const scrolling = scrollAtEdge(area, top, last ? Math.min(now - last, 32) : 16)
      last = now
      const end = top + area.scrollTop
      const low = Math.min(start, end), high = Math.max(start, end)
      const upper = Math.max(bounds.top, low - area.scrollTop)
      marquee.value = {
        left: Math.min(left, x) + 'px', width: Math.max(2, Math.abs(left - x)) + 'px',
        top: upper + 'px', height: Math.min(bounds.bottom, high - area.scrollTop) - upper + 'px',
      }
      const next = new Set(base)
      for (const item of items!) {
        if (item.bottom <= low || item.top >= high) continue
        next.add(item.el.dataset.sidebarNote!)
        anchor ??= item.el
      }
      if (next.size !== picked.value.size || [...next].some(id => !picked.value.has(id))) picked.value = next
      if (scrolling) frame = requestAnimationFrame(draw)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      if (!items) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 5) return
        area.setPointerCapture(pointerId)
        items = rows(area).map(el => {
          const rect = el.getBoundingClientRect()
          return { el, top: rect.top + area.scrollTop, bottom: rect.bottom + area.scrollTop }
        })
      }
      left = Math.max(bounds.left, Math.min(bounds.right, e.clientX))
      top = Math.max(bounds.top, Math.min(bounds.bottom, e.clientY))
      if (!frame) frame = requestAnimationFrame(draw)
    }
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      if (items && frame) {
        cancelAnimationFrame(frame)
        draw(performance.now())
      }
      stop?.()
    }
    stop = () => {
      cancelAnimationFrame(frame)
      if (area.hasPointerCapture(pointerId)) area.releasePointerCapture(pointerId)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', clear)
      window.removeEventListener('blur', clear)
      marquee.value = stop = undefined
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', clear)
    window.addEventListener('blur', clear)
  }

  return { picked, marquee, begin, click, clear }
}
