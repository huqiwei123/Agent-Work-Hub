<script setup lang="ts">
import { onWidget } from '../../packages/sdk/widget'
import { computed, nextTick, ref } from 'vue'
import {
  ArrowUpRight, Check, ChevronDown, Circle, Copy, Diamond, Download, Eraser, FileJson, FolderOpen,
  Frame, Grip, Hand, ImagePlus, Keyboard, LayoutTemplate, Magnet, Map, Maximize, Minus, MousePointer2,
  Pencil, PenLine, Plus, Redo2, Slash, Square, StickyNote, Trash2, Type, Undo2, Upload,
} from 'lucide-vue-next'
import { confirmAction, copyOf, fail, pickFiles, readText, shortDate } from '../../packages/sdk/desk'
import { imageTypes, unpackImage } from '../../packages/sdk/images'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import ShapeView from './ShapeView.vue'
import Inspector from './Inspector.vue'
import { useCanvas } from './useCanvas'
import { exportBoard } from './export'
import { end, newBoard, readBoard, uuid, wire, type Board, type Boards } from './scene'

const { data } = defineProps<{ data: Boards }>()
const {
  board, surface, tool, ids, zoom, hand, down, mark, guides, target, edit, field, undoStack, redoStack,
  items, selection, frame, shift, transform, viewport, minimap, editStyle, changeZoom, fit, wheel,
  undo, change, group, erase, duplicateSelection, layer, align, finishText, editText, doubleClick,
  start, move, cancel, finish, addImages, drop, choose, navigateMap, restore, camera,
} = useCanvas(data)
const tools = [
  ['select', MousePointer2, '选择', 'V'], ['pan', Hand, '平移', 'H'], ['sticky', StickyNote, '便签', 'N'],
  ['text', Type, '文本', 'T'], ['rect', Square, '矩形', 'R'], ['ellipse', Circle, '椭圆', 'O'],
  ['diamond', Diamond, '菱形', 'D'], ['arrow', ArrowUpRight, '箭头', 'A'], ['line', Slash, '直线', 'L'],
  ['pen', PenLine, '画笔', 'P'], ['erase', Eraser, '橡皮擦', 'E'],
] as const
const templates = ['空白画布', '思维导图', '头脑风暴', '流程图', '项目复盘']
const previews = templates.map(t => newBoard(t, t).elements.filter(e => !wire(e)))
const shortcuts = [
  ['平移画布', '空格 + 拖动'], ['缩放', '滚轮或捏合'], ['适合窗口 / 实际大小', '0 / 1'],
  ['临时关闭吸附', 'Alt + 拖动'], ['适合选区', '2'], ['框选 / 多选', '拖动 / Shift + 点击'], ['编辑文字', '双击 / Enter'],
  ['复制副本', 'Ctrl / ⌘ + D'], ['组合与拆分', 'Ctrl / ⌘ + G'], ['撤销 / 重做', 'Ctrl / ⌘ + Z / ⇧ Z'],
]
const modal = ref('')
const title = ref('')
const preset = ref('空白画布')
const mapShown = ref(false)
const drawing = ref<SVGGElement>()
const exporting = ref(false)
const oneWire = computed(() => selection.value.length === 1 && wire(selection.value[0]))
const grid = computed(() => 24 * zoom.value * (zoom.value < .45 ? 4 : 1))
const handles = computed(() => {
  if (oneWire.value) {
    const el = selection.value[0]
    return [{ name: 'start', x: el.x, y: el.y }, { name: 'end', ...end(el) }]
  }
  const b = frame.value
  return ['nw', 'ne', 'sw', 'se'].map(name => ({
    name, x: name.includes('w') ? b.x : b.x + b.w, y: name.includes('n') ? b.y : b.y + b.h,
  }))
})
function openBoard(next: Board, autoFit = false) {
  camera()
  data.current = next.id
  restore()
  modal.value = ''
  if (autoFit) nextTick(() => fit())
}
function create(template = '空白画布') {
  preset.value = template
  title.value = template === '空白画布' ? '白板 ' + (data.boards.length + 1) : template
  modal.value = '新建白板'
}
function saveBoard() {
  const name = title.value.trim()
  if (!name) return
  if (modal.value === '重命名') {
    board.value.name = name
    modal.value = ''
  } else {
    const b = newBoard(name, preset.value)
    data.boards.push(b)
    openBoard(b, !!b.elements.length)
  }
}
function clone(b: Board) {
  const next = { ...copyOf(b), id: uuid(), name: b.name + ' 副本', updated: Date.now() }
  data.boards.push(next)
  openBoard(next)
}
async function remove(b: Board) {
  if (!await confirmAction('删除「' + b.name + '」？', '白板和其中的元素将无法恢复。')) return
  if (b.id === board.value.id) {
    if (data.boards.length === 1) data.boards.push(newBoard('我的白板'))
    openBoard(data.boards.find(o => o.id !== b.id)!)
  }
  data.boards = data.boards.filter(o => o.id !== b.id)
}
async function importBoard() {
  const [file] = await pickFiles('.json')
  if (!file) return
  try {
    const b = readBoard(await readText(file, 96))
    for (const item of b.elements) if (item.kind === 'image' && item.src) item.src = await unpackImage(item.src)
    data.boards.push(b)
    openBoard(b, true)
  } catch (e) { fail(e) }
}
async function output(type: 'png' | 'svg' | 'json') {
  exporting.value = true
  try {
    await exportBoard(board.value, drawing.value!, type)
    modal.value = ''
  } catch (e) { fail(e) } finally { exporting.value = false }
}
onWidget(({ action, id }) => {
  if (action === 'board' && id !== board.value.id) {
    const target = data.boards.find(b => b.id === id)
    if (target) {
      finishText()
      openBoard(target)
    }
  }
  if (action === 'new') create()
  if (action === 'map') create('思维导图')
  if (action === 'boards') modal.value = '我的白板'
})
</script>

