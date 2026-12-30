<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, Bold, ChevronDown, Columns3, Eraser,
  Filter, Grid2X2, Italic, Merge, PaintBucket, Pencil, Plus, Redo2, Rows3, Search, Sigma, Trash2,
  Type, Underline, Undo2, WrapText, X,
} from 'lucide-vue-next'
import Papa from 'papaparse'
import { confirmAction, copyOf, fail, notify } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import {
  address, changeStructure, contains, grow, intersects, letters, maxCols, maxRows, parse, points, rect,
  relocate, renameReferences, sheet, used, valid, write, type Book, type Cell, type Format, type Point, type Rect, type Sheet,
} from './grid'
import { calculator } from './formulas'
import { autoSum, pasteRows, sortRows, toggleMerge } from './edit'
import { csv, xlsx } from './files'

const props = defineProps<{model:Book}>()
const emit = defineEmits<{ change:[value:Book] }>()
const book = shallowRef(copyOf(props.model))
const tab = computed(() => book.value.sheets[book.value.active])
const calc = computed(() => calculator(book.value))
const origin = ref<Point>({row:1,col:1})
const tail = ref<Point>({row:1,col:1})
const key = computed(() => address(origin.value))
const area = computed(() => rect(origin.value,tail.value))
const cell = computed(() => tab.value.cells[key.value])
const rangeName = computed(() => key.value === address(tail.value) ? key.value : key.value + ':' + address(tail.value))
const grid = ref<HTMLElement>()
const entry = ref<HTMLInputElement>()
const receiver = ref<HTMLInputElement>()
// A native input lets Chromium compose the first character in a selected cell.
function receive(event:Event) {
  const field = event.target as HTMLInputElement
  if ((event as InputEvent).isComposing || !field.value) return
  if (!editing.value) edit('cell',field.value)
  field.value = ''
}
const editing = ref<'bar'|'cell'>()
const buffer = ref('')
const zoom = ref(100)
const past = shallowRef<Book[]>([])
const future = shallowRef<Book[]>([])
const filter = ref('')
const column = ref<number>()
const search = ref('')
const searchBox = ref<HTMLInputElement>()
const finding = ref(false)
const renaming = ref(false)
const newName = ref('')
const printing = ref(false)
const styles = [['bold','加粗',Bold],['italic','斜体',Italic],['underline','下划线',Underline],['border','边框',Grid2X2],['wrap','自动换行',WrapText]] as const
const aligns = [['left','左对齐',AlignLeft],['center','居中',AlignCenter],['right','右对齐',AlignRight]] as const
const formats = [['','常规'],['0','整数'],['#,##0.00','数值'],['0.00%','百分比'],['"¥"#,##0.00','货币'],['yyyy-mm-dd','日期'],['@','文本']]
const display = (p:Point) => calc.value.display(address(p))
function input(e: Event) { return (e.target as HTMLInputElement).value }
function reset() {
  origin.value = tail.value = { row:1,col:1 }
  grid.value?.scrollTo(0,0)
  filter.value = ''
  column.value = undefined
  editing.value = undefined
}
function set(next:Book) {
  if (next.active !== book.value.active || next.sheets.length !== book.value.sheets.length) reset()
  book.value = next
  emit('change',next)
}
function apply(fn:(s:Sheet,b:Book) => void) {
  try {
    const next = copyOf(book.value)
    fn(next.sheets[next.active],next)
    if (Object.keys(next.sheets[next.active].cells).length > 100000) throw Error('单张表格最多支持 10 万个非空单元格')
    const n = book.value.sheets.reduce((count,s) => count + Object.keys(s.cells).length,0)
    past.value = [...past.value,book.value].slice(-Math.min(50,Math.max(2,Math.floor(150000/(n+1)))))
    future.value = []
    set(next)
    return true
  } catch (e) { fail(e); return false }
}
function history(redo = false) {
  const a = redo ? future : past, b = redo ? past : future
  const next = a.value.at(-1)
  if (!next) return
  a.value = a.value.slice(0,-1)
  b.value = [...b.value,book.value]
  set(next)
}
function commit() {
  if (!editing.value) return
  editing.value = undefined
  if (buffer.value !== (cell.value?.raw ?? '')) apply(s => write(s,origin.value,buffer.value))
}
function edit(mode:'bar'|'cell', text = cell.value?.raw ?? '') {
  editing.value = mode
  buffer.value = text
  if (mode === 'cell') nextTick(() => {
    entry.value?.focus()
    entry.value?.setSelectionRange(text.length,text.length)
  })
}
function changeSheet(active:number) {
  commit()
  set({ ...book.value, active })
  grid.value?.focus()
}
function addSheet() {
  apply((_,book) => {
    let i = 1
    while (book.sheets.some(s => s.name.toLowerCase() === 'sheet' + i)) i++
    book.sheets.push(sheet('Sheet' + i))
    book.active = book.sheets.length - 1
  })
}
function rename() {
  const name = newName.value.trim()
  if (!name || /[\\/?*\[\]:]|^'|'$/.test(name) || book.value.sheets.some(s => s !== tab.value && s.name.toLowerCase() === name.toLowerCase()))
    return notify('工作表名称无效或重复。',true)
  apply((s,b) => {
    renameReferences(b,s.name,name)
    s.name = name
  })
  renaming.value = false
}
async function remove() {
  if (book.value.sheets.length <= 1 || !await confirmAction('删除工作表','删除「' + tab.value.name + '」及其中的所有数据？')) return
  apply((s,b) => {
    b.sheets.splice(b.active,1)
    b.active = Math.min(b.active,b.sheets.length-1)
    renameReferences(b,s.name)
  })
}

