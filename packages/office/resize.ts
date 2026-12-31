import { onUnmounted, shallowRef } from 'vue'

type Drag = {
  axis: 'x' | 'y'
  size: number
  zoom: number
  anchor?: number
  limit: (size:number) => number
  label: (size:number) => string
  commit: (size:number) => void
}

// Keep the pointer on the divider until release, even when leaving the view.
// Only the guide moves during a drag. Committing once gives a single undo step.
export function useResizeGuide() {
  const guide = shallowRef<{ axis:'x'|'y'; line:number; left:number; top:number; text:string }>()
  let stop: (() => void) | undefined

  function start(event:PointerEvent, drag:Drag) {
    if (event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    event.stopPropagation()
    stop?.()
    const { pointerId } = event
    const target = event.currentTarget as HTMLElement
    const rect = target.getBoundingClientRect()
    const vertical = drag.axis === 'y'
    const at = (e:PointerEvent) => vertical ? e.clientY : e.clientX
    const initial = at(event)
    const anchor = drag.anchor ?? (vertical ? rect.top + rect.height/2 : rect.left + rect.width/2)
    const oldCursor = document.documentElement.style.cursor
    const cursor = vertical ? 'row-resize' : 'col-resize'
    document.documentElement.style.cursor = cursor
    target.setPointerCapture(pointerId)
    let size = drag.size
    const move = (e:PointerEvent) => {
      if (e.pointerId !== pointerId) return
      const delta = at(e) - initial
      size = Math.abs(delta) < 2 ? drag.size : drag.limit(drag.size + delta / drag.zoom)
      const line = anchor + (size - drag.size)*drag.zoom
      guide.value = {
        axis:drag.axis, line,
        top:Math.max(4, Math.min(innerHeight-38, (vertical ? line : e.clientY) + 12)),
        left:Math.max(4, Math.min(innerWidth-208, (vertical ? e.clientX : line) + 14)),
        text:drag.label(size),
      }
    }
    const cancel = () => {
      stop = undefined
      guide.value = undefined
      document.documentElement.style.cursor = oldCursor
      target.removeEventListener('pointermove',move)
      target.removeEventListener('pointerup',finish)
      target.removeEventListener('lostpointercapture',cancel)
      target.removeEventListener('pointercancel',cancel)
      window.removeEventListener('keydown',escape,true)
      window.removeEventListener('blur',cancel)
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
    }
    const finish = (e:PointerEvent) => {
      if (e.pointerId !== pointerId) return
      move(e)
      cancel()
      if (size !== drag.size) drag.commit(size)
    }
    const escape = (e:KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      cancel()
    }
    stop = cancel
    target.addEventListener('pointermove',move)
    target.addEventListener('pointerup',finish)
    target.addEventListener('lostpointercapture',cancel)
    target.addEventListener('pointercancel',cancel)
    window.addEventListener('keydown',escape,true)
    window.addEventListener('blur',cancel)
    move(event)
  }
  onUnmounted(() => stop?.())
  return { guide, start, cancel:() => stop?.() }
}
