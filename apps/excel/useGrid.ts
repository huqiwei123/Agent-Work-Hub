import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import type { Point, Rect, Sheet } from './grid'
import { useFilters } from './useFilters'
import {
  automaticHeights, columnOffsets, createMeasurement, gutter, header, indexAt, rowOffsets, visibleIndices,
} from './dimensions'

export function useGrid(tab:Ref<Sheet>, display:(key:string)=>string, zoom:Ref<number>) {
  const grid = ref<HTMLElement>()
  const view = ref({ x:0,y:0,w:900,h:650 })
  const filters = useFilters(tab,display)
  const {allRows,allCols} = filters
  const measure = createMeasurement()
  const widths = computed(() => columnOffsets(tab.value))
  const auto = computed(() => automaticHeights(tab.value,widths.value,display,measure))
  const heights = computed(() => rowOffsets(tab.value,allRows.value,auto.value))
  const frozenRows = computed(() => Math.max(0,Math.min(tab.value.freezeRows ?? (tab.value.freeze ? 1 : 0),
    indexAt(heights.value,view.value.h-48) - 1)))
  const frozenCols = computed(() => Math.max(0, Math.min(tab.value.freezeCols ?? 0,indexAt(widths.value,view.value.w-64) - 1)))
  const fixedHeight = computed(() => heights.value[frozenRows.value+1])
  const fixedWidth = computed(() => widths.value[frozenCols.value+1])
  const columns = computed(() => visibleIndices(widths.value,view.value.x,view.value.w,frozenCols.value,tab.value.merges,'col'))
  const visibleRows = computed(() => visibleIndices(heights.value,view.value.y,view.value.h,frozenRows.value,tab.value.merges,'row'))
  const rowHeight = (row:number,last = row) => heights.value[last+1] - heights.value[row]
  const colWidth = (col:number,last = col) => widths.value[last+1] - widths.value[col]
  const rowStyle = (row:number) => ({
    top:heights.value[row] + (row <= frozenRows.value ? view.value.y : 0) + 'px',
    height:rowHeight(row) + 'px',
  })
  const geometry = (col:number,last = col) => ({
    left:widths.value[col] + (col <= frozenCols.value ? view.value.x : 0) + 'px',
    width:colWidth(col,last) + 'px',
  })
  function scroll() {
    const el = grid.value
    if (el) view.value = { x:el.scrollLeft, y:el.scrollTop, w:el.clientWidth,h:el.clientHeight }
  }
  function ensure(p:Point, m?:Rect) {
    const el = grid.value
    if (!el || !rowHeight(p.row,m?.bottom) || !colWidth(p.col,m?.right)) return
    const x = widths.value[p.col], right = widths.value[(m?.right ?? p.col)+1]
    const y = heights.value[p.row], bottom = heights.value[(m?.bottom ?? p.row)+1]
    if (p.col > frozenCols.value) {
      if (x < el.scrollLeft + fixedWidth.value || right-x > el.clientWidth-fixedWidth.value) el.scrollLeft = x-fixedWidth.value
      else if (right > el.scrollLeft+el.clientWidth) el.scrollLeft = right-el.clientWidth
    }
    if (p.row > frozenRows.value) {
      if (y < el.scrollTop+fixedHeight.value || bottom-y > el.clientHeight-fixedHeight.value) el.scrollTop = y-fixedHeight.value
      else if (bottom > el.scrollTop+el.clientHeight) el.scrollTop = bottom-el.clientHeight
    }
    scroll()
  }
  function pointAt(x:number,y:number) {
    const el = grid.value!
    const box = el.getBoundingClientRect()
    const px = Math.max(gutter,Math.min(el.clientWidth-1,(x-box.left)*100/zoom.value))
    const py = Math.max(header,Math.min(el.clientHeight-1,(y-box.top)*100/zoom.value))
    const col = indexAt(widths.value, px + (px < fixedWidth.value ? 0 : el.scrollLeft))
    const row = indexAt(heights.value,py + (py < fixedHeight.value ? 0 : el.scrollTop))
    return { col:colWidth(col) ? col : allCols.value.at(-1)!, row:rowHeight(row) ? row : allRows.value.at(-1)! }
  }
  function autoScroll(x:number,y:number,axis?:'col'|'row') {
    const el = grid.value!
    const box = el.getBoundingClientRect()
    const scale = zoom.value / 100
    const delta = (v:number, min:number, max:number) => v < min ? -Math.min(38,Math.ceil((min-v)/3)) :
      v > max ? Math.min(38,Math.ceil((v-max)/3)) : 0
    const dx = axis === 'row' ? 0 : delta(x,box.left+gutter*scale,box.left+el.clientWidth*scale-6)
    const dy = axis === 'col' ? 0 : delta(y,box.top+header*scale,box.top+el.clientHeight*scale-6)
    if (dx || dy) {
      el.scrollBy(dx,dy)
      scroll()
    }
    return !!(dx || dy)
  }
  const resize = new ResizeObserver(scroll)
  watch(zoom,() => nextTick(scroll))
  onMounted(() => { resize.observe(grid.value!); scroll() })
  onUnmounted(() => resize.disconnect())
  return { grid,view,scroll,ensure,pointAt,autoScroll,...filters,measure,fixedWidth,fixedHeight,
    widths, heights, frozenCols, frozenRows, columns, visibleRows, rowHeight, colWidth, rowStyle, geometry }
}
