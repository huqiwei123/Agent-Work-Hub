<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowDownToLine, Braces, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CirclePlus,
  Download, FileText, FolderOpen, GitBranch, ListTree, Maximize, Minimize, Minus, Network, Paintbrush,
  Plus, Redo2, Scan, Smile, Sparkles, SquareDashed, Spline, StickyNote, Undo2, Upload, X,
} from 'lucide-vue-next'
import { copyOf, editingText, fail, notify } from '../../packages/sdk/desk'
import { useAssistantPage } from '../../packages/sdk/assistantPage'
import { canvasBlob } from '../../packages/sdk/images'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import Drawing from '../../packages/mindmap/Drawing.vue'
import Inspector from './Inspector.vue'
import { moveTopic, rowsOf } from './map'
import { topic, type Sheet, type Topic } from '../../packages/mindmap/map'
import { layout } from '../../packages/mindmap/layout'
import { exportXmind } from './file'

const { sheet, sheets } = defineProps<{ sheet: Sheet; sheets: Sheet[] }>()
const emit = defineEmits<{ manage: []; create: []; import: []; open: [sheet: Sheet]; rename: [sheet: Sheet] }>()
const drawing = computed(() => layout(sheet))
const rows = computed(() => rowsOf(sheet.root))
const selected = ref(sheet.root.children.length ? '' : sheet.root.id)
const current = computed(() => rows.value.find(r => r.item.id === selected.value) ?? rows.value[0])
const item = computed(() => current.value.item)
const panel = ref('')
const outline = ref(false)
useAssistantPage(() => ({
  view: outline.value ? '导图大纲' : '导图工作表', title: sheet.name,
  selection: selected.value ? item.value.text.slice(0, 300) : undefined,
}))
const zen = ref(false)
const modal = ref('')
const connecting = ref(false)
const linkTo = ref('')
const label = ref('')
const stage = ref<HTMLElement>()
const zoom = ref(1), x = ref(0), y = ref(0)
const editing = ref(''), field = ref('')
let pending = false
const target = ref('')
const dropPosition = ref<'before' | 'after' | 'child'>('child')
const dragging = ref(false)
const history = shallowRef<Sheet[]>([]), future = shallowRef<Sheet[]>([])