const view = ref({ x:0,y:0,w:900,h:650 })
function scroll() {
  const el = grid.value!
  view.value = { x:el.scrollLeft, y:el.scrollTop, w:el.clientWidth,h:el.clientHeight }
}
const resize = new ResizeObserver(scroll)
const rowHeight = computed(() => Object.values(tab.value.cells).some(c => c.wrap) ? 54 : 30)
const header = 29
const gutter = 51
const widths = computed(() => {
  const offsets = [0,gutter]
  for (let col=1; col<=tab.value.cols; col++) offsets.push(offsets[col] + (tab.value.widths[col] ?? 108))
  return offsets
})
const columns = computed(() => Array.from({length:tab.value.cols},(_,i) => i+1)
  .filter(c => widths.value[c] < view.value.x+view.value.w+200 && widths.value[c+1] >= view.value.x-100))
const allRows = computed(() => {
  const list = Array.from({length:tab.value.rows},(_,i) => i+1)
  const q = filter.value.trim().toLowerCase()
  const col = column.value
  return q && col ? list.filter(row => row === 1 || display({row,col}).toLowerCase().includes(q)) : list
})
const visibleRows = computed(() => {
  const start = Math.max(0,Math.floor(view.value.y / rowHeight.value) - 2)
  const ids = allRows.value.slice(start,start+Math.ceil(view.value.h / rowHeight.value)+5)
  const rows = new Set(ids)
  if (tab.value.freeze) rows.add(1)
  for (const m of tab.value.merges)
    if (m.top < ids[0] && m.bottom >= ids[0]) rows.add(m.top)
  return [...rows].sort((a,b) => a-b)
})
const rowStyle = (row:number) => ({
  top:header + (row === 1 && tab.value.freeze ? 0 : (filter.value ? allRows.value.indexOf(row) : row-1)*rowHeight.value) + 'px',
  height:rowHeight.value + 'px',
})
function geometry(col:number, last = col) {
  return { left:widths.value[col] + 'px', width:widths.value[last+1] - widths.value[col] + 'px' }
}
function formatStyle(c?:Cell) {
  return c && {
    backgroundColor:c.fill, color:c.color, fontWeight:c.bold ? 700 : undefined, fontSize:c.size ? c.size+'pt' : undefined,
    fontStyle:c.italic ? 'italic' : undefined, textDecoration:c.underline ? 'underline' : undefined,
    textAlign:c.align, border:c.border ? '1px solid currentColor' : undefined, whiteSpace:c.wrap ? 'pre-wrap' : undefined,
  } as import('vue').CSSProperties
}
function rowCells(row:number) {
  const merges = tab.value.merges.filter(m => m.top <= row && m.bottom >= row)
  const cols = new Set(columns.value)
  for (const m of merges) if (m.top === row && m.left < columns.value[0] && m.right >= columns.value[0]) cols.add(m.left)
  return [...cols].flatMap(col => {
    const p = {row,col}
    const m = merges.find(r => contains(r,p))
    if (m && (row !== m.top || col !== m.left)) return []
    const label = address(p)
    const c = tab.value.cells[label]
    const value = c && calc.value.value(label)
    const style = { ...geometry(col,m?.right), ...formatStyle(c), height:(m ? (m.bottom-row+1)*rowHeight.value : rowHeight.value)+'px' }
    return [{ p, label, style, merged:!!m, numeric:typeof value === 'number', text:c ? display(p) : '' }]
  })
}
function ensure(p:Point) {
  const el = grid.value!
  const index = allRows.value.indexOf(p.row)
  if (index < 0) return
  const x = widths.value[p.col], right = widths.value[p.col+1], y = index*rowHeight.value
  if (x < el.scrollLeft+gutter) el.scrollLeft = x-gutter
  else if (right > el.scrollLeft+el.clientWidth) el.scrollLeft = right-el.clientWidth
  const frozen = tab.value.freeze && p.row > 1 ? rowHeight.value : 0
  if (y < el.scrollTop+frozen) el.scrollTop = y-frozen
  else if (y+rowHeight.value+header > el.scrollTop+el.clientHeight) el.scrollTop = y+rowHeight.value+header-el.clientHeight
  scroll()
}
function select(p:Point, extend = false, reveal = true) {
  if (!valid(p)) return
  commit()
  if (p.row > tab.value.rows || p.col > tab.value.cols) apply(s => grow(s,p))
  const merge = tab.value.merges.find(r => contains(r,p))
  if (!extend) origin.value = merge ? {row:merge.top,col:merge.left} : p
  tail.value = merge ? {row:merge.bottom,col:merge.right} : p
  grid.value?.focus({preventScroll:true})
  if (reveal) nextTick(() => ensure(p))
}
function jump(e:Event) {
  try {
    const [a,b] = input(e).trim().split(':').map(parse)
    if (!valid(a) || (b && !valid(b))) throw Error('地址超出表格范围')
    select(a)
    if (b) select(b,true)
  } catch (err) { fail(err) }
  ;(e.target as HTMLInputElement).value = rangeName.value
}
let picking = false
let resizing: { col:number; x:number; width:number } | undefined
function down(e:MouseEvent,p:Point) {
  if (e.button || (editing.value === 'cell' && address(p) === key.value)) return
  e.preventDefault()
  select(p,e.shiftKey,false)
  picking = true
}
function finish(e:MouseEvent) {
  picking = false
  const r = resizing
  if (!r) return
  resizing = undefined
  apply(s => { s.widths[r.col] = Math.min(600,Math.max(42,r.width + (e.clientX - r.x)*100/zoom.value)) })
}
function move(row:number,col:number,extend = false) {
  const a = extend ? tail.value : origin.value
  const m = tab.value.merges.find(r => contains(r,a))
  let next = { row: (row > 0 && m ? m.bottom : a.row) + row, col:(col > 0 && m ? m.right : a.col) + col }
  if (filter.value && row) next.row = allRows.value[allRows.value.indexOf(a.row)+row] ?? a.row
  if (valid(next)) select(next,extend)
  else grid.value?.focus()
}
function editKey(e:KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') { editing.value = undefined; grid.value?.focus() }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault()
    const d = e.shiftKey ? -1 : 1
    commit()
    move(e.key === 'Tab' ? 0 : d,e.key === 'Tab' ? d : 0)
  }
}
function keys(e:KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || e.target === entry.value) return
  const k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (['z','y','b','i','u','a','d'].includes(k)) e.preventDefault()
    if (k === 'z' || k === 'y') history(k === 'y' || e.shiftKey)
    if (k === 'a') { origin.value = {row:1,col:1}; tail.value = used(tab.value) }
    if (k === 'd') fillDown()
    if (k === 'b') toggle('bold')
    if (k === 'i') toggle('italic')
    if (k === 'u') toggle('underline')
    return
  }
  const steps:Record<string,[number,number]> = { ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0] }
  if (steps[e.key]) move(...steps[e.key],e.shiftKey)
  else if (k === 'enter' || k === 'f2') edit('cell')
  else if (k === 'tab') move(0,e.shiftKey ? -1 : 1)
  else if (k === 'delete' || k === 'backspace') clearCells()
  else if (e.key.length === 1 && !e.altKey) edit('cell',e.key)
  else return
  e.preventDefault()
}
function clearCells() {
  apply(s => { for (const p of points(area.value)) write(s,p,'') })
}
function format(attrs:Format) {
  apply(s => {
    for (const p of points(area.value)) {
      const k = address(p)
      s.cells[k] = { ...(s.cells[k] ?? {raw:''}), ...attrs }
    }
  })
}
function toggle(prop:keyof Format) { format({[prop]:!cell.value?.[prop]}) }
function resetFormat() {
  apply(s => {
    for (const p of points(area.value)) {
      const k = address(p)
      if (s.cells[k]?.raw) s.cells[k] = {raw:s.cells[k].raw}
      else delete s.cells[k]
    }
  })
}
function structure(axis:'row'|'col', n:1|-1) {
  apply((_,b) => changeStructure(b,axis,origin.value[axis],n))
}
function sum() {
  let target:Point | undefined
  if (apply(s => { target = autoSum(s,area.value) }) && target) select(target)
}
function fillDown() {
  apply(s => {
    const a = area.value
    if (a.top === a.bottom) throw Error('请选择要填充的多行区域')
    for (const p of points(a)) {
      if (p.row === a.top) continue
      const first = s.cells[address({row:a.top,col:p.col})]
      if (first) s.cells[address(p)] = { ...first, raw:relocate(first.raw,p.row-a.top,0) }
      else delete s.cells[address(p)]
    }
  })
}

