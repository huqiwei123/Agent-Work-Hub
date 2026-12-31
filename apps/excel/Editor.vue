<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, BetweenHorizontalStart, BetweenVerticalStart,
  Bold, Check, ChevronDown, ChevronRight, ChevronUp, Columns3, Copy, Eraser, Filter, Grid2X2, Italic, Merge,
  PaintBucket, Paintbrush, Pencil, Plus, Printer, Rows3, Search, Sigma, Strikethrough, Trash2, Type, Underline, WrapText, X,
} from 'lucide-vue-next'
import { clipboardBlock,clipType,externalRows,pasteBlock,type Clip } from './clipboard'
import { confirmAction, copyOf, fail, notify } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import SheetTabs from './SheetTabs.vue'
import { moveSheet,referenceTarget } from './sheets'
import { paintFormats,sampleFormats } from './brush'
import Ribbon from '../../packages/office/Ribbon.vue'
import Zoom from '../../packages/office/Zoom.vue'
import FontSize from '../../packages/office/FontSize.vue'
import { useZoom } from '../../packages/office/zoom'
import ContextMenu from '../../packages/office/ContextMenu.vue'
import ResizeGuide from '../../packages/office/ResizeGuide.vue'
import { useResizeGuide } from '../../packages/office/resize'
import {
  address, changeStructure, contains, grow, intersects, letters, maxCols, maxRows, parse, points, rect,
  relocate, renameReferences, sheet, used, valid, write, type Book, type Cell, type Format, type Point, type Rect, type Sheet,
} from './grid'
import { calculator } from './formulas'
import { autoSum, fillSeries, pasteRows, sortRows, toggleMerge } from './edit'
import { clampSize, fitColumns, indexAt, limits, pixelsPerUnit, setHidden, setSize, toUnits, units, type Axis } from './dimensions'
import { borderAttrs, changeDecimals, entryText, fonts, formats, formatStyle, type BorderChoice } from './format'
import CellFormat from './CellFormat.vue'
import PrintPage from './PrintPage.vue'
import PrintDialog from './PrintDialog.vue'
import { areaLabel,planPrint,printOptions,printSelection,type PrintOptions,type PrintPlan } from './print'
import FilterValues from './FilterValues.vue'
import { useGrid } from './useGrid'
import { useSelection } from './useSelection'
import { useEntry } from './useEntry'
import { useFunctions } from './useFunctions'
import FunctionPicker from './FunctionPicker.vue'
import ValidationDialog from './ValidationDialog.vue'
import Conditions from './Conditions.vue'
import { conditionalStyles,type StyleRule } from './conditional'
import { verifyEntries,type Rule } from './validation'
import SortDialog from './SortDialog.vue'
import { currentRegion,sortData,sortScope,type SortKey } from './sort'
import { csv, xlsx } from './files'

const props = defineProps<{model:Book}>()
const emit = defineEmits<{ change:[value:Book] }>()
const book = shallowRef(copyOf(props.model))
const tab = computed(() => book.value.sheets[book.value.active])
const calc = computed(() => calculator(book.value))
const ribbon = ref('开始')
const zoom = ref(100)
const layout = useGrid(tab,id=>calc.value.display(id),zoom)
const { grid,scroll,view,column,filter,allRows,visibleRows,heights,widths,columns,
  geometry,rowStyle,rowHeight,colWidth,frozenCols,frozenRows } = layout
const {hiddenRows,hiddenCols,allCols,rules,filtering,choosing,values:filterValues,active:filterColumns,toggleValues,resetFilters} = layout
const inputState = useEntry({
  active:() => entryText(cell.value),
  focus:() => focus(),
  save:(text,whole) => apply((s,b) => {
    const targets = whole ? selectedPoints() : [origin.value]
    for (const p of targets) {
      if (s.merges.some(m => contains(m,p) && (m.top!==p.row || m.left!==p.col))) continue
      const raw = whole && s.cells[address(p)]?.number !== '@'
        ? relocate(text,p.row-origin.value.row,p.col-origin.value.col) : text
      write(s,p,raw)
    }
    verifyEntries(b,targets)
  }),
  step:(key,reverse) => step(key,reverse),
})
const { entry,bar,receiver,editing,buffer,reference,receive,edit,commit,cancelEdit,resetReference } = inputState
const {picking,picker,dismiss,insert:insertFunction,keydown:editKey,current:hint,context:fnContext,index:hintIndex,position:hintPos,suggestions} = useFunctions(inputState)
const selection = useSelection(tab,layout,{apply,commit,pointFormula:inputState.pointFormula,rangeFormula:inputState.rangeFormula,selected:paintSelection})
const { origin,tail,area,key,mode,preview,visible,shown,focus,select,selectAll,selectHeader,down,headerDown,navigate } = selection
const cell = computed(() => tab.value.cells[key.value])
const rangeName = computed(() => {
  const a = area.value
  if (mode.value === 'row') return a.top+':'+a.bottom
  if (mode.value === 'col') return letters(a.left)+':'+letters(a.right)
  return a.top === a.bottom && a.left === a.right ? key.value : letters(a.left)+a.top+':'+letters(a.right)+a.bottom
})
const nameBox = ref<HTMLInputElement>()
const expandedBar = ref(false)
const gridLines = ref(true)
const showFormulas = ref(false)
const renaming = ref(false)
const newName = ref('')
const printing = shallowRef<PrintPlan>()
const printDialog = ref(false)
const printRange = computed(()=>printSelection(tab.value,area.value,mode.value))
const styles = [['bold','加粗',Bold],['italic','斜体',Italic],['underline','下划线',Underline],['strike','删除线',Strikethrough],['border','边框',Grid2X2],['wrap','自动换行',WrapText]] as const
const aligns = [['left','左对齐',AlignLeft],['center','居中',AlignCenter],['right','右对齐',AlignRight]] as const
const formatting = ref(false)
const validating = ref(false)
const conditions = ref(false)
const ruleStyle = computed(()=>conditionalStyles(tab.value,key=>calc.value.value(key)))
function saveConditions(rules:StyleRule[]) {
  if (!apply(s=>{s.conditional=copyOf(rules)})) return
  conditions.value=false
  nextTick(focus)
}
const options = computed(()=>cell.value?.validation?.type==='list' ? cell.value.validation.items : [])
function setRule(rule?:Rule) {
  if (!apply(s=>{
    for (const p of selectedPoints()) {
      const id = address(p)
      const item = s.cells[id] ??= {raw:''}
      if (rule) item.validation=rule
      else {
        delete item.validation
        if (!Object.values(item).some(Boolean)) delete s.cells[id]
      }
    }
  })) return
  validating.value=false
  nextTick(focus)
}
function chooseOption(raw:string) {
  apply((s,b)=>{ write(s,origin.value,raw); verifyEntries(b,[origin.value]) })
  focus()
}
const sorting = ref<ReturnType<typeof sortScope>>()
const note = ref<string>()
const display = (p:Point) => calc.value.display(address(p))
function input(e: Event) { return (e.target as HTMLInputElement).value }
function selectedPoints() {
  return points(area.value).filter(shown)
}

