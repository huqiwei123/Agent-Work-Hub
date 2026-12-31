import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, type Ref } from 'vue'
import { address, contains, grow, maxCols, maxRows, rect, valid, type Book, type Point, type Rect, type Sheet } from './grid'
import { verifyEntries } from './validation'
import { expandedArea, extension, fillSeries } from './edit'
import type { Axis } from './dimensions'
import type { useGrid } from './useGrid'

type Grid = ReturnType<typeof useGrid>
type Mode = Axis | 'all' | 'cell'
type Drag = { mode:Mode|'fill'|'reference'; id:number; x:number; y:number; anchor:Point; moved:boolean }
type Actions = {
  apply:(fn:(s:Sheet,b:Book)=>void)=>boolean
  commit:()=>boolean
  pointFormula:(p:Point)=>boolean
  rangeFormula:(a:Point,b:Point)=>void
  selected:()=>void
}

export function useSelection(tab:Ref<Sheet>, layout:Grid, actions:Actions) {
  const origin = ref<Point>({row:layout.allRows.value[0],col:layout.allCols.value[0]})
  const tail = ref<Point>(origin.value)
  const mode = ref<Mode>('cell')
  const key = computed(() => address(origin.value))
  const held = shallowRef<Rect>()
  const area = computed(() => {
    if (held.value) return held.value
    if (mode.value==='cell') return expandedArea(tab.value,origin.value,tail.value)
    const bounds = rect(origin.value,tail.value)
    if (mode.value!=='row') { bounds.top=1; bounds.bottom=tab.value.rows }
    if (mode.value!=='col') { bounds.left=1; bounds.right=tab.value.cols }
    return bounds
  })
  const preview = shallowRef<Rect>()
  const visible = computed(() => layout.filtering.value || layout.hiddenRows.value.size ? new Set(layout.allRows.value) : undefined)
  const shown = (p:Point) => !layout.hiddenCols.value.has(p.col) && (!visible.value || visible.value.has(p.row))
  const focus = () => layout.grid.value?.focus({preventScroll:true})
  let drag:Drag | undefined
  let animation = 0

  function select(p:Point, extend=false, reveal=true) {
    if (!valid(p)) return
    if (!actions.commit()) return
    held.value = undefined
    if ((p.row > tab.value.rows || p.col > tab.value.cols) && !actions.apply(s=>grow(s,p))) return
    const m = tab.value.merges.find(r => contains(r,p))
    mode.value = 'cell'
    if (!extend) origin.value = m ? {row:m.top,col:m.left} : p
    tail.value = p
    focus()
    if (reveal) nextTick(() => layout.ensure(m ? {row:m.top,col:m.left} : p,m))
    return true
  }
  function selectHeader(axis:Axis, index:number, extend=false) {
    if (!actions.commit()) return
    held.value = undefined
    const anchor = extend ? origin.value[axis] : index
    mode.value = axis
    if (axis === 'row') {
      origin.value = {row:anchor,col:layout.allCols.value[0]}
      tail.value = {row:index,col:tab.value.cols}
    } else {
      origin.value = {row:layout.allRows.value[0],col:anchor}
      tail.value = {row:tab.value.rows,col:index}
    }
    focus()
    return true
  }
  function selectAll() {
    if (!actions.commit()) return
    held.value = undefined
    mode.value = 'all'
    origin.value = {row:layout.allRows.value[0],col:layout.allCols.value[0]}
    tail.value = {row:tab.value.rows,col:tab.value.cols}
    focus()
  }
  function bounds(axis:Axis,index?:number) {
    const {top,bottom,left,right} = area.value
    const first = mode.value==='all' ? 1 : axis === 'row' ? top : left
    const last = axis === 'row' ? bottom : right
    return index == null || ((mode.value === axis || mode.value === 'all') && first <= index && index <= last)
      ? [first,last] as const : [index,index] as const
  }
  function start(e:PointerEvent,kind:Drag['mode'],anchor:Point) {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault()
    drag = { mode:kind,id:e.pointerId,x:e.clientX,y:e.clientY,anchor,moved:false }
  }
  function down(e:PointerEvent,p:Point) {
    if (e.button !== 0 || !e.isPrimary) return
    if (actions.pointFormula(p)) {
      start(e,'reference',p)
      return
    }
    if (select(p,e.shiftKey,false)) start(e,'cell',p)
    else e.preventDefault()
  }
  function headerDown(e:PointerEvent,axis:Axis,index:number) {
    if (e.button !== 0 || !e.isPrimary) return
    if (selectHeader(axis,index,e.shiftKey)) start(e,axis,origin.value)
    else e.preventDefault()
  }
  function fillDown(e:PointerEvent) {
    if (e.button !== 0) return
    focus()
    start(e,'fill',origin.value)
  }
  function dragFrame() {
    if (!drag) return
    const axis = drag.mode === 'row' || drag.mode === 'col' ? drag.mode : undefined
    if (layout.autoScroll(drag.x,drag.y,axis)) animation = requestAnimationFrame(dragFrame)
    const p = layout.pointAt(drag.x,drag.y)
    if (drag.mode === 'fill') {
      preview.value = extension(area.value,p)
    } else if (drag.mode === 'reference') {
      actions.rangeFormula(drag.anchor,p)
    } else if (axis) {
      tail.value = axis === 'row' ? {row:p.row,col:tab.value.cols} : {row:tab.value.rows,col:p.col}
    } else if (tail.value.row !== p.row || tail.value.col !== p.col) {
      tail.value = p
    }
  }
  function movePointer(e:PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    if (!(e.buttons & 1)) return cancel()
    if (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3) return
    drag.moved = true
    drag.x = e.clientX
    drag.y = e.clientY
    cancelAnimationFrame(animation)
    dragFrame()
  }
  function cancel() {
    cancelAnimationFrame(animation)
    preview.value = drag = undefined
  }
  function finish(e:PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    const target = preview.value
    const src = area.value
    const cellSelection = drag.mode==='cell'
    cancel()
    if (cellSelection) actions.selected()
    if (!target || (target.top===src.top && target.bottom===src.bottom && target.left===src.left && target.right===src.right)) return
    if (actions.apply((s,b) => verifyEntries(b,fillSeries(s,src,target,!e.ctrlKey && !e.metaKey,visible.value)))) {
      held.value = undefined
      origin.value = {row:target.top,col:target.left}
      tail.value = {row:target.bottom,col:target.right}
    }
  }
  function stepRange(vertical:boolean,reverse:boolean) {
    const a = area.value
    if (mode.value!=='cell' || (a.left===a.right && a.top===a.bottom)) return false
    const rows = layout.allRows.value.filter(row=>row>=a.top && row<=a.bottom)
    const width = a.right-a.left+1
    const count = rows.length*width
    const row = rows.indexOf(origin.value.row),col = origin.value.col-a.left
    if (row<0 || count<2) return false
    const start = vertical ? col*rows.length+row : row*width+col
    const merges = tab.value.merges.filter(m=>m.top<=a.bottom && m.bottom>=a.top && m.left<=a.right && m.right>=a.left)
    if (merges.some(m=>m.left===a.left && m.right===a.right && m.top===a.top && m.bottom===a.bottom)) return false
    for (let i=1;i<count;i++) {
      const index = (start+(reverse ? -i : i)+count)%count
      const next = {
        row:rows[vertical ? index%rows.length : Math.floor(index/width)],
        col:a.left+(vertical ? Math.floor(index/rows.length) : index%width),
      }
      if (!shown(next) || merges.some(m=>contains(m,next) && (m.top!==next.row || m.left!==next.col))) continue
      held.value = a
      origin.value = tail.value = next
      focus()
      layout.ensure(next)
      return true
    }
    return false
  }
  function navigate(dr:number,dc:number,extend=false,jump=false) {
    const a = extend ? tail.value : origin.value
    const merge = tab.value.merges.find(m=>contains(m,a))
    const next = (p:Point) => {
      let row = p.row+dr, col = p.col+dc
      if (dr && visible.value) {
        while (row>0 && row<=tab.value.rows && !visible.value.has(row)) row+=dr
        if (row>tab.value.rows && layout.filtering.value) row=p.row
      }
      if (dc) while (layout.hiddenCols.value.has(col)) col+=dc
      return {row,col}
    }
    const start = merge ? {
      row:dr>0 ? merge.bottom : merge.top, col:dc>0 ? merge.right : merge.left,
    } : a
    let p = next(start)
    if (jump) {
      const max = dr ? tab.value.rows : tab.value.cols
      const has = (cell:Point) => !!tab.value.cells[address(cell)]?.raw
      const contiguous = has(a) && valid(p) && has(p)
      while (valid(p) && (dr ? p.row : p.col) < (dr<0 || dc<0 ? Infinity : max)) {
        if (!contiguous && has(p)) break
        const q = next(p)
        if (!valid(q) || (q.row === p.row && q.col === p.col) || (contiguous && !has(q))) break
        p = q
      }
      p = {row:Math.min(layout.allRows.value.at(-1)!,p.row),col:Math.min(layout.allCols.value.at(-1)!,p.col)}
    }
    if (p.row <= maxRows && p.col <= maxCols && valid(p)) select(p,extend)
    else focus()
  }
  function escape(e:KeyboardEvent) {
    if (e.key === 'Escape' && drag) { cancel(); e.preventDefault() }
  }
  onMounted(() => {
    window.addEventListener('pointermove',movePointer)
    window.addEventListener('pointerup',finish)
    window.addEventListener('pointercancel',cancel)
    window.addEventListener('blur',cancel)
    window.addEventListener('keydown',escape)
  })
  onUnmounted(() => {
    cancel()
    window.removeEventListener('pointermove',movePointer)
    window.removeEventListener('pointerup',finish)
    window.removeEventListener('pointercancel',cancel)
    window.removeEventListener('blur',cancel)
    window.removeEventListener('keydown',escape)
  })
  return { origin,tail,area,key,mode,preview,visible,shown,held,stepRange,focus,select,selectHeader,selectAll,bounds,down,headerDown,fillDown,navigate,cancel }
}
