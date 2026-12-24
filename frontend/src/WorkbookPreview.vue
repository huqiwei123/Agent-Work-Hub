<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, type CSSProperties } from 'vue'
import ExcelJS, { type Cell, type Worksheet } from 'exceljs'
import { format } from 'ssf'
import GlassTrack from '../../packages/ui/GlassTrack.vue'

const props = defineProps<{ bytes: Uint8Array; scale: number }>()
const emit = defineEmits<{ ready: []; error: [] }>()
const sheets = shallowRef<Worksheet[]>([])
const active = ref(0)
const first = ref(1)
const sheet = computed(() => sheets.value[active.value])
const columns = computed(() => {
  const ws = sheet.value
  return Array.from({ length: Math.max(1, ws.columnCount) }, (_, i) => ws.getColumn(i + 1)).filter(c => !c.hidden)
})
// Bound the number of DOM cells even on long or very sparse sheets.
const batch = computed(() => Math.max(1, Math.floor(20000 / Math.max(1, columns.value.length))))
const last = computed(() => Math.min(sheet.value.rowCount, first.value + batch.value - 1))

onMounted(async () => {
  try {
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(props.bytes.slice().buffer, { ignoreNodes: ['dataValidations'] })
    sheets.value = book.worksheets.filter(s => s.state === 'visible')
    if (!sheets.value.length) return emit('error')
    emit('ready')
  } catch {
    emit('error')
  }
})

function color(argb?: string) {
  if (argb && /^[a-f\d]{8}$/i.test(argb)) return '#' + argb.slice(2)
}

function contents(cell: Cell) {
  const { font, fill, alignment, border, numFmt } = cell
  // Use cached formula results only. Never evaluate workbook expressions or links.
  const value = cell.result ?? cell.value
  const number = value instanceof Date ? value.getTime() / 86400000 + 25569 : value
  let text = cell.text || (cell.result != null ? String(cell.result) : cell.formula ? '=' + cell.formula : '')
  if (typeof number === 'number' && numFmt) {
    try {
      text = format(numFmt, number)
    } catch { /* Unsupported custom formats retain the cell's text. */ }
  }
  const align = alignment?.horizontal
  const style: CSSProperties = {
    backgroundColor: fill?.type === 'pattern' ? color(fill.fgColor?.argb) : undefined,
    fontWeight: font?.bold ? 'bold' : undefined,
    fontStyle: font?.italic ? 'italic' : undefined,
    textDecoration: font?.underline ? 'underline' : font?.strike ? 'line-through' : undefined,
    color: color(font?.color?.argb),
    fontFamily: font?.name,
    fontSize: font?.size ? font.size + 'pt' : undefined,
    textAlign: align === 'centerContinuous' ? 'center' : align === 'distributed' ? 'justify'
      : align && align !== 'fill' ? align : typeof number === 'number' ? 'right' : 'left',
    verticalAlign: alignment?.vertical === 'middle' ? 'middle' : alignment?.vertical,
    whiteSpace: alignment?.wrapText ? 'pre-wrap' : 'pre',
  }
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const edge = border?.[side]
    if (edge?.style) Object.assign(style, { ['border-' + side]: '1px solid ' + (color(edge.color?.argb) ?? '#444') })
  }
  return { text, style }
}

const rows = computed(() => {
  const merged = new Map<Cell, { row: number; col: number; rowspan: number; colspan: number }>()
  const result = []
  for (let i = first.value; i <= last.value; i++) {
    const row = sheet.value.findRow(i)
    if (row?.hidden) continue
    const cells = []
    for (const column of columns.value) {
      const cell = row?.findCell(column.number)?.master
      const span = cell && merged.get(cell)
      if (span) {
        if (span.row === i) span.colspan++
        if (span.col === column.number) span.rowspan++
        continue
      }
      const item = { row: i, col: column.number, rowspan: 1, colspan: 1, ...cell && contents(cell) }
      if (cell?.isMerged) merged.set(cell, item)
      cells.push(item)
    }
    result.push({ index: i, height: row?.height, cells })
  }
  return result
})
</script>

<template>
  <template v-if="sheet">
    <div class="grid" :key="active + '-' + first">
      <table :aria-label="sheet.name" :style="{ zoom: scale }">
        <thead><tr>
          <th></th>
          <th v-for="c in columns" :key="c.number" :style="{ width: (c.width ? c.width * 7 + 6 : 105) + 'px' }">{{ c.letter }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="row in rows" :key="row.index" :style="{ height: row.height ? row.height + 'pt' : undefined }">
            <th>{{ row.index }}</th>
            <td v-for="cell in row.cells" :key="cell.col" :rowspan="cell.rowspan" :colspan="cell.colspan"
              :style="cell.style" :title="cell.text">{{ cell.text }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="r tabs">
      <GlassTrack class="scroll" aria-label="工作表">
        <button v-for="(tab, i) in sheets" :key="tab.id" :aria-pressed="i === active"
          @click="active = i; first = 1">{{ tab.name }}</button>
      </GlassTrack>
      <GlassTrack v-if="sheet.rowCount > batch" actions aria-label="行范围">
        <button :disabled="first === 1" @click="first -= batch">上页</button>
        <span>{{ first }}–{{ last }}</span>
        <button :disabled="last === sheet.rowCount" @click="first += batch">下页</button>
      </GlassTrack>
    </div>
  </template>
</template>

<style scoped>
.grid {
  flex: 1;
  overflow: auto;
  background: white;
  color: #181818;
  user-select: text;
}
table {
  table-layout: fixed;
  width: 1px;
  border-spacing: 0;
  font: 11pt Calibri, sans-serif;
}
th, td {
  overflow: hidden;
  border: solid #dce1e5;
  border-width: 0 1px 1px 0;
  padding: 2px 5px;
  height: 24px;
  vertical-align: bottom;
}
th {
  position: sticky;
  background: #f2f5f7;
  color: #586475;
  font: 12px system-ui;
  vertical-align: middle;
}
thead th { top: 0; z-index: 1 }
th:first-child { left: 0; width: 52px }
thead th:first-child { z-index: 2 }
.tabs {
  background: var(--bar);
  padding: 4px;
  justify-content: space-between;
  font-size: 13px;
  white-space: nowrap;
}
.tabs .scroll { overflow: auto; min-width: 0 }
.tabs button { padding: 6px 12px }
.tabs [aria-pressed='true'] { color: var(--blue); font-weight: 600 }
</style>