type Snapshot = { book:Book; origin:Point; tail:Point; held?:Rect; mode:typeof mode.value }
const past = shallowRef<Snapshot[]>([])
const future = shallowRef<Snapshot[]>([])
const positions = new Map<string,Omit<Snapshot,'book'> & {x:number; y:number}>()
function snapshot():Snapshot {
  return {book:book.value,origin:{...origin.value},tail:{...tail.value},held:selection.held.value,mode:mode.value}
}
function set(next:Book) {
  const changed = next.sheets.length !== book.value.sheets.length ||
    next.active !== book.value.active && next.sheets[next.active].name !== tab.value.name
  if (changed) {
    selection.cancel()
    selection.held.value=undefined
    resetFilters()
    editing.value = undefined
    mode.value = 'cell'
    const sheet = next.sheets[next.active]
    let row = 1,col = 1
    const hidden = new Set(sheet.hiddenRows)
    while (hidden.has(row)) row++
    while (sheet.hiddenCols?.includes(col)) col++
    origin.value = tail.value = {row,col}
    grid.value?.scrollTo(0,0)
  }
  book.value = next
  if (column.value && (hiddenRows.value.has(1) || column.value > tab.value.cols || hiddenCols.value.has(column.value))) resetFilters()
  emit('change',next)
}
function apply(fn:(s:Sheet,b:Book) => void):boolean {
  try {
    const next = copyOf(book.value)
    fn(next.sheets[next.active],next)
    const size = next.sheets.reduce((count,s) => count + Object.keys(s.cells).length,0)
    if (size > 100000) throw Error('工作簿最多支持 10 万个非空单元格')
    past.value = [...past.value,snapshot()].slice(-Math.min(50,Math.max(2,Math.floor(150000/(size+1)))))
    future.value = []
    if (copied.value?.cut) copied.value = undefined
    set(next)
    return true
  } catch (e) { fail(e); return false }
}
function history(redo = false) {
  const a = redo ? future : past, b = redo ? past : future
  const next = a.value.at(-1)
  if (!next) return
  a.value = a.value.slice(0,-1)
  b.value = [...b.value,snapshot()]
  copied.value = undefined
  set(next.book)
  selection.held.value=next.held
  mode.value = next.mode
  origin.value = next.origin
  tail.value = next.tail
  focus()
  nextTick(() => layout.ensure(origin.value))
}
function remember() {
  positions.set(tab.value.name,{
    origin:origin.value,tail:tail.value,mode:mode.value,held:selection.held.value,x:view.value.x,y:view.value.y,
  })
}
function changeSheet(active:number) {
  if (!commit()) return
  if (active === book.value.active) return focus()
  remember()
  set({ ...book.value, active })
  const last = positions.get(tab.value.name)
  if (last && last.tail.row<=tab.value.rows && last.tail.col<=tab.value.cols && last.origin.row<=tab.value.rows && last.origin.col<=tab.value.cols &&
      shown(last.origin) && (last.mode!=='cell' || shown(last.tail))) {
    mode.value=last.mode
    selection.held.value=last.held
    origin.value = last.origin
    tail.value = last.tail
    nextTick(() => grid.value?.scrollTo(last.x,last.y))
  }
  focus()
}
function rearrange(from:number,to:number) {
  if (from!==to && commit()) apply((_,b)=>moveSheet(b,from,to))
  focus()
}
function startRename() {
  if (!commit()) return
  newName.value=tab.value.name
  renaming.value=true
}
function addSheet(duplicate = false) {
  if (!commit()) return
  remember()
  apply((current,book) => {
    let i = 1
    const name = () => duplicate ? current.name.slice(0,26) + ' ('+(i+1)+')' : 'Sheet' + i
    while (book.sheets.some(s => s.name.toLowerCase() === name().toLowerCase())) i++
    if (duplicate) {
      const copy = copyOf(current)
      copy.name = name()
      book.sheets.splice(++book.active,0,copy)
    } else {
      book.sheets.push(sheet(name()))
      book.active = book.sheets.length - 1
    }
  })
  focus()
}
function rename() {
  const name = newName.value.trim()
  if (!name || /[\\/?*\[\]:]|^'|'$/.test(name) || book.value.sheets.some(s => s !== tab.value && s.name.toLowerCase() === name.toLowerCase()))
    return notify('工作表名称无效或重复。',true)
  const old = tab.value.name
  apply((s,b) => {
    renameReferences(b,s.name,name)
    s.name = name
  })
  positions.delete(old)
  renaming.value = false
  focus()
}
async function remove() {
  if (!commit() || book.value.sheets.length <= 1 || !await confirmAction('删除工作表','删除「' + tab.value.name + '」及其中的所有数据？')) return
  positions.delete(tab.value.name)
  apply((s,b) => {
    b.sheets.splice(b.active,1)
    b.active = Math.min(b.active,b.sheets.length-1)
    renameReferences(b,s.name)
  })
  focus()
}

const drawnRows = computed(() => editing.value === 'cell' && !visibleRows.value.includes(origin.value.row)
  ? [...visibleRows.value,origin.value.row] : visibleRows.value)
function rowCells(row:number) {
  const merges = tab.value.merges.filter(m => m.top <= row && m.bottom >= row)
  const cols = new Set(columns.value)
  if (editing.value === 'cell' && row === origin.value.row) cols.add(origin.value.col)
  const range = preview.value ?? area.value
  return [...cols].flatMap(col => {
    const p = {row,col}
    const m = merges.find(r => contains(r,p))
    if (m && (row !== m.top || col !== m.left)) return []
    const label = address(p)
    const c = tab.value.cells[label]
    const value = c && calc.value.value(label)
    const bottom = m?.bottom ?? row, right = m?.right ?? col
    const style = { ...geometry(col,right), ...formatStyle(c), ...ruleStyle.value(p,value), height:rowHeight(row,bottom)+'px' }
    const selected = contains(area.value,p)
    const source = copied.value?.sheet===tab.value.name ? copied.value.area : undefined
    const copying = source && contains(source,p)
    const inRange = contains(range,p)
    const formula = showFormulas.value && c?.raw.startsWith('=')
    const text = formula ? c.raw : c ? calc.value.display(label) : ''
    return [{ p, label, style, text, selected, note:c?.note, classes:{
      'copy-top':copying && row===source.top,'copy-bottom':copying && bottom===source.bottom,
      'copy-left':copying && col===source.left,'copy-right':copying && right===source.right,
      active:label===key.value, numeric:!formula && typeof value === 'number', merged:!!m,
      invalid:/^#(?:N\/A|REF!|DIV\/0!|NUM!|VALUE!|NAME\?|NULL!)$/.test(text),
      fixed:col<=frozenCols.value, 'fixed-end':right===frozenCols.value,
      'edge-top':inRange && row===range.top,'edge-bottom':inRange && bottom===range.bottom,
      'edge-left':inRange && col===range.left,'edge-right':inRange && right===range.right,
      'fill-target':inRange && !selected, reference:reference.value && contains(reference.value,p),
    }, handle:mode.value==='cell' && !editing.value && !m && bottom===area.value.bottom && right===area.value.right }]
  })
}
function jump(e:KeyboardEvent) {
  if (e.isComposing || !commit()) return
  try {
    const {index,first,last,axis}=referenceTarget(book.value,input(e))
    if (index!==book.value.active) changeSheet(index)
    if (filtering.value && axis!=='col' && (!shown(first) || !shown(last))) resetFilters()
    if (axis) {
      const row=Math.max(first.row,last.row),col=Math.max(first.col,last.col)
      if ((row>tab.value.rows || col>tab.value.cols) && !apply(s=>grow(s,{row,col}))) return
      selectHeader(axis,first[axis])
      selectHeader(axis,last[axis],true)
      nextTick(()=>layout.ensure(origin.value))
    } else if (select(first) && last!==first) select(last,true)
  } catch (err) { fail(err) }
  ;(e.target as HTMLInputElement).value = rangeName.value
}