let copied: { text:string; origin:Point; cells:(Cell | undefined)[][] } | undefined
function copy(e:ClipboardEvent, cut=false) {
  if (editing.value || !e.clipboardData) return
  const a = area.value
  if ((a.bottom-a.top+1)*(a.right-a.left+1)>100000) return notify('复制范围过大。',true)
  const rows = Array.from({length:a.bottom-a.top+1},(_,i) =>
    Array.from({length:a.right-a.left+1},(_,j) => ({row:a.top+i,col:a.left+j})))
  const text = Papa.unparse(rows.map(r => r.map(display)),{delimiter:'\t'})
  copied = { text, origin:{row:a.top,col:a.left}, cells:rows.map(r=>r.map(p=>tab.value.cells[address(p)])) }
  e.clipboardData.setData('text/plain',text)
  e.preventDefault()
  if (cut) clearCells()
}
function paste(e:ClipboardEvent) {
  if (editing.value || !e.clipboardData) return
  e.preventDefault()
  const text = e.clipboardData.getData('text/plain')
  if (!text || text.length > 4e6) return notify('剪贴板为空或内容过大。',true)
  const rows = Papa.parse<string[]>(text.replace(/\r?\n$/,''), {delimiter:'\t'}).data
  let end: Point | undefined
  if (apply(s => { end = pasteRows(s,origin.value,rows,copied?.text === text ? copied : undefined) }) && end) tail.value = end
}
const summary = computed(() => {
  const r = area.value
  if (key.value === address(tail.value)) return key.value
  if ((r.right-r.left+1)*(r.bottom-r.top+1)>100000) return rangeName.value
  const values = points(r).map(p => calc.value.value(address(p))).filter(v => v !== '')
  const nums = values.filter((v):v is number => typeof v === 'number')
  const total = nums.reduce((a,b)=>a+b,0)
  return '计数 ' + values.length + (nums.length ? '　求和 ' + Number(total.toPrecision(12)) + '　平均值 ' + Number((total/nums.length).toPrecision(10)) : '')
})
function find() {
  finding.value = true
  nextTick(() => searchBox.value?.select())
}
function searchNext() {
  const q = search.value.trim().toLowerCase()
  if (!q) return
  const matches = Object.keys(tab.value.cells).filter(k => calc.value.display(k).toLowerCase().includes(q))
    .map(parse).sort((a,b) => a.row-b.row || a.col-b.col)
  if (!matches.length) return notify('未找到匹配内容')
  const a = origin.value
  column.value = undefined
  filter.value = ''
  select(matches.find(p => p.row>a.row || (p.row===a.row && p.col>a.col)) ?? matches[0])
}
function toggleFilter() {
  if (column.value) column.value = undefined
  else column.value = origin.value.col
  filter.value = ''
}
function shortcut(e:KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); find() }
}
const printArea = computed(() => used(tab.value))
const printRows = computed(() => {
  const rows = allRows.value.filter(n => n <= printArea.value.row)
  const spans = new Map<string,{ colspan:number; rowspan:number } | null>()
  for (const m of tab.value.merges) {
    const included = rows.filter(n => n >= m.top && n <= m.bottom)
    if (!included.length || included[0] !== m.top) continue
    for (const row of included) for (let col=m.left; col<=m.right; col++) {
      spans.set(letters(col)+row,row === m.top && col === m.left
        ? { colspan:m.right-m.left+1, rowspan:included.length } : null)
    }
  }
  return rows.map(row => ({
    row,
    cells:Array.from({ length:printArea.value.col }, (_,i) => letters(i+1)+row)
      .filter(id => spans.get(id) !== null).map(id => ({ id,span:spans.get(id) })),
  }))
})
function prepare(value:boolean) {
  if (value && printArea.value.row*printArea.value.col > 30000) throw Error('打印范围过大，请导出工作簿后按区域打印。')
  printing.value = value
}
watch(zoom,() => nextTick(scroll))
onMounted(() => {
  window.addEventListener('mouseup',finish)
  window.addEventListener('keydown',shortcut)
  resize.observe(grid.value!)
  grid.value?.focus()
})
onUnmounted(() => {
  resize.disconnect()
  window.removeEventListener('mouseup',finish)
  window.removeEventListener('keydown',shortcut)
})
defineExpose({ commit, prepare, async output(plain:boolean) { return plain ? csv(book.value) : xlsx(book.value) } })
</script>