<template>
  <main class="board" :class="{ drawing: tool !== 'select', panning: hand || tool === 'pan', down }">
    <svg ref="surface" class="canvas" aria-label="白板画布" tabindex="0"
      @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel"
      @dblclick="doubleClick" @wheel.prevent="wheel" @dragover.prevent @drop.prevent="drop" @contextmenu.prevent>
      <defs>
        <pattern id="dots" patternUnits="userSpaceOnUse" :x="shift.x - 1.5" :y="shift.y - 1.5" :width="grid" :height="grid">
          <circle cx="1.5" cy="1.5" r="1.05" fill="var(--grid)" />
        </pattern>
      </defs>
      <rect v-if="data.grid" width="100%" height="100%" fill="url(#dots)" />
      <g ref="drawing" :transform="transform">
        <ShapeView v-for="e in items" :key="e.id" :el="e" :editing="edit?.id === e.id" />
      </g>
      <g :transform="transform" stroke="var(--blue)" fill="none" :stroke-width="1.4 / zoom" pointer-events="none">
        <rect v-if="mark" :x="mark.x" :y="mark.y" :width="mark.w" :height="mark.h" fill="var(--tint)" />
        <line v-for="(line, i) in guides" :key="i" v-bind="line" stroke="#f06292" :stroke-width="1 / zoom" />
        <rect v-if="target" :x="target.x - 5" :y="target.y - 5" :width="target.w + 10" :height="target.h + 10"
          rx="12" :stroke-width="3 / zoom" />
        <g v-if="selection.length && !edit">
          <rect v-if="!oneWire" :x="frame.x - 3 / zoom" :y="frame.y - 3 / zoom"
            :width="frame.w + 6 / zoom" :height="frame.h + 6 / zoom" :stroke-dasharray="selection.some(i => i.locked) ? '5 4' : undefined" />
          <line v-else :x1="selection[0].x" :y1="selection[0].y" :x2="end(selection[0]).x" :y2="end(selection[0]).y" />
          <template v-if="!selection.some(e => e.locked)">
            <rect v-for="h in handles" :key="h.name" :data-handle="h.name" :x="h.x - 5 / zoom" :y="h.y - 5 / zoom"
              :width="10 / zoom" :height="10 / zoom" :rx="3 / zoom" pointer-events="all" fill="var(--paper)"
              :style="{ cursor: oneWire ? 'crosshair' : h.name + '-resize' }" />
          </template>
        </g>
      </g>
    </svg>
    <textarea v-if="edit" ref="field" v-model="edit.text" maxlength="12000" class="board-input" :style="editStyle" aria-label="白板文字"
      @keydown.esc.stop.prevent="finishText(true)" @keydown.ctrl.enter.prevent="finishText()" @keydown.meta.enter.prevent="finishText()" @blur="finishText()" />
    <div class="upper line">
      <div class="floating line title">
        <button class="line board-select" title="管理白板" @click="modal = '我的白板'"><FolderOpen /><b class="cut">{{ board.name }}</b><ChevronDown /></button>
        <button class="icon-btn" title="重命名" @click="title = board.name; modal = '重命名'"><Pencil /></button>
      </div>
      <div class="floating line tight">
        <button class="icon-btn" title="撤销" :disabled="!undoStack.length" @click="undo()"><Undo2 /></button>
        <button class="icon-btn" title="重做" :disabled="!redoStack.length" @click="undo(true)"><Redo2 /></button>
      </div>
      <span class="grow" />
      <div class="floating line tight">
        <button class="icon-btn" title="新建白板" @click="create()"><Plus /></button>
        <button class="icon-btn" title="白板模板" @click="create('思维导图')"><LayoutTemplate /></button>
        <button class="action solid" title="导出白板" @click="modal = '导出白板'"><Download /><span class="optional-text">导出</span></button>
      </div>
    </div>
    <div class="floating toolbelt scroll" role="toolbar" aria-label="绘图工具">
      <button v-for="[name, icon, label, k] in tools" :key="name" class="icon-btn" :aria-label="label"
        :aria-pressed="tool === name" :title="label + ' (' + k + ')'" @click="choose(name)">
        <component :is="icon" /><small>{{ k }}</small>
      </button>
      <button class="icon-btn" title="插入图片" @click="pickFiles(imageTypes, true).then(files => addImages(files))"><ImagePlus /></button>
    </div>
    <div v-if="!items.length && !down && tool === 'select'" class="hint stack">
      <div class="sketch" aria-hidden="true"><StickyNote /><ArrowUpRight /><Square /></div>
      <h2>从一张便签开始</h2>
      <p>双击空白处输入文字，按住空格拖动画布</p>
      <div class="line wrap">
        <button class="action" @click="choose('sticky')"><StickyNote />便签</button>
        <button class="action" @click="create('思维导图')"><LayoutTemplate />使用模板</button>
      </div>
    </div>
    <Inspector v-if="selection.length && !edit && !down" class="inspector" :nodes="selection" @change="change"
      @remove="erase" @group="group" @align="align" @duplicate="duplicateSelection" @layer="layer" @edit="editText" @close="ids = []" />
    <div class="floating line bottom-left tight">
      <button class="icon-btn" title="网格" :aria-pressed="data.grid" @click="data.grid = !data.grid"><Grip /></button>
      <button class="icon-btn" title="智能对齐与网格吸附" :aria-pressed="data.snap" @click="data.snap = !data.snap"><Magnet /></button>
      <button class="icon-btn" title="快捷键" @click="modal = '快捷键'"><Keyboard /></button>
    </div>
    <div class="floating line bottom-right tight">
      <button class="icon-btn" title="小地图" :aria-pressed="mapShown" @click="mapShown = !mapShown"><Map /></button>
      <GlassTrack actions class="toggle-set">
        <button class="icon-btn" title="缩小" @click="changeZoom(zoom / 1.2)"><Minus /></button>
        <button class="num" title="实际大小 (1)" @click="changeZoom(1)">{{ Math.round(zoom * 100) }}%</button>
        <button class="icon-btn" title="放大" @click="changeZoom(zoom * 1.2)"><Plus /></button>
      </GlassTrack>
      <button class="icon-btn" title="适合窗口 (0)" @click="fit()"><Maximize /></button>
    </div>
    <svg v-if="mapShown" class="floating minimap" :viewBox="minimap" @click="navigateMap">
      <rect v-for="e in items.filter(i => !wire(i))" :key="e.id" :x="e.x" :y="e.y" :width="e.w" :height="e.h"
        :fill="e.fill !== 'none' ? e.fill : 'var(--muted)'" stroke="var(--muted)" />
      <rect :x="viewport.x" :y="viewport.y" :width="viewport.w" :height="viewport.h" fill="var(--tint)" stroke="var(--blue)" vector-effect="non-scaling-stroke" />
    </svg>
  </main>
  <DeskDialog v-if="modal === '我的白板'" :title="modal" :width="570" @close="modal = ''">
    <div v-for="b in data.boards" :key="b.id" class="line board-row">
      <button class="line grow" type="button" @click="openBoard(b)">
        <Frame /><b class="cut">{{ b.name }}</b><Check v-if="b.id === data.current" class="accent" />
        <span class="grow" /><small class="subtle">{{ b.elements.length }} 个元素 · {{ shortDate(b.updated) }}</small>
      </button>
      <button type="button" class="icon-btn" title="复制白板" @click="clone(b)"><Copy /></button>
      <button type="button" class="icon-btn" title="删除白板" @click="remove(b)"><Trash2 /></button>
    </div>
    <template #footer>
      <button type="button" class="action" @click="importBoard"><Upload />导入白板</button><span class="grow" />
      <button type="button" class="action solid" @click="create()"><Plus />新建白板</button>
    </template>
  </DeskDialog>
  <DeskDialog v-if="modal === '重命名' || modal === '新建白板'" :title="modal" :submit="modal === '重命名' ? '保存' : '创建'"
    :disabled="!title.trim()" @close="modal = ''" @submit="saveBoard">
    <input v-model="title" aria-label="白板名称" required maxlength="80" autofocus />
    <div v-if="modal === '新建白板'" class="presets">
      <button v-for="(t, i) in templates" :key="t" type="button" class="tile" :aria-pressed="preset === t"
        @click="if (templates.includes(title) || title.startsWith('白板 ')) title = t; preset = t">
        <svg viewBox="-540 -215 1080 430">
          <rect v-for="e in previews[i]" :key="e.id" :x="e.x" :y="e.y" :width="e.w" :height="e.h"
            :rx="i === 1 ? 32 : 4" :fill="e.fill" stroke="#78849c" stroke-width="6" />
          <path v-if="i === 0" d="M-85 0H85 M0 -85V85" stroke="#78849c" stroke-width="14" />
        </svg>{{ t }}
      </button>
    </div>
  </DeskDialog>
  <DeskDialog v-if="modal === '导出白板'" :title="modal" @close="modal = ''">
    <button v-for="fmt in (['png', 'svg', 'json'] as const)" :key="fmt" type="button" class="rail-link"
      :disabled="exporting" @click="output(fmt)">
      <FileJson v-if="fmt === 'json'" /><Download v-else />{{ fmt.toUpperCase() }}
      <small>{{ fmt === 'json' ? '可继续编辑，包含图片' : fmt === 'svg' ? '矢量图' : '高清图片' }}</small>
    </button>
  </DeskDialog>
  <DeskDialog v-if="modal === '快捷键'" :title="modal" @close="modal = ''">
    <div v-for="[label, k] in shortcuts" :key="label" class="line">{{ label }}<span class="grow" /><kbd>{{ k }}</kbd></div>
  </DeskDialog>
</template>

<style scoped src="./board.css"></style>