const { guide,start } = useResizeGuide()
const sizeDialog = ref<{axis:Axis; value:number; first:number; last:number}>()
const sizeName = { row:'行高',col:'列宽' }
const size = (axis:Axis,index:number) => axis === 'row' ? rowHeight(index) : colWidth(index)
function previous(axis:Axis,index:number) {
  const offsets = axis === 'row' ? heights.value : widths.value
  return indexAt(offsets,offsets[index]-0.5)
}
function resize(e:PointerEvent,axis:Axis,index:number,before=false) {
  if (e.button !== 0 || !commit()) return
  const edge = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
  const anchor = axis === 'row' ? before ? edge.top : edge.bottom : before ? edge.left : edge.right
  const [first,last] = selection.bounds(axis,index)
  start(e,{
    axis:axis==='row' ? 'y' : 'x', anchor, size:size(axis,index),zoom:zoom.value/100,
    limit:v=>clampSize(axis,Math.round(v)),
    label:v=>sizeName[axis]+' '+toUnits(axis,v)+' '+units[axis]+'（'+Math.round(v)+' 像素）',
    commit:v=>{ apply(s=>setSize(s,axis,first,last,v)); focus() },
  })
}
function autoFit(axis:Axis,index?:number) {
  const [first,last] = selection.bounds(axis,index)
  apply(s => {
    if (axis === 'row') setSize(s,axis,first,last)
    else fitColumns(s,first,last,k=>calc.value.display(k),layout.measure)
  })
  focus()
}
function precise(axis:Axis) {
  const [first,last] = selection.bounds(axis)
  sizeDialog.value = {axis,first,last,value:toUnits(axis,size(axis,first))}
}
function confirmSize() {
  if (!sizeDialog.value) return
  const {axis,value,first,last} = sizeDialog.value
  if (apply(s=>setSize(s,axis,first,last,value*pixelsPerUnit[axis]))) sizeDialog.value = undefined
}
watch([sizeDialog,renaming],([size,rename])=>{ if (!size && !rename) nextTick(focus) })
const menu = ref<{ x:number;y:number;axis?:Axis }>()
function context(e:MouseEvent,p:Point,axis?:Axis) {
  if (axis) {
    if (mode.value!==axis || !contains(area.value,p)) selectHeader(axis,p[axis])
  } else if (!contains(area.value,p)) select(p,false,false)
  menu.value = { x:e.clientX,y:e.clientY,axis }
}
function closeMenu(restore:boolean) {
  menu.value = undefined
  if (restore && !sizeDialog.value && !formatting.value && !validating.value && !conditions.value && note.value===undefined) nextTick(focus)
}
function visibility(axis:Axis,hide:boolean,all=false) {
  const [first,last] = all ? [1,axis==='row' ? tab.value.rows : tab.value.cols] : selection.bounds(axis)
  if (!apply(s=>setHidden(s,axis,first,last,hide))) return
  if (column.value && (axis==='row' && first===1 || axis==='col' && hide)) resetFilters()
  const list = axis==='row' ? allRows.value : allCols.value
  const index = list.find(n=>n>=first) ?? list.at(-1)!
  selectHeader(axis,index)
  nextTick(()=>layout.ensure(origin.value))
}
function structure(axis:Axis, insert:boolean, after=false) {
  const [first,last] = selection.bounds(axis)
  const count = last-first+1
  if (filtering.value && axis === 'row' && count>1) return notify('批量增删行前请先关闭筛选。',true)
  if (!apply((_,b) => changeStructure(b,axis,after ? last+1 : first,insert ? count : -count))) return
  if (column.value && axis==='col') resetFilters()
  if (mode.value === axis) {
    const leading = after ? last+1 : first
    selectHeader(axis,leading)
    if (insert && count > 1) selectHeader(axis,leading+count-1,true)
  } else select({ row:area.value.top,col:area.value.left })
}
function freeze(rows:number,cols:number) {
  const unfreeze = rows === (tab.value.freezeRows ?? (tab.value.freeze ? 1 : 0)) && cols === (tab.value.freezeCols ?? 0)
  if (!unfreeze && (widths.value[cols+1] > view.value.w-64 || heights.value[rows+1] > view.value.h-48))
    return notify('冻结区域过大，请选择更靠近左上角的单元格。',true)
  apply(s => {
    s.freezeRows = unfreeze ? 0 : rows
    s.freezeCols = unfreeze ? 0 : cols
    s.freeze = s.freezeRows === 1
  })
  focus()
}

