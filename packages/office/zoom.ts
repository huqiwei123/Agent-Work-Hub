import { nextTick, watch, type Ref } from 'vue'

type Options = {
  viewport:Ref<HTMLElement|undefined>
  content:()=>HTMLElement|null|undefined
  min:number
  scaledViewport?:boolean
  fixed?:()=>{width:number;height:number}
  reveal?:()=>void
}

// A worksheet scales its scroll surface. Word scales the sheets inside a
// normal scrolling pane. Keep the document point under the pointer stationary.
export function useZoom(zoom:Ref<number>,options:Options) {
  let pointer:{x:number;y:number}|undefined
  let delta = 0, last = 0
  function wheel(event:WheelEvent) {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return
    event.preventDefault()
    if (event.timeStamp-last>150 || Math.sign(event.deltaY)!==Math.sign(delta)) delta=0
    last=event.timeStamp
    delta+=event.deltaY*(event.deltaMode ? 40 : 1)
    if (Math.abs(delta)<8) return
    const next = Math.max(options.min,Math.min(200,zoom.value-Math.sign(delta)*(Math.abs(delta)>=40 ? 10 : 5)))
    delta=0
    if (zoom.value===next) return
    pointer={x:event.clientX,y:event.clientY}
    zoom.value=next
  }
  watch(zoom,(next,before)=>{
    const pane = options.viewport.value, surface = options.content()
    const focus = pointer
    pointer=undefined
    if (!pane || !surface) return
    if (!focus && options.reveal) { nextTick(options.reveal); return }
    const box=pane.getBoundingClientRect(), rect=surface.getBoundingClientRect()
    const x = focus?.x ?? box.left+box.width/2
    const y = focus?.y ?? box.top+box.height/2
    const fixed=options.fixed?.()
    const horizontal = !fixed || x-box.left>=fixed.width*before/100
    const vertical = (!fixed || y-box.top>=fixed.height*before/100) && (focus || pane.scrollTop>0)
    nextTick(()=>{
      if (!surface.isConnected) return
      const changed=surface.getBoundingClientRect()
      const factor=options.scaledViewport ? 100/next : 1
      if (horizontal) pane.scrollLeft+=((x-rect.left)*next/before+changed.left-x)*factor
      if (vertical) pane.scrollTop+=((y-rect.top)*next/before+changed.top-y)*factor
    })
  })
  return wheel
}