function record(snapshot = copyOf(sheet)) {
  history.value = [...history.value.slice(-59), snapshot]
  future.value = []
}
function travel(redo = false) {
  const [src, dest] = redo ? [future, history] : [history, future]
  if (!src.value.length) return
  dest.value = [...dest.value, copyOf(sheet)]
  Object.assign(sheet, src.value.at(-1))
  src.value = src.value.slice(0, -1)
  if (!drawing.value.boxes.some(b => b.item.id === selected.value)) selected.value = ''
  connecting.value = false
  fit()
}
function change(patch: Partial<Topic>) {
  record()
  Object.assign(item.value, patch)
  if (automatic) fit()
}
function format(patch: Partial<Sheet>) {
  record()
  Object.assign(sheet, patch)
  fit()
}
let automatic = true
function fit() {
  const el = stage.value
  if (!el?.clientWidth) return
  const { w, h } = drawing.value
  zoom.value = Math.min(1.18, (el.clientWidth-30)/w, (el.clientHeight-24)/h)
  x.value = (el.clientWidth-w*zoom.value)/2
  y.value = (el.clientHeight-h*zoom.value)/2
  automatic = true
}
function scale(value: number, cx = stage.value!.clientWidth/2, cy = stage.value!.clientHeight/2) {
  automatic = false
  const z = Math.min(4, Math.max(.02, value))
  x.value = cx + (x.value-cx)*z/zoom.value
  y.value = cy + (y.value-cy)*z/zoom.value
  zoom.value = z
}
function wheel(e: WheelEvent) {
  const el = stage.value!.getBoundingClientRect()
  if (e.ctrlKey || e.metaKey || !e.deltaX && Math.abs(e.deltaY) >= 45)
    scale(zoom.value * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), e.clientX-el.x, e.clientY-el.y)
  else {
    automatic = false
    x.value -= e.deltaX
    y.value -= e.deltaY
  }
}
const bounds = computed(() => {
  const { boxes, pad } = drawing.value
  const b = boxes.find(b => b.item.id === item.value.id) ?? boxes[0]
  return { left: x.value+(b.x+pad+b.w/2)*zoom.value, top: y.value+(b.y+pad+b.h/2)*zoom.value,
    width: Math.max(170, (b.w+8)*zoom.value), size: Math.max(14, b.font*zoom.value) }
})
function reveal() {
  if (outline.value) {
    nextTick(() => document.querySelector('.outline-row[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }))
    return
  }
  if (automatic) fit()
  const el = stage.value!
  if (editing.value && zoom.value < .5) scale(.8)
  const { left, top } = bounds.value
  if (left < 90 || top < 30 || left > el.clientWidth-90 || top > el.clientHeight-30) {
    x.value += el.clientWidth/2-left
    y.value += el.clientHeight/2-top
  }
}
function choose(t: Topic) {
  if (connecting.value) {
    connecting.value = false
    if (t !== item.value) {
      linkTo.value = t.id
      label.value = sheet.relations.find(l => l.from === item.value.id && l.to === t.id)?.label ?? '联系'
      modal.value = '添加联系'
    }
  } else selected.value = t.id
}
function edit(text = item.value.text) {
  connecting.value = false
  selected.value = item.value.id
  editing.value = item.value.id
  field.value = text
  reveal()
  nextTick(() => {
    const el = document.querySelector<HTMLInputElement>('.topic-editor')!
    el.focus()
    if (text === item.value.text) el.select()
  })
}
function commit() {
  editing.value = ''
  const text = field.value.trim()
  if (!text || text === item.value.text) return
  if (!pending) record()
  if (item.value === sheet.root && sheet.name === item.value.text) sheet.name = text.slice(0, 80)
  item.value.text = text
  if (automatic) fit()
}
function insert(child: boolean, before = false) {
  const parent = child ? item.value : current.value.parent ?? item.value
  if (current.value.depth >= 32 && child) return notify('最多支持 32 级分支。', true)
  record()
  parent.folded = false
  const next = topic(parent === sheet.root ? '分支主题' : '子主题')
  const index = parent === item.value ? parent.children.length : parent.children.indexOf(item.value) + (before ? 0 : 1)
  parent.children.splice(index, 0, next)
  selected.value = next.id
  pending = true
  edit()
}
function finish(cancel = false) {
  if (!editing.value) return
  if (!cancel) commit()
  else {
    editing.value = ''
    if (pending) travel()
  }
  pending = false
}
function remove() {
  const p = current.value.parent
  if (!p) return
  record()
  const ids = new Set(rowsOf(item.value).map(r => r.item.id))
  sheet.relations = sheet.relations.filter(r => !ids.has(r.from) && !ids.has(r.to))
  const i = p.children.indexOf(item.value)
  p.children.splice(i, 1)
  selected.value = (p.children[i] ?? p.children[i-1] ?? p).id
  reveal()
}
function move(parent: Topic, before?: Topic) {
  const snapshot = copyOf(sheet)
  if (!moveTopic(sheet, item.value, parent, before)) return
  record(snapshot)
  reveal()
}
function reorder(step: number) {
  const p = current.value.parent
  if (!p) return
  const i = p.children.indexOf(item.value)
  if (p.children[i+step]) move(p, p.children[step < 0 ? i-1 : i+2])
}
function fold(t: Topic) {
  if (!t.children.length) return
  selected.value = t.id
  change({ folded: !t.folded })
  reveal()
}
const folded = computed(() => rows.value.some(r => r.item.folded && r.item.children.length))
function foldAll() {
  record()
  const value = !folded.value
  for (const r of rows.value) if (r.item.children.length) r.item.folded = !!r.depth && value
  selected.value = ''
  fit()
}
function togglePanel(name: string) {
  panel.value = panel.value === name ? '' : name
  if (panel.value && panel.value !== '画布') selected.value = item.value.id
}
function annotate(name: string) {
  selected.value = item.value.id
  label.value = (name === '概要' ? item.value.summary : item.value.note) || ''
  modal.value = name
}
function saveAnnotation() {
  const text = label.value.trim()
  if (modal.value === '添加联系') {
    const from = item.value.id, to = linkTo.value
    const relations = sheet.relations.filter(link => !(link.from === from && link.to === to))
    if (text) relations.push({ from, to, label: text })
    format({ relations })
  } else change(modal.value === '概要' ? { summary: text } : { note: text })
  modal.value = ''
}
let pointer: { x: number; y: number; tx: number; ty: number; id: string } | undefined
function down(e: PointerEvent) {
  if (e.button > 1 || editingText(e.target)) return
  finish()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  const el = e.target as Element
  const id = el.closest<HTMLElement>('[data-topic]')?.dataset.topic ?? ''
  const t = rows.value.find(r => r.item.id === id)?.item
  if (t && e.button === 0) {
    if (el.closest('[data-fold]')) return fold(t)
    if (el.closest('[data-add]')) {
      e.preventDefault()
      return insert(true)
    }
    if (connecting.value) return choose(t)
    choose(t)
    if (el.closest('[data-note]')) return annotate('备注')
  } else {
    selected.value = ''
    connecting.value = false
  }
  pointer = { x: e.clientX, y: e.clientY, tx: x.value, ty: y.value, id: e.button ? '' : id }
}
function drag(e: PointerEvent) {
  if (!pointer) return
  const dx = e.clientX - pointer.x, dy = e.clientY - pointer.y
  if (!dragging.value && Math.hypot(dx,dy) < 5) return
  dragging.value = true
  if (!pointer.id) {
    automatic = false
    x.value = pointer.tx + dx
    y.value = pointer.ty + dy
  } else if (pointer.id !== sheet.root.id) {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGGElement>('[data-topic]')
    const id = el?.dataset.topic
    target.value = id && !rowsOf(item.value).some(r => r.item.id === id) ? id : ''
    dropPosition.value = 'child'
    if (el && target.value && id !== sheet.root.id) {
      const rect = el.getBoundingClientRect()
      const ratio = (e.clientY - rect.top)/rect.height
      if (ratio < .22) dropPosition.value = 'before'
      if (ratio > .78) dropPosition.value = 'after'
    }
  }
}
function up() {
  const dest = rows.value.find(r => r.item.id === target.value)
  if (dest && pointer) {
    if (dest.parent && dropPosition.value !== 'child') {
      const siblings = dest.parent.children
      move(dest.parent, dropPosition.value === 'before' ? dest.item : siblings[siblings.indexOf(dest.item)+1])
    } else move(dest.item)
  }
  pointer = undefined
  target.value = ''
  dragging.value = false
}
function key(e: KeyboardEvent) {
  if (e.isComposing || modal.value || document.querySelector('dialog[open]')) return
  if (editing.value) {
    if (['Enter', 'Escape', 'Tab'].includes(e.key)) {
      e.preventDefault()
      finish(e.key === 'Escape')
      if (e.key === 'Tab') insert(true)
    }
    return
  }
  if (editingText(e.target)) return
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (k === 'escape') {
    target.value = ''
    up()
    if (connecting.value) connecting.value = false
    else if (zen.value) zen.value = false
    else if (panel.value) panel.value = ''
    else selected.value = ''
  } else if (mod && ['z','y'].includes(k)) travel(k === 'y' || e.shiftKey)
  else if (mod && k === '0') fit()
  else if (mod && k === 'b') change(e.shiftKey ? { boundary: !item.value.boundary } : { bold: !item.value.bold })
  else if (mod && ['arrowup','arrowdown'].includes(k)) reorder(k === 'arrowup' ? -1 : 1)
  else if (mod || e.altKey || !selected.value) return
  else if (k === 'enter') insert(false, e.shiftKey)
  else if (k === 'tab') insert(true)
  else if (k === 'backspace' || k === 'delete') remove()
  else if (k === ' ' || k === 'f2') edit()
  else if (k === '/') fold(item.value)
  else if (k.startsWith('arrow')) {
    const visible = rowsOf(sheet.root, true)
    const index = visible.findIndex(r => r.item === item.value)
    const box = drawing.value.boxes.find(b => b.item === item.value)
    const left = !outline.value && box?.side === -1
    const back = k === 'arrowleft' ? !left : left
    const t = k === 'arrowup' ? visible[index-1]?.item : k === 'arrowdown' ? visible[index+1]?.item
      : !outline.value && item.value === sheet.root && sheet.structure === '思维导图'
        ? drawing.value.boxes.find(b => b.depth === 1 && b.side === (k === 'arrowleft' ? -1 : 1))?.item
        : back ? current.value.parent : !item.value.folded && item.value.children[0]
    if (t) { selected.value = t.id; reveal() }
    else if (!back && item.value.folded) fold(item.value)
  } else if (e.key.length === 1) edit(e.key)
  else return
  e.preventDefault()
}
function emitAssistant() {
  window.awh.request('assistant')
}
function doubleClick(e: MouseEvent) {
  const el = e.target as Element
  if (el.closest('[data-topic]') && !el.closest('[data-fold], [data-note], [data-add]')) edit()
}
const observer = new ResizeObserver(() => {
  fit()
  document.querySelector('.sheets [aria-pressed=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
})
onMounted(() => {
  observer.observe(stage.value!)
  window.addEventListener('pointermove', drag)
  window.addEventListener('pointerup', up)
  window.addEventListener('keydown', key)
})
onUnmounted(() => {
  observer.disconnect()
  window.removeEventListener('pointermove', drag)
  window.removeEventListener('pointerup', up)
  window.removeEventListener('keydown', key)
})
watch(outline, () => { connecting.value = false; nextTick(reveal) })
async function exportAs(name: string, content: string | Uint8Array) {
  const filename = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/^[. ]+/, '')
  if (await window.awh.exportFile(filename.slice(-104), content)) notify('已导出')
}
async function output(kind: string) {
  try {
    const name = sheet.name + '.' + kind
    if (kind === 'xmind') await exportAs(name, exportXmind(sheet))
    else if (kind === 'md') await exportAs(name, rows.value.map(({ item, depth }) =>
      (depth ? '  '.repeat(depth-1) + '- ' : '# ') + item.text + (item.note ? ' — ' + item.note.replaceAll('\n',' ') : '')).join('\n'))
    else {
      const svg = stage.value!.querySelector('svg')!.cloneNode(true) as SVGSVGElement
      svg.querySelectorAll('.controls, title').forEach(el => el.remove())
      svg.removeAttribute('style')
      const { w, h } = drawing.value
      svg.setAttribute('width', String(w))
      svg.setAttribute('height', String(h))
      svg.style.background = 'white'
      const source = new XMLSerializer().serializeToString(svg)
      if (kind === 'svg') await exportAs(name, source)
      else {
        const image = new Image()
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source)
        await image.decode()
        const canvas = document.createElement('canvas')
        const ratio = Math.min(2, 6144/Math.max(w,h))
        canvas.width = Math.ceil(w*ratio)
        canvas.height = Math.ceil(h*ratio)
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
        await exportAs(name, new Uint8Array(await (await canvasBlob(canvas)).arrayBuffer()))
      }
    }
    modal.value = ''
  } catch (e) { fail(e) }
}
</script>

<template>
  <main class="mind" :class="{ zen }">
    <header v-show="!zen" class="line bar">
      <div class="line files tight">
        <button class="icon-btn" title="我的导图" @click="emit('manage')"><FolderOpen /></button>
        <button class="icon-btn" title="新建导图" @click="emit('create')"><Plus /></button>
        <button class="icon-btn" title="导入 XMind" @click="emit('import')"><Upload /></button>
        <button class="icon-btn" title="导出导图" @click="modal = '导出导图'"><Download /></button>
        <i class="divider" />
        <GlassTrack actions>
          <button title="撤销" :disabled="!history.length" @click="travel()"><Undo2 /></button>
          <button title="重做" :disabled="!future.length" @click="travel(true)"><Redo2 /></button>
        </GlassTrack>
      </div>
      <div class="line mind-tools">
        <button title="主题 · Enter" @click="insert(false)"><CirclePlus /><span>主题</span></button>
        <button title="子主题 · Tab" @click="insert(true)"><GitBranch /><span>子主题</span></button>
        <i class="divider" />
        <button title="联系" :aria-pressed="connecting" @click="selected = item.id; connecting = !connecting"><Spline /><span>联系</span></button>
        <button title="外框" :aria-pressed="!!item.boundary" @click="change({ boundary: !item.boundary })"><SquareDashed /><span>外框</span></button>
        <button title="概要" :aria-pressed="!!item.summary" @click="annotate('概要')"><Braces /><span>概要</span></button>
        <button title="备注" :aria-pressed="!!item.note" @click="annotate('备注')"><StickyNote /><span>备注</span></button>
        <button title="标记" :aria-pressed="panel === '标记'" @click="togglePanel('标记')"><Smile /><span>标记</span></button>
      </div>
      <div class="line extras">
        <button class="action ai" data-assistant-entry title="打开 XMind 智能体" @click="emitAssistant"><Sparkles /><span>AI 绘图</span></button>
        <button class="tool" title="格式" :aria-pressed="!!panel" @click="panel = panel ? '' : selected ? '主题' : '画布'">
          <Paintbrush /><span>格式</span>
        </button>
      </div>
    </header>
    <div class="workspace">
      <div class="surface grow">
        <div v-show="!outline" class="stage" ref="stage" :class="{ dragging, connecting }" @wheel.prevent="wheel"
          @pointerdown="down" @dblclick="doubleClick" @contextmenu.prevent>
          <Drawing :drawing="drawing" :selected="selected" :target="target" :drop-position="dropPosition" :adding="!editing && !connecting && !dragging" active
            :style="{ width: drawing.w + 'px', height: drawing.h + 'px', transform: `translate(${x}px,${y}px) scale(${zoom})` }" />
          <input v-if="editing && !outline" v-model="field" class="topic-editor" aria-label="主题文字" maxlength="500"
            :style="{ left: 'clamp(95px,' + bounds.left + 'px,100% - 95px)', top: bounds.top + 'px', width: bounds.width + 'px', fontSize: bounds.size + 'px' }"
            @blur="finish()" @pointerdown.stop @dblclick.stop />
        </div>
        <div v-if="outline" class="outline scroll">
          <div v-for="r in rowsOf(sheet.root, true)" :key="r.item.id" class="outline-row line" :aria-pressed="selected === r.item.id"
            :style="{ paddingLeft: 10 + r.depth*26 + 'px' }" @click="choose(r.item)" @dblclick="edit()">
            <button class="icon-btn small" :disabled="!r.item.children.length" :title="r.item.folded ? '展开' : '折叠'" @click.stop="fold(r.item)">
              <component :is="r.item.children.length ? r.item.folded ? ChevronRight : ChevronDown : Minus" />
            </button>
            <input v-if="editing === r.item.id" v-model="field" class="topic-editor grow" aria-label="主题文字" maxlength="500" @blur="finish()" />
            <div v-else class="grow" :class="{ strong: r.depth < 2 || r.item.bold }">
              {{ r.item.marker }} {{ r.item.text }}
              <small v-if="r.item.note" class="subtle">{{ r.item.note }}</small>
            </div>
            <button class="icon-btn small" title="添加子主题" @click.stop="selected = r.item.id; insert(true)"><Plus /></button>
          </div>
        </div>
        <div v-if="connecting" class="connect-hint line tile">
          点击另一个主题建立联系<button class="icon-btn small" title="取消联系" @click="connecting = false"><X /></button>
        </div>
        <button v-if="zen" class="icon-btn leave" title="退出专注模式" @click="zen = false"><Minimize /></button>
      </div>
      <Inspector v-if="panel && !zen" v-model="panel" :sheet="sheet" :item="item" @format="format" @change="change" @move="reorder" @remove="remove" />
    </div>
    <footer v-show="!zen" class="line statusbar">
      <button class="icon-btn small" title="添加工作表" @click="emit('create')"><Plus /></button>
      <GlassTrack class="sheets">
        <button v-for="s in sheets" :key="s.id" :aria-pressed="s === sheet" class="cut" :title="s.name"
          @click="emit('open', s)" @dblclick="emit('rename', s)">{{ s.name }}</button>
      </GlassTrack>
      <button class="icon-btn small" title="管理工作表" @click="emit('manage')"><ChevronDown /></button>
      <span class="grow" />
      <small class="subtle total">{{ rows.length }} 个主题</small>
      <button class="structure-name line" title="切换结构" :aria-pressed="panel === '画布'" @click="togglePanel('画布')">
        <Network /><span>{{ sheet.structure }}</span>
      </button>
      <GlassTrack class="toggle-set modes">
        <button class="icon-btn small" title="思维导图视图" :aria-pressed="!outline" @click="outline = false"><GitBranch /></button>
        <button class="icon-btn small" title="大纲视图" :aria-pressed="outline" @click="outline = true"><ListTree /></button>
      </GlassTrack>
      <button class="icon-btn small" :title="folded ? '全部展开' : '折叠分支'" @click="foldAll">
        <ChevronsUpDown v-if="folded" /><ChevronsDownUp v-else />
      </button>
      <button class="icon-btn small" title="专注模式" @click="zen = true"><Maximize /></button>
      <template v-if="!outline">
        <i class="divider" />
        <button class="icon-btn small" title="缩小" @click="scale(zoom/1.2)"><Minus /></button>
        <button class="percent" title="实际大小" @click="scale(1)">{{ Math.round(zoom*100) }}%</button>
        <button class="icon-btn small" title="放大" @click="scale(zoom*1.2)"><Plus /></button>
        <button class="icon-btn small" title="适应画布" @click="fit"><Scan /></button>
      </template>
    </footer>
  </main>
  <DeskDialog v-if="modal === '导出导图'" :title="modal" :width="410" @close="modal = ''">
    <button v-for="(description, kind) in { xmind: '主题层级、备注与联系', png: '高清图片', svg: '矢量图', md: 'Markdown 大纲' }" :key="kind"
      type="button" class="rail-link" @click="output(kind)">
      <FileText v-if="kind === 'md'" /><ArrowDownToLine v-else />{{ kind === 'xmind' ? 'XMind' : kind.toUpperCase() }}<small>{{ description }}</small>
    </button>
  </DeskDialog>
  <DeskDialog v-else-if="modal" :title="modal" submit="保存" :draft="label" @close="modal = ''" @submit="saveAnnotation">
    <textarea v-if="modal === '备注'" v-model="label" rows="7" autofocus maxlength="5000" aria-label="备注" />
    <input v-else v-model="label" :aria-label="modal" autofocus maxlength="24" @focus="($event.target as HTMLInputElement).select()" />
  </DeskDialog>
</template>