function step(key:string,reverse:boolean) {
  if ((key==='Enter' || key==='Tab') && selection.stepRange(key==='Enter',reverse)) return
  const d = reverse ? -1 : 1
  if (key === 'Enter') navigate(d,0)
  else if (key === 'Tab') navigate(0,d)
  else if (key === 'ArrowLeft') navigate(0,-1)
  else if (key === 'ArrowRight') navigate(0,1)
  else if (key === 'ArrowUp') navigate(-1,0)
  else if (key === 'ArrowDown') navigate(1,0)
}
const steps:Record<string,[number,number]> = { ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0] }
function selectRegion(force=false) {
  const {top,left,bottom,right} = currentRegion(tab.value,origin.value)
  const a = area.value
  if (!force && (a.top===top && a.bottom===bottom && a.left===left && a.right===right || top===bottom && left===right)) return selectAll()
  const rows=allRows.value.filter(r=>r>=top && r<=bottom)
  const cols=allCols.value.filter(c=>c>=left && c<=right)
  if (!rows.length || !cols.length) return
  if (select({row:rows[0],col:cols[0]},false,false))
    tail.value = {row:rows.at(-1)!,col:cols.at(-1)!}
}
function insertNow(time:boolean) {
  const date = new Date()
  const two = (n:number) => String(n).padStart(2,'0')
  const text = time ? two(date.getHours())+':'+two(date.getMinutes()) :
    date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())
  apply((s,b)=>{
    write(s,origin.value,text)
    verifyEntries(b,[origin.value])
  })
}
const numberShortcuts:Record<string,string> = {
  Digit1:'#,##0.00', Digit2:'hh:mm', Digit3:'yyyy-mm-dd', Digit4:'"¥"#,##0.00', Digit5:'0%', Digit6:'0.00E+00', Backquote:'',
}
function keys(e:KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || guide.value) return
  const k = e.key.toLowerCase()
  const ctrl = e.ctrlKey || e.metaKey
  if (e.altKey && k==='arrowdown' && options.value.length) {
    const select = grid.value?.querySelector<HTMLSelectElement>('.value-picker')
    select?.focus()
    select?.showPicker?.()
  } else if (e.altKey && k==='arrowdown' && column.value) chooseValues(origin.value.col)
  else if (steps[e.key]) navigate(...steps[e.key],e.shiftKey,ctrl)
  else if (k === 'home' || k === 'end') {
    const edge = k === 'home' ? {row:allRows.value[0],col:allCols.value[0]} : used(tab.value)
    if (visible.value && !visible.value.has(edge.row)) edge.row = allRows.value.findLast(n=>n<=edge.row) ?? allRows.value[0]
    if (hiddenCols.value.has(edge.col)) edge.col = allCols.value.findLast(n=>n<=edge.col) ?? allCols.value[0]
    select({row:ctrl ? edge.row : (e.shiftKey ? tail : origin).value.row,col:edge.col},e.shiftKey)
  } else if (k === 'pageup' || k === 'pagedown') {
    const d = k === 'pageup' ? -1 : 1
    if (ctrl) {
      const i = book.value.active+d
      if (book.value.sheets[i]) changeSheet(i)
    } else {
      const a = (e.shiftKey ? tail : origin).value
      const n = Math.max(1,visibleRows.value.length-4-frozenRows.value)
      const list = allRows.value
      select({row:list[Math.max(0,Math.min(list.length-1,list.indexOf(a.row)+d*n))],col:a.col},e.shiftKey)
    }
  } else if (k === ' ' && (ctrl || e.shiftKey)) {
    if (ctrl && e.shiftKey) selectAll()
    else if (ctrl) selectHeader('col',origin.value.col)
    else selectHeader('row',origin.value.row)
  } else if (k==='f11' && e.shiftKey) addSheet()
  else if (k==='f3' && e.shiftKey) picker()
  else if (k==='f2' && e.shiftKey) note.value = cell.value?.note ?? ''
  else if (k === 'f10' && e.shiftKey || k === 'contextmenu') {
    const box = grid.value!.querySelector('.active')?.getBoundingClientRect() ?? grid.value!.getBoundingClientRect()
    const axis = mode.value === 'row' || mode.value === 'col' ? mode.value : undefined
    menu.value = {x:box.left+12,y:box.top+12,axis}
  } else if (ctrl) {
    if (k==='v') { pasteValues = e.shiftKey; return }
    if (k === 'z' || k === 'y') history(k === 'y' || e.shiftKey)
    else if (k === 'a' || e.shiftKey && e.code==='Digit8') selectRegion(k!=='a')
    else if (e.code==='Semicolon') insertNow(e.shiftKey)
    else if (e.shiftKey && e.code in numberShortcuts) format({number:numberShortcuts[e.code] || undefined})
    else if (k === 'd' || k === 'r') fill(k==='d')
    else if (k === 'b') toggle('bold')
    else if (k === 'i') toggle('italic')
    else if (k === 'u') toggle('underline')
    else if (e.shiftKey && k === 'l') toggleFilter()
    else if (e.code==='Digit9') visibility('row',!e.shiftKey)
    else if (e.code==='Digit0') visibility('col',!e.shiftKey)
    else if (k === '5') toggle('strike')
    else if (k === '1') formatting.value = true
    else if (e.code === 'Backquote') showFormulas.value = !showFormulas.value
    else if ((k==='+' || k==='-' || k==='=') && (mode.value==='row'||mode.value==='col')) structure(mode.value,k!=='-')
    else return
  } else if (e.altKey && k === '=') sum()
  else if (k === 'f2') edit('cell')
  else if (k === 'enter' || k === 'tab') step(e.key,e.shiftKey)
  else if (k === 'delete' || k === 'backspace') clearCells()
  else if (k === 'escape') { brush.value=undefined; copied.value=undefined; select(origin.value) }
  else if (e.key.length === 1 && !e.altKey) edit('cell',e.key)
  else return
  e.preventDefault()
}
function clearCells() {
  apply((s,b) => {
    const targets:Point[]=[]
    for (const id of Object.keys(s.cells)) {
      const p = parse(id)
      if (!contains(area.value,p) || !shown(p) || !s.cells[id].raw) continue
      write(s,p,'')
      targets.push(p)
    }
    verifyEntries(b,targets)
  })
  focus()
}
const brush=shallowRef<{styles:Format[][];repeat:boolean}>()
function painter(repeat=false) {
  if (!commit()) return
  if (!repeat && brush.value) { brush.value=undefined; return }
  try {
    copied.value=undefined
    brush.value={styles:sampleFormats(tab.value,area.value,visible.value),repeat}
    focus()
  } catch (e) { fail(e) }
}
function paintSelection() {
  const source=brush.value
  if (!source) return
  if (apply(s=>paintFormats(s,area.value,source.styles,visible.value)) && !source.repeat) brush.value=undefined
}
function format(attrs:Format,border?:BorderChoice) {
  if (apply(s => {
    for (const p of selectedPoints()) {
      const k = address(p)
      const next = { ...(s.cells[k] ?? {raw:''}), ...attrs, ...(border && borderAttrs(border,p,area.value)) }
      if (!next.raw && !Object.values(next).some(Boolean)) delete s.cells[k]
      else s.cells[k] = next
    }
  })) {
    formatting.value = false
    nextTick(focus)
  }
}
function decimal(direction:1|-1) {
  apply(s => {
    for (const p of selectedPoints()) {
      const item = s.cells[address(p)] ??= {raw:''}
      item.number = changeDecimals(item.number,direction)
    }
  })
  focus()
}
function saveNote(text:string) {
  if (!apply(s=>{
    const item = s.cells[key.value] ??= {raw:''}
    if (text.trim()) item.note = text.trim()
    else {
      delete item.note
      if (!item.raw && !Object.values(item).some(Boolean)) delete s.cells[key.value]
    }
  })) return
  note.value = undefined
  nextTick(focus)
}
function toggle(prop:keyof Format) {
  if (prop==='border') format({border:!(cell.value?.border || cell.value?.borders),borders:undefined})
  else format({[prop]:!cell.value?.[prop]})
}
function resetFormat() {
  apply(s => {
    for (const p of selectedPoints()) {
      const k = address(p)
      if (s.cells[k]?.raw || s.cells[k]?.note || s.cells[k]?.validation)
        s.cells[k] = {raw:s.cells[k].raw,cached:s.cells[k].cached,note:s.cells[k].note,validation:s.cells[k].validation}
      else delete s.cells[k]
    }
  })
  focus()
}
function sum() {
  if (filtering.value) return notify('自动求和前请先清除筛选，以免计入未显示的行。',true)
  let targets:Point[] = []
  if (apply((s,b) => {
    targets = autoSum(s,area.value,calc.value.value)
    verifyEntries(b,targets)
  })) {
    select(targets[0])
    const last = targets.at(-1)!
    if (targets.length>1 && (last.row===targets[0].row || last.col===targets[0].col)) select(last,true)
  }
}
function fill(vertical:boolean) {
  apply((s,b) => {
    const areaToFill = area.value
    if (vertical ? areaToFill.top===areaToFill.bottom : areaToFill.left===areaToFill.right)
      throw Error(vertical ? '请选择要填充的多行区域' : '请选择要填充的多列区域')
    const from = vertical ? { ...areaToFill,bottom:areaToFill.top } : { ...areaToFill,right:areaToFill.left }
    verifyEntries(b,fillSeries(s,from,areaToFill,false,visible.value))
  })
  focus()
}
function autoFill() {
  const a = area.value
  const first = a.bottom+1
  const col = [a.left-1,a.right+1].find(col => col>0 && tab.value.cells[letters(col)+first]?.raw)
  if (!col) return
  let bottom = a.bottom
  while (bottom < tab.value.rows && tab.value.cells[letters(col)+(bottom+1)]?.raw) {
    const row = bottom+1
    if (visible.value && !visible.value.has(row)) { bottom++; continue }
    let occupied = false
    for (let i=a.left;i<=a.right;i++) if (tab.value.cells[letters(i)+row]?.raw) { occupied=true; break }
    if (occupied) break
    bottom++
  }
  if (bottom < first) return
  if (apply((s,b)=>verifyEntries(b,fillSeries(s,a,{...a,bottom},true,visible.value)))) {
    selection.held.value=undefined
    origin.value = {row:a.top,col:a.left}
    tail.value = {row:bottom,col:a.right}
  }
}
function sort(direction:number) {
  apply(s=>sortRows(s,area.value,origin.value.col,calc.value,direction,visible.value))
  focus()
}
function customSort() {
  const config = sortScope(tab.value,area.value,origin.value.col,calc.value)
  if (config.region.right<config.region.left || config.region.bottom<=config.region.top)
    return notify('请至少选择两行数据。',true)
  sorting.value = config
}
function sortBy(keys:SortKey[],header:boolean) {
  const target = sorting.value
  if (!target) return
  if (apply(s=>sortData(s,target.region,keys,calc.value,header,visible.value))) {
    sorting.value = undefined
    nextTick(focus)
  }
}
const copied = shallowRef<Clip>()
let pasteValues = false
function copy(e:ClipboardEvent,cut=false) {
  if (editing.value || !e.clipboardData) return
  e.preventDefault()
  try {
    const clip = clipboardBlock(tab.value,area.value,calc.value,cut,visible.value)
    e.clipboardData.setData('text/plain',clip.text)
    e.clipboardData.setData(clipType,clip.id)
    brush.value=undefined
    copied.value = clip
  } catch (err) { fail(err) }
}
function paste(e:ClipboardEvent) {
  if (editing.value || !e.clipboardData) return
  e.preventDefault()
  const text = e.clipboardData.getData('text/plain')
  const id = e.clipboardData.getData(clipType)
  const clip = copied.value?.id===id ? copied.value : undefined
  const valuesOnly = pasteValues
  pasteValues = false
  let result:Rect | undefined
  if (!apply((s,b) => {
    if (clip) {
      if (filtering.value && (clip.cells.length>1 || area.value.top!==area.value.bottom))
        throw Error('粘贴多行数据前请先关闭筛选。')
      result = pasteBlock(b,clip,origin.value,area.value,valuesOnly)
    } else {
      const rows = externalRows(text,valuesOnly)
      if (rows.length>1 && filtering.value) throw Error('粘贴多行数据前请先关闭筛选。')
      result = rect(origin.value,pasteRows(s,origin.value,rows))
    }
    const {top,left,bottom,right} = result
    if (s.hiddenRows?.some(n=>n>=top && n<=bottom) || s.hiddenCols?.some(n=>n>=left && n<=right))
      throw Error('粘贴区域含隐藏行或列，请先取消隐藏。')
    const targets = points(result)
    for (const p of targets) {
      const id = address(p),rule = tab.value.cells[id]?.validation
      if (rule) (s.cells[id] ??= {raw:''}).validation=rule
    }
    verifyEntries(b,targets)
  }) || !result) return
  selection.held.value=undefined
  mode.value='cell'
  origin.value={row:result.top,col:result.left}
  tail.value={row:result.bottom,col:result.right}
}
function clipboardCommand(command:'copy'|'cut') {
  focus()
  if (!document.execCommand(command)) notify(command==='copy' ? '请按 Ctrl+C 复制。' : '请按 Ctrl+X 剪切。')
}
const summary = computed(() => {
  const r = area.value
  if (r.top===r.bottom && r.left===r.right) return key.value
  if ((r.right-r.left+1)*(r.bottom-r.top+1)>100000) return rangeName.value
  const values = selectedPoints().map(p => calc.value.value(address(p))).filter(v => v !== '')
  const nums = values.filter((v):v is number => typeof v === 'number')
  const total = nums.reduce((a,b)=>a+b,0)
  return '计数 ' + values.length + (nums.length ? '　求和 ' + Number(total.toPrecision(12)) + '　平均值 ' + Number((total/nums.length).toPrecision(10)) : '')
})