<template>
  <div class="ribbon" role="toolbar" aria-label="表格工具">
    <div class="ribbon-group">
      <button title="撤销" :disabled="!past.length" @click="history()"><Undo2 /></button>
      <button title="重做" :disabled="!future.length" @click="history(true)"><Redo2 /></button>
    </div>
    <div class="ribbon-group">
      <select aria-label="数字格式" :value="cell?.number || ''" @change="format({ number:input($event) })">
        <option v-for="[code,name] in formats" :key="name" :value="code">{{ name }}</option>
      </select>
      <select aria-label="字号" :value="cell?.size || 11" @change="format({ size:Number(input($event)) })">
        <option v-for="n of [8,9,10,11,12,14,16,18,20,24,28,32]" :key="n">{{ n }}</option>
      </select>
      <button v-for="[prop,label,icon] in styles" :key="prop" :title="label" :aria-pressed="!!cell?.[prop]" @click="toggle(prop)"><component :is="icon" /></button>
      <label class="color" title="文字颜色" :style="{'--swatch':cell?.color || '#333333'}"><Type /><input type="color" aria-label="文字颜色" :value="cell?.color || '#333333'" @change="format({color:input($event)})" /></label>
      <label class="color" title="填充颜色" :style="{'--swatch':cell?.fill || '#a7e7ca'}"><PaintBucket /><input type="color" aria-label="填充颜色" :value="cell?.fill || '#a7e7ca'" @change="format({fill:input($event)})" /></label>
      <button title="清除格式" @click="resetFormat"><Eraser /></button>
    </div>
    <div class="ribbon-group">
      <button v-for="[a,name,icon] of aligns" :key="name" :title="name" :aria-pressed="cell?.align === a" @click="format({align:a})"><component :is="icon" /></button>
      <button title="合并或拆分单元格" :aria-pressed="tab.merges.some(r=>intersects(r,area))" @click="apply(s=>toggleMerge(s,area))"><Merge />合并</button>
    </div>
    <div class="ribbon-group">
      <button title="自动求和" @click="sum"><Sigma />求和</button>
      <button title="向下填充 (Ctrl+D)" @click="fillDown"><ChevronDown /></button>
      <button title="升序" @click="apply(s=>sortRows(s,area,origin.col,calc,1))"><ArrowDownAZ /></button>
      <button title="降序" @click="apply(s=>sortRows(s,area,origin.col,calc,-1))"><ArrowUpAZ /></button>
      <button title="筛选当前列" :aria-pressed="!!column" @click="toggleFilter"><Filter /></button>
      <button title="查找" @click="find"><Search /></button>
    </div>
    <div class="ribbon-group">
      <button title="插入行" @click="structure('row',1)"><Rows3 />插行</button>
      <button title="插入列" @click="structure('col',1)"><Columns3 />插列</button>
      <button @click="structure('row',-1)">删行</button>
      <button @click="structure('col',-1)">删列</button>
      <button :aria-pressed="!!tab.freeze" @click="apply(s=>s.freeze = !s.freeze)">冻结首行</button>
    </div>
  </div>
  <div v-if="column || finding" class="ribbon filter-bar">
    <template v-if="column">
      <b>{{ letters(column) }} 列</b>
      <input v-model="filter" placeholder="筛选包含的内容" @keydown.esc="toggleFilter" />保留首行
      <button title="关闭筛选" @click="toggleFilter"><X /></button>
    </template>
    <template v-if="finding">
      <input ref="searchBox" v-model="search" placeholder="查找当前工作表" @keydown.enter="searchNext" @keydown.esc="finding=false" />
      <button @click="searchNext">查找下一处</button>
      <button title="关闭查找" @click="finding=false"><X /></button>
    </template>
  </div>
  <div class="formula-bar">
    <input aria-label="名称框" :value="rangeName" @keydown.enter="jump" @blur="($event.target as HTMLInputElement).value=rangeName" />
    <em>fx</em>
    <input aria-label="编辑栏" :value="editing ? buffer : cell?.raw" @focus="edit('bar')" @input="buffer=input($event)"
      @keydown="editKey" @blur="commit" />
  </div>
  <div ref="grid" class="cell-grid" role="grid" :aria-label="tab.name" :aria-rowcount="tab.rows" :aria-colcount="tab.cols"
    tabindex="0" @focus.self="receiver?.focus({ preventScroll:true })" :style="{zoom:zoom/100}" @keydown="keys" @copy="copy($event)" @cut="copy($event,true)" @paste="paste">
    <div class="surface" :style="{width:widths.at(-1)+'px',height:header+allRows.length*rowHeight+'px'}">
      <input ref="receiver" class="grid-receiver" tabindex="-1" :aria-label="'输入到 ' + key" autocomplete="off"
        :style="{left:widths[origin.col]+'px',top:rowStyle(origin.row).top}" @input="receive" />
      <div class="grid-head" role="row">
        <button class="corner" title="选择数据区域" @click="select({row:1,col:1}); tail=used(tab)">◢</button>
        <button v-for="col of columns" :key="col" role="columnheader" :class="{lit:col>=area.left && col<=area.right}"
          :style="geometry(col)" @click="select({row:1,col}); tail={row:tab.rows,col}">
          {{ letters(col) }}
          <span class="grip" title="拖动调整列宽" @mousedown.stop.prevent="resizing={col,x:$event.clientX,width:tab.widths[col] ?? 108}" @click.stop></span>
        </button>
      </div>
      <div v-for="row of visibleRows" :key="row" class="grid-row" :class="{frozen:tab.freeze && row===1}" role="row" :style="rowStyle(row)">
        <button role="rowheader" :class="{lit:row>=area.top && row<=area.bottom}" @click="select({row,col:1}); tail={row,col:tab.cols}">{{ row }}</button>
        <div v-for="c of rowCells(row)" :key="c.label" role="gridcell" :data-cell="c.label" :aria-label="c.label"
          :aria-selected="contains(area,c.p)" :style="c.style"
          :class="{active:c.label===key, numeric:c.numeric, merged:c.merged, invalid:c.text.startsWith('#')}"
          @mousedown="down($event,c.p)" @mouseenter="picking && (tail=c.p)" @dblclick="edit('cell')">
          <input v-if="editing==='cell' && c.label===key" :ref="el=>entry=el as HTMLInputElement"
            aria-label="单元格输入" v-model="buffer" @blur="commit" @keydown="editKey" @mousedown.stop />
          <span v-else>{{ c.text }}</span>
        </div>
      </div>
    </div>
  </div>
  <div class="sheet-bar">
    <button class="icon-btn" title="添加工作表" @click="addSheet"><Plus /></button>
    <div class="sheet-list">
      <GlassTrack aria-label="工作表">
        <button v-for="(s,i) in book.sheets" :key="s.name" :aria-pressed="i===book.active" @click="changeSheet(i)" @dblclick="newName=s.name;renaming=true">{{ s.name }}</button>
      </GlassTrack>
    </div>
    <button class="icon-btn" title="重命名工作表" @click="newName=tab.name; renaming=true"><Pencil /></button>
    <button class="icon-btn" title="删除工作表" :disabled="book.sheets.length<=1" @click="remove"><Trash2 /></button>
    <span class="grow"></span>
    <button class="expand" :disabled="tab.rows>=maxRows" @click="apply(s=>s.rows=Math.min(maxRows,s.rows+100))">+ 100 行</button>
    <button class="expand" :disabled="tab.cols>=maxCols" @click="apply(s=>s.cols=Math.min(maxCols,s.cols+10))">+ 10 列</button>
  </div>
  <footer class="office-status">
    <span>{{ summary }}</span><span class="grow"></span><button @click="zoom=100">{{ zoom }}%</button>
    <input v-model.number="zoom" aria-label="缩放" type="range" min="60" max="160" step="5"/>
  </footer>
  <DeskDialog v-if="renaming" title="重命名工作表" submit="确定" @close="renaming=false" @submit="rename">
    <input v-model="newName" maxlength="31" aria-label="工作表名称" autofocus required />
  </DeskDialog>
  <table v-if="printing" class="paper-table">
    <tr v-for="{row,cells} in printRows" :key="row">
      <td v-for="{id,span} in cells" :key="id" :colspan="span?.colspan" :rowspan="span?.rowspan"
        :style="formatStyle(tab.cells[id])">{{ calc.display(id) }}</td>
    </tr>
  </table>
</template>