const finding = ref(false)
const replacing = ref(false)
const query = ref('')
const replacement = ref('')
const matchCase = ref(false)
const entire = ref(false)
const inFormulas = ref(false)
const searchBox = ref<HTMLInputElement>()
const filterBox = ref<HTMLInputElement>()
const searchPattern = computed(() => {
  const escaped = query.value.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
  return new RegExp(entire.value ? '^'+escaped+'$' : escaped, matchCase.value ? 'gu' : 'giu')
})
function searchable(id:string) {
  const cell = tab.value.cells[id]
  if (inFormulas.value) return cell.raw
  if (!replacing.value) return calc.value.display(id)
  if (cell.raw.startsWith('=') && cell.number !== '@') return ''
  return cell.raw.replace(/^'/,'')
}
const matches = computed(() => {
  if (!finding.value || !query.value) return []
  const regex = searchPattern.value
  return Object.keys(tab.value.cells).filter(id => {
    regex.lastIndex = 0
    return regex.test(searchable(id))
  }).map(parse).filter(shown).sort((a,b) => a.row-b.row || a.col-b.col)
})
const matchIndex = computed(()=> matches.value.findIndex(p=>address(p)===key.value))
function find(replace=false) {
  if (!commit()) return
  finding.value = true
  replacing.value = replace
  nextTick(()=>searchBox.value?.select())
}
function searchNext(back=false) {
  const list = matches.value
  if (!list.length) return
  const a = origin.value
  const delta = (p:Point) => p.row-a.row || p.col-a.col
  const target = back ? list.findLast(p=>delta(p)<0) ?? list.at(-1)! : list.find(p=>delta(p)>0) ?? list[0]
  select(target)
  searchBox.value?.focus()
}
function replace(all=false) {
  if (!matches.value.length) return
  if (!all && matchIndex.value<0) return searchNext()
  const targets = all ? matches.value : [origin.value]
  if (!apply((s,b) => {
    for (const p of targets) {
      const id = address(p)
      const raw = searchable(id).replace(searchPattern.value,()=>replacement.value)
      const quoted = !inFormulas.value && raw && (/^['=]/.test(raw) || s.cells[id].raw.startsWith("'"))
      write(s,p,quoted ? "'"+raw : raw)
    }
    verifyEntries(b,targets)
  })) return
  if (!all) searchNext()
  else notify('已替换 '+targets.length+' 个单元格')
}
function toggleFilter() {
  if (column.value) { resetFilters(); focus() }
  else {
    if (hiddenRows.value.has(1)) return notify('第一行是筛选标题，请先取消隐藏第一行。',true)
    column.value = origin.value.col
    nextTick(()=>filterBox.value?.select())
  }
}
function chooseValues(col:number) {
  if (!commit()) return
  column.value = col
  choosing.value = true
}
function columnName(col:number) {
  const name = display({row:1,col})
  return letters(col)+' 列' + (name ? ' · '+name.slice(0,40) : '')
}
watch(rules,()=>{
  if (grid.value && column.value) grid.value.scrollTop = 0
},{deep:true})
watch([allRows,allCols],([rows,cols])=>{
  if (mode.value==='all' || mode.value==='row' || mode.value==='col') return
  if (shown(origin.value) && shown(tail.value)) return
  selection.held.value=undefined
  const row = rows.find(n=>n>=origin.value.row) ?? rows.at(-1) ?? 1
  const col = cols.find(n=>n>=origin.value.col) ?? cols.at(-1) ?? 1
  origin.value = tail.value = {row,col}
})
function shortcut(e:KeyboardEvent) {
  if (e.isComposing || document.querySelector('dialog[open]')) return
  const k = e.key.toLowerCase()
  if (((e.ctrlKey || e.metaKey) && k==='g') || e.key==='F5') {
    e.preventDefault()
    if (commit()) nameBox.value?.select()
    return
  }
  if ((e.ctrlKey || e.metaKey) && (k==='f'||k==='h')) { e.preventDefault(); find(k==='h') }
  if (k==='escape' && brush.value) { brush.value=undefined; focus() }
  if (!e.defaultPrevented && k==='escape' && finding.value) { finding.value=false; focus() }
}
const extent = computed(() => used(tab.value))
function selectPrintArea() {
  const a=tab.value.print?.area
  if (a && select({row:a.top,col:a.left})) select({row:a.bottom,col:a.right},true,false)
}
function setPrint(options:PrintOptions) {
  if (!apply(s=>{
    if (options.area) planPrint(s,widths.value,heights.value,options)
    s.print=options
  })) return
  printDialog.value=false
  nextTick(focus)
}
const printStyle = document.createElement('style')
function prepare(value:boolean) {
  if (!value) {
    printing.value=undefined
    printStyle.remove()
    return
  }
  const options=printOptions(tab.value.print)
  printing.value=planPrint(tab.value,widths.value,heights.value,options)
  printStyle.textContent='@page { size:'+options.paper+(options.landscape?' landscape':' portrait')+'; margin:0 }'
  document.head.append(printStyle)
}
onUnmounted(()=>printStyle.remove())
const zoomWheel = useZoom(zoom,{
  viewport:grid,content:()=>grid.value?.querySelector<HTMLElement>('.surface'),min:60,scaledViewport:true,
  fixed:()=>({width:layout.fixedWidth.value,height:layout.fixedHeight.value}),
  reveal:()=>layout.ensure(origin.value),
})
onMounted(() => {
  window.addEventListener('keydown',shortcut)
  focus()
})
onUnmounted(() => window.removeEventListener('keydown',shortcut))
defineExpose({ commit,prepare,async output(plain:boolean) { return plain ? csv(book.value) : xlsx(book.value) } })
</script>

<template>
  <Ribbon v-model="ribbon" :tabs="['开始','插入','页面布局','数据','视图']" name="表格工具" :undo="!!past.length" :redo="!!future.length"
    @undo="history()" @redo="history(true)">
    <template #quick>
      <button title="自动求和" @click="sum"><Sigma /><span class="command-label">求和</span></button>
      <button title="筛选当前列" :aria-pressed="!!column" @click="toggleFilter"><Filter /><span class="command-label">筛选</span></button>
      <button title="查找" :aria-pressed="finding" @click="find()"><Search /><span class="command-label">查找</span></button>
    </template>
    <template v-if="ribbon==='开始'">
      <div class="ribbon-group">
        <button title="格式刷" :aria-pressed="!!brush" @click="painter()" @dblclick="painter(true)"><Paintbrush /></button>
        <select aria-label="字体" :value="cell?.font || 'Calibri'" @change="format({font:input($event)})">
          <option v-if="cell?.font && !fonts.includes(cell.font)">{{ cell.font }}</option>
          <option v-for="font in fonts" :key="font">{{ font }}</option>
        </select>
        <FontSize :size="cell?.size || 11" @set="format({size:$event})" @cancel="focus" />
      <button v-for="[prop,label,icon] in styles" :key="prop" :title="label" :aria-pressed="!!cell?.[prop] || prop==='border' && !!cell?.borders" @click="toggle(prop)"><component :is="icon" /></button>
      <label class="color" title="文字颜色" :style="{'--swatch':cell?.color || '#333333'}"><Type /><input type="color" aria-label="文字颜色" :value="cell?.color || '#333333'" @change="format({color:input($event)})" /></label>
      <label class="color" title="填充颜色" :style="{'--swatch':cell?.fill || '#a7e7ca'}"><PaintBucket /><input type="color" aria-label="填充颜色" :value="cell?.fill || '#a7e7ca'" @change="format({fill:input($event)})" /></label>
      <button title="清除格式" @click="resetFormat"><Eraser /></button>
      </div>
      <div class="ribbon-group">
      <button v-for="[a,name,icon] of aligns" :key="name" :title="name" :aria-pressed="cell?.align === a" @click="format({align:a})"><component :is="icon" /></button>
      <button title="合并或拆分单元格" :aria-pressed="tab.merges.some(r=>intersects(r,area))" @click="apply(s=>toggleMerge(s,area))"><Merge />合并</button>
        <select aria-label="垂直对齐" :value="cell?.vertical || 'middle'" @change="format({vertical:input($event) as Format['vertical']})">
          <option value="top">顶端对齐</option><option value="middle">垂直居中</option><option value="bottom">底端对齐</option>
        </select>
      </div>
      <div class="ribbon-group">
        <select aria-label="数字格式" :value="cell?.number || ''" @change="format({number:input($event)})">
          <option v-if="cell?.number && !formats.some(f=>f[0]===cell?.number)" :value="cell.number">自定义</option>
          <option v-for="[code,name] in formats" :key="name" :value="code">{{ name }}</option>
        </select>
        <button title="百分比" @click="format({number:'0.00%'})">%</button>
        <button title="千位分隔符" @click="format({number:'#,##0.00'})">,000</button>
        <button title="增加小数位数" @click="decimal(1)">.0←</button>
        <button title="减少小数位数" @click="decimal(-1)">→.0</button>
        <button title="设置单元格格式 (Ctrl+1)" @click="formatting=true">格式</button>
      </div>
      <div class="ribbon-group">
        <button title="插入行" @click="structure('row',true)"><Rows3 />插行</button>
        <button title="插入列" @click="structure('col',true)"><Columns3 />插列</button>
      </div>
    </template>
    <template v-else-if="ribbon==='插入'">
      <div class="ribbon-group">
        <button @click="structure('row',true)"><Rows3 />在上方插入行</button>
        <button @click="structure('row',true,true)">在下方插入行</button>
        <button @click="structure('row',false)">删除行</button>
      </div>
      <div class="ribbon-group">
        <button @click="structure('col',true)"><Columns3 />在左侧插入列</button>
        <button @click="structure('col',true,true)">在右侧插入列</button>
        <button @click="structure('col',false)">删除列</button>
      </div>
      <div class="ribbon-group">
        <button @click="addSheet()"><Plus />新建工作表</button>
        <button @click="addSheet(true)"><Copy />复制工作表</button>
        <button @click="note=cell?.note ?? ''">{{ cell?.note ? '编辑批注' : '插入批注' }}</button>
      </div>
    </template>
    <template v-else-if="ribbon==='页面布局'">
      <div class="ribbon-group">
        <button @click="printDialog=true"><Printer />打印预览</button>
        <button @click="setPrint({...printOptions(tab.print),area:printRange})">设置打印区域</button>
        <button :disabled="!tab.print?.area" @click="setPrint({...printOptions(tab.print),area:undefined})">清除打印区域</button>
        <button v-if="tab.print?.area" title="选中打印区域" @click="selectPrintArea">{{ areaLabel(tab.print.area) }}</button>
      </div>
      <div class="ribbon-group">
        <select aria-label="纸张方向" :value="tab.print?.landscape?'横向':'纵向'" @change="setPrint({...printOptions(tab.print),landscape:input($event)==='横向'})">
          <option>纵向</option><option>横向</option>
        </select>
        <button :aria-pressed="!!tab.print?.grid" @click="setPrint({...printOptions(tab.print),grid:!tab.print?.grid})">打印网格线</button>
        <button :aria-pressed="!!tab.print?.repeat" @click="setPrint({...printOptions(tab.print),repeat:tab.print?.repeat ? 0:1})">重复首行</button>
      </div>
    </template>
    <template v-else-if="ribbon==='数据'">
      <div class="ribbon-group">
        <button title="升序" @click="sort(1)"><ArrowDownAZ />升序</button>
        <button title="降序" @click="sort(-1)"><ArrowUpAZ />降序</button>
        <button @click="customSort">自定义排序</button>
        <button @click="validating=true">数据验证</button>
        <button @click="conditions=true">条件格式</button>
      </div>
      <div class="ribbon-group">
        <button title="向下填充 (Ctrl+D)" @click="fill(true)"><ChevronDown />向下填充</button>
        <button title="向右填充 (Ctrl+R)" @click="fill(false)"><ChevronRight />向右填充</button>
        <button @click="find(true)">查找和替换</button>
        <button @click="clearCells">清除内容</button>
      </div>
    </template>
    <template v-else>
      <div class="ribbon-group">
        <button :aria-pressed="!!frozenRows && !frozenCols && frozenRows===1" @click="freeze(1,0)"><BetweenHorizontalStart />冻结首行</button>
        <button :aria-pressed="!!frozenCols && !frozenRows && frozenCols===1" @click="freeze(0,1)"><BetweenVerticalStart />冻结首列</button>
        <button :disabled="origin.row===1 && origin.col===1" title="冻结当前单元格上方的行和左侧的列" @click="freeze(origin.row-1,origin.col-1)">冻结窗格</button>
        <button v-if="tab.freeze || tab.freezeRows || tab.freezeCols" @click="freeze(0,0)">取消冻结</button>
      </div>
      <div class="ribbon-group">
        <button @click="precise('row')">行高</button>
        <button @click="autoFit('row')">自动调整行高</button>
        <button @click="precise('col')">列宽</button>
        <button @click="autoFit('col')">自动调整列宽</button>
        <button v-if="hiddenRows.size" @click="visibility('row',false,true)">显示所有行</button>
        <button v-if="hiddenCols.size" @click="visibility('col',false,true)">显示所有列</button>
      </div>
      <div class="ribbon-group">
        <button :aria-pressed="gridLines" @click="gridLines=!gridLines"><Grid2X2 />网格线</button>
        <button :aria-pressed="showFormulas" @click="showFormulas=!showFormulas">显示公式</button>
      </div>
    </template>
  </Ribbon>
  <div v-if="column" class="ribbon filter-bar">
    <select v-model="column" aria-label="筛选列">
      <option v-for="n of Math.max(extent.col,column)" :key="n" :value="n">{{ columnName(n) }}</option>
    </select>
    <input ref="filterBox" v-model="filter" type="search" placeholder="筛选包含的内容" @keydown.esc="toggleFilter" />
    <button :aria-pressed="!!rules[column]?.allowed" @click="chooseValues(column)"><Filter />按值筛选</button>
    <button v-for="n of filterColumns" :key="n" class="filter-chip" :title="'清除 '+letters(n)+' 列筛选'"
      @click="delete rules[n]">{{ letters(n) }}<X /></button>
    <button v-if="filterColumns.length>1" @click="rules={}">全部清除</button>
    <small>{{ filtering ? allRows.length-1 : extent.row-1 }} 行</small>
    <button title="关闭筛选" @click="toggleFilter"><X /></button>
  </div>
  <div v-if="finding" class="ribbon filter-bar">
    <input ref="searchBox" v-model="query" placeholder="查找当前工作表" @keydown.enter="searchNext($event.shiftKey)" />
    <small v-if="query">{{ matchIndex+1 }} / {{ matches.length }}</small>
    <button title="上一处" :disabled="!matches.length" @click="searchNext(true)"><ChevronUp /></button>
    <button title="下一处" :disabled="!matches.length" @click="searchNext()"><ChevronDown /></button>
    <button title="区分大小写" :aria-pressed="matchCase" @click="matchCase=!matchCase">Aa</button>
    <button :aria-pressed="entire" @click="entire=!entire">整格匹配</button>
    <button :aria-pressed="inFormulas" @click="inFormulas=!inFormulas">搜索公式</button>
    <button v-if="!replacing" @click="replacing=true">替换</button>
    <template v-else>
      <input v-model="replacement" placeholder="替换为" @keydown.enter="replace()" />
      <button :disabled="!matches.length" @click="replace()">替换</button>
      <button :disabled="!matches.length" @click="replace(true)">全部替换</button>
    </template>
    <button title="关闭查找" @click="finding=false; focus()"><X /></button>
  </div>
  <div class="formula-bar">
    <input ref="nameBox" aria-label="名称框" title="定位单元格、区域或工作表 (Ctrl+G)" :value="rangeName" @focus="($event.target as HTMLInputElement).select()" @keydown.enter="jump"
      @keydown.esc="focus" @blur="($event.target as HTMLInputElement).value=rangeName" />
    <button title="取消输入 (Esc)" :disabled="!editing" @mousedown.prevent @click="cancelEdit"><X /></button>
    <button title="确认输入 (Enter)" :disabled="!editing" @mousedown.prevent @click="commit() && focus()"><Check /></button>
    <button title="插入函数 (Shift+F3)" @mousedown.prevent @click="picker"><em>fx</em></button>
    <textarea ref="bar" aria-label="编辑栏" :rows="expandedBar ? 4 : 1" :value="editing ? buffer : entryText(cell)"
      @focus="edit('bar')" @input="buffer=input($event); resetReference()" @keydown="editKey" @blur="!picking && commit()" />
    <span v-if="hint" class="argument-hint" :title="hint.description">
      {{ hint.name }}(<template v-for="(arg,i) in hint.args.split(', ')" :key="i"><template v-if="i">, </template><b v-if="i===fnContext?.index">{{ arg }}</b><template v-else>{{ arg }}</template></template>)
    </span>
    <button :title="expandedBar ? '收起编辑栏' : '展开编辑栏'" @mousedown.prevent @click="expandedBar=!expandedBar">
      <ChevronUp v-if="expandedBar" /><ChevronDown v-else />
    </button>
  </div>
  <div v-if="suggestions.length" class="formula-complete" role="listbox" aria-label="函数建议" :style="hintPos"
    :aria-activedescendant="'hint-'+suggestions[hintIndex]?.name" @mousedown.prevent>
    <button v-for="(item,i) of suggestions" :key="item.name" :id="'hint-'+item.name" tabindex="-1"
      role="option" :aria-selected="i===hintIndex" @click="insertFunction(item)">
      <b>{{ item.name }}</b><span class="cut">{{ item.description }}</span><kbd v-if="i===hintIndex">Tab</kbd>
    </button>
  </div>
  <FunctionPicker v-if="picking" @close="dismiss" @select="insertFunction" />
  <div ref="grid" class="cell-grid" role="grid" :class="{ 'no-lines':!gridLines, 'is-resizing':guide, painting:brush }"
    :aria-label="tab.name" :aria-rowcount="tab.rows" :aria-colcount="tab.cols"
    tabindex="0" @focus.self="receiver?.focus({preventScroll:true})" :style="{zoom:zoom/100}"
    @scroll="scroll" @wheel="zoomWheel" @keydown="keys" @copy="copy($event)" @cut="copy($event,true)" @paste="paste">
    <div class="surface" :style="{width:widths.at(-1)+'px',height:heights.at(-1)+'px'}">
      <input ref="receiver" class="grid-receiver" tabindex="-1" :aria-label="'输入到 ' + key" autocomplete="off"
        :style="{left:geometry(origin.col).left,top:rowStyle(origin.row).top}" @input="receive" />
      <div class="grid-head" role="row">
        <button class="corner" title="选择整个工作表" :class="{lit:mode==='all'}" @click="selectAll">◢</button>
        <button v-for="col of columns" :key="col" role="columnheader" :aria-colindex="col"
          :class="{lit:col>=area.left && col<=area.right,'gap-left':hiddenCols.has(col-1),fixed:col<=frozenCols,'fixed-end':col===frozenCols}"
          :style="geometry(col)" @pointerdown="headerDown($event,'col',col)" @click="$event.detail===0 && selectHeader('col',col)"
          @contextmenu.prevent="context($event,{row:1,col},'col')">
          {{ letters(col) }}
          <span v-if="col>allCols[0]" class="grip-before col-grip" title="拖动调整列宽"
            @pointerdown.stop="resize($event,'col',previous('col',col),true)" @click.stop @dblclick.stop="autoFit('col',previous('col',col))"></span>
          <span class="grip col-grip" title="拖动调整列宽" @pointerdown.stop="resize($event,'col',col)" @click.stop
            @dblclick.stop="autoFit('col',col)"></span>
        </button>
      </div>
      <div v-for="row of drawnRows" :key="row" class="grid-row" :class="{frozen:row<=frozenRows,'frozen-end':row===frozenRows}"
        role="row" :aria-rowindex="row" :style="rowStyle(row)">
        <button role="rowheader" :class="{lit:row>=area.top && row<=area.bottom,'gap-above':hiddenRows.has(row-1)}" @pointerdown="headerDown($event,'row',row)"
          @click="$event.detail===0 && selectHeader('row',row)" @contextmenu.prevent="context($event,{row,col:1},'row')">
          {{ row }}
          <span v-if="row>allRows[0]" class="grip-before row-grip" title="拖动调整行高"
            @pointerdown.stop="resize($event,'row',previous('row',row),true)" @click.stop @dblclick.stop="autoFit('row',previous('row',row))"></span>
          <span class="grip row-grip" title="拖动调整行高" @pointerdown.stop="resize($event,'row',row)" @click.stop
            @dblclick.stop="autoFit('row',row)"></span>
        </button>
        <div v-for="c of rowCells(row)" :key="c.label" role="gridcell" :data-cell="c.label" :aria-label="c.label"
          :aria-selected="c.selected" :style="c.style" :class="c.classes" :title="c.note"
          @pointerdown="down($event,c.p)" @contextmenu.prevent="context($event,c.p)" @dblclick="!editing && edit('cell')">
          <textarea v-if="editing==='cell' && c.label===key" :ref="el=>entry=el as HTMLTextAreaElement"
            aria-label="单元格输入" v-model="buffer" @input="resetReference" @blur="!picking && commit()" @keydown="editKey"
            @pointerdown.stop @contextmenu.stop @dblclick.stop />
          <span v-else>{{ c.text }}</span>
          <button v-if="column && row===1 && c.p.col<=Math.max(extent.col,column) && !editing"
            class="header-filter" :aria-pressed="!!rules[c.p.col]" :title="'筛选 '+columnName(c.p.col)"
            @pointerdown.stop @dblclick.stop @click.stop="chooseValues(c.p.col)">
            <Filter v-if="rules[c.p.col]" /><ChevronDown v-else />
          </button>
          <select v-if="c.label===key && options.length && !editing && !(row===1 && column)" class="value-picker"
            :aria-label="key+' 下拉选项'" title="从列表中选择 (Alt+↓)" :value="c.text"
            @pointerdown.stop @dblclick.stop @contextmenu.stop @change="chooseOption(input($event))" @keydown.esc.stop="focus">
            <option v-if="cell?.validation?.allowBlank" value="">（空白）</option>
            <option v-for="item of options" :key="item" :value="item">{{ item }}</option>
          </select>
          <i v-if="c.note" class="cell-note" aria-label="有批注"></i>
          <i v-if="c.handle" class="fill-handle" title="拖动填充，双击向下填充" @pointerdown.stop="selection.fillDown"
            @dblclick.stop="autoFill" @click.stop></i>
        </div>
      </div>
    </div>
  </div>
  <div class="sheet-bar">
    <button class="icon-btn" title="添加工作表" @click="addSheet()"><Plus /></button>
    <SheetTabs :book="book" :commit="commit" @change="changeSheet" @move="rearrange" @rename="startRename"
      @add="addSheet" @remove="remove" @focus="!renaming && focus()" />
    <button class="icon-btn" title="重命名工作表" @click="startRename"><Pencil /></button>
    <button class="icon-btn" title="删除工作表" :disabled="book.sheets.length<=1" @click="remove"><Trash2 /></button>
    <span class="grow"></span>
    <button class="expand" :disabled="tab.rows>=maxRows" @click="apply(s=>s.rows=Math.min(maxRows,s.rows+100))">+ 100 行</button>
    <button class="expand" :disabled="tab.cols>=maxCols" @click="apply(s=>s.cols=Math.min(maxCols,s.cols+10))">+ 10 列</button>
  </div>
  <footer class="office-status">
    <span class="status-label">{{ editing ? '编辑' : brush ? (brush.repeat ? '连续格式刷' : '格式刷') : copied ? (copied.cut ? '已剪切，粘贴后移动' : '已复制') : '就绪' }}</span>
    <span v-if="filtering">筛选出 {{ allRows.length-1 }} 行</span>
    <span class="grow"></span>
    <span class="selection-summary">{{ summary }}</span>
    <Zoom v-model="zoom" :min="60" :max="200" />
  </footer>
  <ResizeGuide :guide="guide" />
  <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :label="menu.axis ? sizeName[menu.axis]+'与操作' : '单元格操作'" @close="closeMenu">
    <button role="menuitem" @click="clipboardCommand('cut')">剪切<kbd>Ctrl+X</kbd></button>
    <button role="menuitem" @click="clipboardCommand('copy')">复制<kbd>Ctrl+C</kbd></button>
    <hr />
    <template v-if="menu.axis==='row'">
      <button role="menuitem" @click="structure('row',true)">在上方插入行</button>
      <button role="menuitem" @click="structure('row',true,true)">在下方插入行</button>
      <button role="menuitem" class="destructive" @click="structure('row',false)">删除行</button>
      <hr />
      <button role="menuitem" @click="precise('row')">行高…</button>
      <button role="menuitem" @click="autoFit('row')">自动调整行高</button>
      <button role="menuitem" @click="visibility('row',true)">隐藏行<kbd>Ctrl+9</kbd></button>
      <button v-if="hiddenRows.size" role="menuitem" @click="visibility('row',false)">取消隐藏行</button>
    </template>
    <template v-else-if="menu.axis==='col'">
      <button role="menuitem" @click="structure('col',true)">在左侧插入列</button>
      <button role="menuitem" @click="structure('col',true,true)">在右侧插入列</button>
      <button role="menuitem" class="destructive" @click="structure('col',false)">删除列</button>
      <hr />
      <button role="menuitem" @click="precise('col')">列宽…</button>
      <button role="menuitem" @click="autoFit('col')">自动调整列宽</button>
      <button role="menuitem" @click="visibility('col',true)">隐藏列<kbd>Ctrl+0</kbd></button>
      <button v-if="hiddenCols.size" role="menuitem" @click="visibility('col',false)">取消隐藏列</button>
    </template>
    <template v-else>
      <button role="menuitem" @click="structure('row',true)">在上方插入行</button>
      <button role="menuitem" @click="structure('col',true)">在左侧插入列</button>
      <button role="menuitem" @click="apply(s=>toggleMerge(s,area))">{{ tab.merges.some(m=>intersects(m,area)) ? '拆分单元格' : '合并单元格' }}</button>
      <button role="menuitem" @click="toggle('wrap')">自动换行</button>
      <button role="menuitem" @click="validating=true">数据验证…</button>
      <button role="menuitem" @click="conditions=true">条件格式…</button>
      <button role="menuitem" @click="note=cell?.note ?? ''">{{ cell?.note ? '编辑批注' : '插入批注' }}<kbd>Shift+F2</kbd></button>
      <button role="menuitem" @click="precise('row')">行高…</button>
      <button role="menuitem" @click="precise('col')">列宽…</button>
    </template>
    <hr />
    <button role="menuitem" @click="formatting=true">设置单元格格式…<kbd>Ctrl+1</kbd></button>
    <button role="menuitem" @click="clearCells">清除内容<kbd>Delete</kbd></button>
    <button role="menuitem" @click="resetFormat">清除格式</button>
  </ContextMenu>
  <FilterValues v-if="choosing && column" :label="columnName(column)" :values="filterValues" :allowed="rules[column]?.allowed"
    @submit="toggleValues" @close="choosing=false" />
  <Conditions v-if="conditions" :area="area" :rules="tab.conditional ?? []" @save="saveConditions" @close="conditions=false; nextTick(focus)" />
  <ValidationDialog v-if="validating" :initial="cell?.validation" :range="rangeName" @save="setRule" @close="validating=false; nextTick(focus)" />
  <SortDialog v-if="sorting" :region="sorting.region" :header="sorting.header" :column="origin.col" :display="display" :visible="visible"
    @sort="sortBy" @close="sorting=undefined; nextTick(focus)" />
  <CellFormat v-if="formatting" :cell="cell" :value="calc.value(key)" @save="format" @close="formatting=false; nextTick(focus)" />
  <DeskDialog v-if="note!==undefined" :title="key+' 批注'" submit="保存" :width="396" @close="note=undefined; nextTick(focus)" @submit="saveNote(note ?? '')">
    <textarea v-model="note" aria-label="批注内容" rows="5" autofocus maxlength="32767"></textarea>
    <template v-if="cell?.note" #footer><button type="button" class="action warn" @click="saveNote('')">删除批注</button></template>
  </DeskDialog>
  <DeskDialog v-if="sizeDialog" :title="sizeName[sizeDialog.axis]" submit="确定" :width="330" @close="sizeDialog=undefined" @submit="confirmSize">
    <label>{{ sizeName[sizeDialog.axis] }}（{{ units[sizeDialog.axis] }}）
      <input v-model.number="sizeDialog.value" type="number" step="0.01" :aria-label="sizeName[sizeDialog.axis]"
        :min="toUnits(sizeDialog.axis,limits[sizeDialog.axis][0])" :max="toUnits(sizeDialog.axis,limits[sizeDialog.axis][1])"
        autofocus required @focus="($event.target as HTMLInputElement).select()" />
    </label>
  </DeskDialog>
  <DeskDialog v-if="renaming" title="重命名工作表" submit="确定" @close="renaming=false" @submit="rename">
    <input v-model="newName" maxlength="31" aria-label="工作表名称" autofocus required />
  </DeskDialog>
  <PrintDialog v-if="printDialog" :sheet="tab" :selection="printRange" :widths="widths" :heights="heights" :calc="calc" :rules="ruleStyle"
    @close="printDialog=false; focus()" @save="setPrint" />
  <div v-if="printing" class="paper-output">
    <PrintPage v-for="(_,i) in printing.pages" :key="i" :plan="printing" :sheet="tab" :index="i" :calc="calc" :rules="ruleStyle" />
  </div>
</template>
