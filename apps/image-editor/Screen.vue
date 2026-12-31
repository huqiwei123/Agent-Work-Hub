<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleCheck, CircleDot, Copy, Crop,
  Download, Eye, Expand, FileImage, Files, FlipHorizontal2, FlipVertical2, FolderOpen, Home, ImagePlus, Maximize,
  Minus, MousePointer2, Pencil, PencilLine, Plus, Redo2, RotateCcw, RotateCw, ScanLine, Scaling, Shapes, Trash2,
  Type, Undo2, X, BringToFront, SendToBack, Minimize, Square, Circle, Highlighter, Clock3, Columns2,
} from 'lucide-vue-next'
import { confirmAction, editingText, fail, notify, pickFiles, shortDate, status } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { checkSize } from '../../packages/shared/office'
import { useDocument } from './document'
import { canvas, decode, encode, paint, source, mime } from './paint'
import {
  angle, clamp, crop, dragBox, fitCrop, hit, local, mark, pathMark, resize, transform,
  type Box, type Change, type Draft, type Mark, type Point, type Scene, type Tool,
} from './scene'

const props = defineProps<{ data: { drafts: Draft[] } }>()
const doc = useDocument(props.data, reset)
const { scene, name, editing, loading, changed, temporary, position, originalView, undo, redo, pictures, commit } = doc
const tools = [
  ['select', '选择', MousePointer2], ['pen', '画笔', Pencil], ['rect', '形状', Shapes], ['arrow', '箭头', ArrowUpRight],
  ['text', '文字', Type], ['number', '序号', CircleDot], ['cover', '遮挡', ScanLine], ['sticker', '贴图', ImagePlus],
  ['crop', '裁剪', Crop], ['rotate', '旋转', RotateCw], ['size', '尺寸', Scaling],
] as const
const rotationOptions = [['right','向右旋转 90°', RotateCw], ['left','向左旋转 90°',RotateCcw], ['half','旋转 180°',RotateCw], ['horizontal','水平翻转',FlipHorizontal2], ['vertical','垂直翻转',FlipVertical2]] as const
const tool = ref<Tool>('select')
const colors = ['#ef4139', '#ff8a21', '#ffca28', '#21b67b', '#3166ed', '#9556eb', '#192133', '#ffffff']
const color = ref(colors[0]), stroke = ref(6), outline = ref(false), curve = ref(0)
const stage = ref<HTMLElement>(), sheet = ref<HTMLElement>(), surface = ref<HTMLCanvasElement>()
const width = ref(0), height = ref(0), zoom = ref(0), pan = ref({ x: 0, y: 0 })
const selected = ref(-1), preview = shallowRef<Scene>(), comparing = ref(false), fullscreen = ref(false)
const view = computed(() => preview.value ?? scene.value)
const active = computed(() => view.value?.marks[selected.value])
const current = computed(() => active.value?.type ?? tool.value)
const box = ref<Box>(), ratio = ref(0)
const move = ref(false), space = ref(false)
const panel = ref<HTMLDialogElement>(), mode = ref<'rotate' | 'text' | 'size' | 'export'>('text')
const text = ref(''), textAt = ref<Point>(), fontSize = ref(32), format = ref('png'), quality = ref(92)
const targetWidth = ref(0), targetHeight = ref(0), filename = ref(''), exporting = ref(false), sample = ref<HTMLCanvasElement>()
const toolGroup = computed(() => {
  const t = current.value
  if (t === 'ellipse' || t === 'line') return 'rect'
  if (t === 'highlighter') return 'pen'
  return t === 'pixel' ? 'cover' : t
})
const scale = computed(() => {
  const s = view.value
  if (!s) return 1
  const gutter = !editing.value && position.value.count > 1 && width.value > 550 ? 124 : 40
  return zoom.value || Math.max(0.01, Math.min(1, (width.value - gutter) / s.width, (height.value - 40) / s.height))
})
const sheetStyle = computed(() => ({
  width: (view.value?.width ?? 0) * scale.value + 'px',
  height: (view.value?.height ?? 0) * scale.value + 'px',
  transform: 'translate(' + pan.value.x + 'px,' + pan.value.y + 'px)',
}))
const px = (v: number) => v * scale.value + 'px'
function boxStyle(b: Box) { return { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) } }
function markStyle(m: Mark) {
  return { ...boxStyle({ ...m, x: m.x - m.w / 2, y: m.y - m.h / 2 }), transform: 'rotate(' + m.angle + 'deg)' }
}
const observer = new ResizeObserver(([entry]) => {
  width.value = entry.contentRect.width
  height.value = entry.contentRect.height
  if (!zoom.value) pan.value = { x: 0, y: 0 }
})
watch(stage, el => { observer.disconnect(); if (el) observer.observe(el) })
onUnmounted(() => observer.disconnect())
let frame = 0
watch([surface, view, comparing, scale], () => {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(() => {
    const el = surface.value, s = view.value
    if (!el || !s) return
    const factor = Math.min(1, Math.max(0.01, scale.value * devicePixelRatio))
    const w = Math.max(1, Math.round(s.width * factor)), h = Math.max(1, Math.round(s.height * factor))
    if (el.width !== w) el.width = w
    if (el.height !== h) el.height = h
    paint(el, s, pictures, comparing.value)
  })
}, { flush: 'post' })
function fit() { zoom.value = 0; pan.value = { x: 0, y: 0 } }
function panTo(x: number, y: number) {
  const s = view.value!
  const maxX = Math.max(0, (s.width * scale.value - width.value) / 2 + 20)
  const maxY = Math.max(0, (s.height * scale.value - height.value) / 2 + 20)
  pan.value = { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) }
}
function magnify(value: number, e?: MouseEvent) {
  if (!stage.value || !view.value) return
  const r = stage.value.getBoundingClientRect()
  const x = e ? e.clientX - r.left - r.width / 2 : 0, y = e ? e.clientY - r.top - r.height / 2 : 0
  const old = scale.value
  zoom.value = clamp(value, 0.01, 16)
  panTo(x + (pan.value.x - x) * zoom.value / old, y + (pan.value.y - y) * zoom.value / old)
}
function reset() {
  if (fullscreen.value && !scene.value) toggleFull()
  fit()
  clearSelection()
  box.value = undefined
  panel.value?.close()
  comparing.value = false
}
function clearSelection() {
  preview.value = undefined
  selected.value = -1
  tool.value = 'select'
  gesture = undefined
  move.value = false
}
function toggleFull() {
  fullscreen.value = !fullscreen.value
  window.awh.request('image-fullscreen', fullscreen.value)
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'exit-fullscreen') fullscreen.value = false
  if (type === 'app-visibility' && !payload) cancelGesture()
}))
function library() {
  if (fullscreen.value) toggleFull()
  window.awh.request('image-library')
}
function step(dir: number) {
  if (editing.value || loading.value || !position.value.count) return
  if (position.value.index + dir >= 0 && position.value.index + dir < position.value.count)
    window.awh.request('image-step', dir)
}
async function startEditing() {
  if (!scene.value || loading.value || editing.value) return
  const s = scene.value
  if (!changed.value && /\.(gif|webp|avif|png|svg)$/i.test(name.value)) {
    const src = s.base.src!
    const img = pictures.get(src)!
    const head = atob(src.slice(src.indexOf(',') + 1).slice(0, 4096))
    if (/\.(gif|svg)$/i.test(name.value) || /acTL|ANIM|avis/.test(head)) {
      if (!await confirmAction('编辑静态副本？', '编辑和导出只保留一帧画面，原件不变。', '编辑副本') || s !== scene.value) return
      const flat = paint(canvas(s.width, s.height), s, pictures).toDataURL()
      const decoded = await decode(flat)
      if (s !== scene.value || img !== pictures.get(src)) return
      pictures.set(flat, decoded)
      scene.value = { ...s, base: { ...s.base, src: flat } }
    }
  }
  if (fullscreen.value) toggleFull()
  editing.value = true
  stroke.value = clamp(Math.round(s.width / 200), 2, 16)
  fontSize.value = clamp(Math.round(s.width / 32), 14, 96)
}
function finish() {
  if (box.value || loading.value) return
  doc.finishEditing()
}
function history(forward: boolean) {
  clearSelection()
  doc.history(forward)
}
function withMark(s: Scene, index: number, m: Mark) {
  const marks = s.marks.slice()
  marks[index] = m
  return { ...s, marks }
}
function update(values: Partial<Mark>) {
  if (!active.value) return
  commit(withMark(scene.value!, selected.value, { ...active.value, ...values }))
}
function add(m: Mark) {
  const s = scene.value!
  selected.value = s.marks.length
  commit(withMark(s, selected.value, m))
  tool.value = 'select'
}
function arrange(dir: number) {
  const s = scene.value!
  const marks = s.marks.slice()
  const [m] = marks.splice(selected.value, 1)
  if (!dir) selected.value = -1
  else {
    selected.value = clamp(selected.value + dir, 0, marks.length)
    marks.splice(selected.value, 0, m)
  }
  commit({ ...s, marks })
}
function changeColor(value: string) { color.value = value; update({ color: value }) }
function changeStroke(value: number) { stroke.value = value; update({ stroke: value }) }
function showPanel(which: typeof mode.value) {
  const s = scene.value!
  mode.value = which
  targetWidth.value = s.width
  targetHeight.value = s.height
  filename.value = name.value.replace(/\.[^.]+$/, '').slice(0, 90) + '-标注'
  panel.value?.showModal()
  nextTick(() => {
    if (which === 'text') panel.value?.querySelector('input')?.focus()
    if (which === 'export' && sample.value) {
      const f = Math.min(1, 480 / Math.max(s.width, s.height))
      sample.value.width = Math.max(1, Math.round(s.width * f))
      sample.value.height = Math.max(1, Math.round(s.height * f))
      paint(sample.value, s, pictures)
    }
  })
}
function changeSize(w: boolean, val: number) {
  const s = scene.value!
  const k = val / (w ? s.width : s.height)
  targetWidth.value = Math.round(s.width * k)
  targetHeight.value = Math.round(s.height * k)
}
async function applyPanel() {
  const s = scene.value
  if (!s || !editing.value || exporting.value) return
  try {
    if (mode.value === 'text') {
      if (!text.value.trim()) return
      const size = clamp(fontSize.value, 8, 500)
      const ctx = canvas(1, 1).getContext('2d')!
      ctx.font = 'bold ' + size * 0.8 + 'px "Segoe UI","Microsoft YaHei",sans-serif'
      const attrs = { text: text.value.trim(), h: size, w: Math.ceil(ctx.measureText(text.value.trim()).width) + 4 }
      if (active.value?.type === 'text') update(attrs)
      else add({ ...mark('text', textAt.value!, color.value), ...attrs, outline: outline.value })
    } else if (mode.value === 'size') {
      commit(resize(s, targetWidth.value, targetHeight.value))
      fit()
    } else if (mode.value === 'export') {
      exporting.value = true
      const type = format.value
      const output = paint(canvas(targetWidth.value, targetHeight.value), s, pictures, false, type === 'jpeg')
      const blob = await encode(output, type, quality.value / 100)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (!await window.awh.exportFile(filename.value.trim() + '.' + (type === 'jpeg' ? 'jpg' : type), bytes)) return
      notify('已导出副本')
    }
    panel.value?.close()
  } catch (e) { fail(e) } finally { exporting.value = false }
}
function selectTool(t: Tool | 'rotate' | 'size') {
  if (!editing.value || box.value) return
  clearSelection()
  if (t === 'rotate' || t === 'size') return showPanel(t)
  if (t === 'sticker') return void insertFile()
  tool.value = t
  if (t === 'crop') {
    fit()
    preset(0)
  }
  if (t === 'cover') color.value = '#192133'
  if (t === 'highlighter') color.value = '#ffca28'
}
function preset(value: number) {
  ratio.value = value
  box.value = fitCrop(view.value!.width, view.value!.height, value)
}
function rotate(how: Change) {
  const next = transform(view.value!, how)
  if (box.value) {
    preview.value = next
    preset(ratio.value)
  } else {
    commit(next)
    panel.value?.close()
  }
  fit()
}
function endCrop(apply: boolean) {
  if (apply && box.value) commit(crop(view.value!, box.value))
  reset()
}
async function insertFile(input?: File) {
  const s = scene.value
  const file = input ?? (await pickFiles(doc.accept))[0]
  if (!file || !s || !editing.value || scene.value !== s) return
  try {
    checkSize(file.size)
    const src = await source(file.type ? file : file.slice(0, file.size, mime(file.name)))
    const img = await decode(src)
    if (scene.value !== s || !editing.value || box.value) return
    pictures.set(src, img)
    const k = Math.min(1, s.width / img.naturalWidth * 0.45, s.height / img.naturalHeight * 0.45)
    add({ ...mark('sticker', { x: s.width / 2, y: s.height / 2 }), src, w: img.naturalWidth * k, h: img.naturalHeight * k })
  } catch (e) { fail(e) }
}
function receive(file?: File) {
  if (!file || loading.value || box.value || panel.value?.open) return
  if (editing.value) void insertFile(file)
  else void doc.openFile(file)
}
function paste(e: ClipboardEvent) {
  if (editingText(e.target) || (scene.value && !editing.value)) return
  const file = e.clipboardData?.files[0]
  if (file) { e.preventDefault(); receive(file) }
}
function openText(p?: Point) {
  textAt.value = p
  text.value = active.value?.text ?? ''
  if (active.value) fontSize.value = Math.round(active.value.h)
  showPanel('text')
}
function coords(e: PointerEvent) {
  const r = sheet.value!.getBoundingClientRect()
  return { x: (e.clientX - r.left) / scale.value, y: (e.clientY - r.top) / scale.value }
}
type Drag = { start: Point; pointer: number; kind: string; points: Point[]; before?: Mark; box?: Box }
let gesture: Drag | undefined
function begin(e: PointerEvent) {
  if (!scene.value || loading.value || !e.isPrimary || e.button === 2 || gesture) return
  const s = view.value!, p = coords(e)
  const target = e.target as HTMLElement
  const handle = target.dataset.handle
  const drag: Drag = { pointer: e.pointerId, start: p, kind: 'pan', points: [p] }
  if (!editing.value || space.value || e.button === 1) {
    drag.start = { x: e.clientX - pan.value.x, y: e.clientY - pan.value.y }
    move.value = true
  } else if (box.value) {
    const b = box.value
    drag.box = b
    if (handle) {
      drag.kind = 'crop'
      drag.start = { x: b.x + (handle.includes('l') ? b.w : 0), y: b.y + (handle.includes('t') ? b.h : 0) }
    } else if (p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h) drag.kind = 'shiftCrop'
    else drag.kind = 'crop'
  } else if (tool.value === 'select') {
    if (!handle) {
      selected.value = s.marks.findLastIndex(m => hit(m, p, 5 / scale.value))
      if (!active.value) {
        move.value = true
        drag.start = { x: e.clientX - pan.value.x, y: e.clientY - pan.value.y }
      }
    }
    if (active.value) {
      drag.kind = handle || 'shift'
      drag.before = active.value
    }
  } else if (tool.value === 'text') return openText(p)
  else if (tool.value === 'number') {
    const nums = s.marks.filter(m => m.type === 'number').map(m => Number(m.text))
    const d = fontSize.value
    commit({ ...s, marks: [...s.marks, { ...mark('number', p, color.value), text: String(Math.max(0, ...nums) + 1), w: d, h: d }] })
    return
  } else drag.kind = 'draw'
  sheet.value!.setPointerCapture(e.pointerId)
  gesture = drag
}
function track(e: PointerEvent) {
  const g = gesture
  if (!g || g.pointer !== e.pointerId || !scene.value) return
  if (g.kind === 'pan') return panTo(e.clientX - g.start.x, e.clientY - g.start.y)
  const s = scene.value, bounds = view.value!, p = coords(e), a = g.start
  p.x = clamp(p.x, 0, bounds.width)
  p.y = clamp(p.y, 0, bounds.height)
  if (g.kind === 'crop') {
    const b = dragBox(a, p, ratio.value)
    if (b.w >= 1 && b.h >= 1) box.value = b
  } else if (g.kind === 'shiftCrop') {
    const b = g.box!
    box.value = { ...b, x: clamp(b.x + p.x - a.x, 0, bounds.width - b.w), y: clamp(b.y + p.y - a.y, 0, bounds.height - b.h) }
  } else if (g.before) {
    const m = g.before
    let next: Mark
    if (g.kind === 'shift') next = { ...m, x: m.x + p.x - a.x, y: m.y + p.y - a.y }
    else if (g.kind === 'turn') {
      const deg = Math.atan2(p.y - m.y, p.x - m.x) * 180 / Math.PI + 90
      next = { ...m, angle: angle(e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg)) }
    } else {
      const q = local(m, p)
      const k = clamp(2 * Math.hypot(q.x, q.y) / Math.hypot(m.w, m.h), 0.03, 20)
      next = { ...m, w: m.w * k, h: m.h * k, points: m.points?.map(t => ({ x: t.x * k, y: t.y * k })) }
    }
    preview.value = withMark(s, selected.value, next)
  } else {
    const b = dragBox(a, p)
    if (b.w + b.h < 1) return
    const type = tool.value
    let m: Mark = { ...mark(type, a, color.value, stroke.value), outline: outline.value, curve: curve.value }
    if (type === 'pen' || type === 'highlighter') {
      g.points.push(p)
      if (type === 'highlighter') { m.stroke *= 3; m.opacity = 0.4; m.outline = false }
      m = pathMark(m, g.points)
    } else if (type === 'arrow' || type === 'line') m = pathMark(m, [a, p])
    else m = { ...m, x: b.x + b.w / 2, y: b.y + b.h / 2, w: Math.max(1, b.w), h: Math.max(1, b.h) }
    preview.value = withMark(s, s.marks.length, m)
  }
}
function release(e: PointerEvent) {
  if (!gesture || e.pointerId !== gesture.pointer) return
  if (gesture.kind !== 'pan' && !box.value && preview.value) {
    const next = preview.value
    commit(next)
    if (gesture.kind === 'draw' && !['pen', 'highlighter'].includes(tool.value)) {
      tool.value = 'select'
      selected.value = next.marks.length - 1
    }
    preview.value = undefined
  }
  move.value = false
  gesture = undefined
}
function cancelGesture() {
  if (gesture?.box) box.value = gesture.box
  if (!box.value) preview.value = undefined
  move.value = false
  comparing.value = false
  space.value = false
  gesture = undefined
}
function doubleClick(e: MouseEvent) {
  if (!editing.value) zoom.value ? fit() : magnify(Math.max(1, 2 * scale.value), e)
  else if (active.value?.type === 'text') openText()
}
function keys(e: KeyboardEvent) {
  if (editingText(e.target) || !scene.value || document.querySelector('dialog[open]') || loading.value) return
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey
  if (!editing.value) {
    if (key === 'escape' && fullscreen.value) toggleFull()
    else if (key === 'arrowleft') step(-1)
    else if (key === 'arrowright') step(1)
    else if (ctrl && key === 'c') void doc.copyImage()
    else return
  } else if (box.value) {
    if (key === 'escape' || key === 'enter') endCrop(key === 'enter')
    else return
  } else if (key === 'escape') clearSelection()
  else if (key === ' ' && !(e.target instanceof HTMLButtonElement)) space.value = true
  else if (ctrl && (key === 'z' || key === 'y')) history(key === 'y' || e.shiftKey)
  else if (ctrl && key === 'c') void doc.copyImage()
  else if (ctrl && key === 's') e.shiftKey ? showPanel('export') : void doc.saveDraft()
  else if (active.value && (key === 'delete' || key === 'backspace')) arrange(0)
  else if (active.value && key.startsWith('arrow')) update({
    x: active.value.x + Number(key === 'arrowright') - Number(key === 'arrowleft'),
    y: active.value.y + Number(key === 'arrowdown') - Number(key === 'arrowup'),
  })
  else return
  e.preventDefault()
}
function keyUp(e: KeyboardEvent) { if (e.key === ' ') space.value = false }
onMounted(() => {
  window.addEventListener('paste', paste)
  window.addEventListener('keydown', keys)
  window.addEventListener('keyup', keyUp)
  window.addEventListener('blur', cancelGesture)
})
onUnmounted(() => {
  window.removeEventListener('paste', paste)
  window.removeEventListener('keydown', keys)
  window.removeEventListener('keyup', keyUp)
  window.removeEventListener('blur', cancelGesture)
  cancelAnimationFrame(frame)
})
</script>
<template>
  <main class="studio" :class="{ editing }" @dragover.prevent @drop.prevent="receive($event.dataTransfer?.files[0])">
    <section v-if="!scene" class="start scroll">
      <div class="welcome">
        <h1 class="line"><FileImage />图像处理</h1>
        <div class="drop stack">
          <ImagePlus />
          <h2>拖入图片，或从剪贴板粘贴</h2>
          <span class="subtle">PNG、JPEG、WebP、GIF、BMP、AVIF、SVG</span>
          <div class="line wrap">
            <button class="action solid" @click="doc.pick"><FolderOpen />打开本机图片</button>
            <button class="action" @click="library"><Files />从文件中心选择</button>
          </div>
        </div>
        <h3 v-if="data.drafts.length">最近草稿</h3>
        <div v-for="draft in data.drafts" :key="draft.id" class="line draft">
          <button class="line grow" @click="doc.openDraft(draft)">
            <img :src="draft.preview" alt=""/>
            <span class="grow"><b>{{ draft.name }}</b><small>{{ draft.scene.width }} × {{ draft.scene.height }} px</small></span>
            <small>{{ shortDate(draft.time) }}</small>
          </button>
          <button class="icon-btn warn" title="删除草稿" @click="doc.removeDraft(draft)"><Trash2 /></button>
        </div>
      </div>
    </section>
    <template v-else-if="view">
      <header class="line bar">
        <button v-if="!editing && position.count" class="rail-link" title="返回文件中心" @click="library"><ArrowLeft /><span>文件中心</span></button>
        <button class="icon-btn" title="返回图像处理首页" @click="doc.home"><Home /></button>
        <button v-if="editing" class="action optional" :disabled="!!box" @click="doc.pick"><FolderOpen />打开</button>
        <i class="sep"/>
        <b class="filename" :title="name">{{ name }}</b>
        <small v-if="!editing" class="line tight subtle"><Eye />{{ !changed ? '查看模式' : temporary ? '临时预览' : '查看草稿' }}</small>
        <button v-else-if="temporary && changed" class="rail-link" title="保存草稿" @click="doc.saveDraft"><Clock3 />临时编辑</button>
        <small v-else class="line tight subtle"><CircleCheck v-if="changed"/><PencilLine v-else/>
          {{ status.saveError ? '未保存' : status.saving ? '保存中' : changed ? '草稿已保存' : '编辑模式' }}
        </small>
        <span class="grow"/>
        <template v-if="editing">
          <button class="icon-btn" title="撤销" :disabled="!undo.length || !!box" @click="history(false)"><Undo2 /></button>
          <button class="icon-btn" title="重做" :disabled="!redo.length || !!box" @click="history(true)"><Redo2 /></button><i class="sep"/>
        </template>
        <template v-else-if="changed">
          <button v-if="temporary" class="rail-link" title="保存草稿" @click="doc.saveDraft"><Clock3 /><span>保存草稿</span></button>
          <button class="rail-link" title="查看原图" @click="doc.viewOriginal"><FileImage /><span>查看原图</span></button>
        </template>
        <button class="action secondary" :title="editing ? '复制成图' : '复制图片'" :disabled="!!box" @click="doc.copyImage">
          <Copy /><span>{{ editing ? '复制成图' : '复制图片' }}</span>
        </button>
        <template v-if="editing">
          <button class="action secondary" title="导出" :disabled="!!box" @click="showPanel('export')"><Download /><span>导出</span></button>
          <button class="action solid" :disabled="!!box" @click="finish"><Check />完成</button>
        </template>
        <button v-else class="action solid" :disabled="loading" @click="startEditing"><PencilLine />编辑</button>
      </header>
      <div v-if="editing" class="toolwrap">
        <div class="tools line" role="toolbar" aria-label="图片编辑工具">
          <template v-for="[id, title, icon] in tools" :key="id">
            <i v-if="['pen','sticker','crop'].includes(id)" class="sep"/>
            <button class="rail-link" :aria-pressed="toolGroup === id" :disabled="!!box" :title="title" @click="selectTool(id)">
              <component :is="icon"/>{{ title }}
            </button>
          </template>
        </div>
      </div>
      <div v-if="editing && current !== 'select'" class="settings">
        <div class="line floatbar">
          <template v-if="box">
            <GlassTrack class="line tight">
              <button v-for="(r,i) in [0, scene.width / scene.height, 1, 4/3, 16/9]" :key="i" :aria-pressed="ratio === r" @click="preset(r)">
                {{ ['自由','原图','1:1','4:3','16:9'][i] }}
              </button>
            </GlassTrack>
            <i class="sep"/>
            <button title="向左旋转 90°" @click="rotate('left')"><RotateCcw /></button>
            <button title="向右旋转 90°" @click="rotate('right')"><RotateCw /></button>
            <button title="水平翻转" @click="rotate('horizontal')"><FlipHorizontal2 /></button>
            <button title="垂直翻转" @click="rotate('vertical')"><FlipVertical2 /></button>
            <i class="sep"/>
            <button @click="endCrop(false)">取消</button>
            <button class="action solid" @click="endCrop(true)"><Check />应用</button>
          </template>
          <template v-else-if="active?.type === 'sticker'">
            <button @click="insertFile()"><ImagePlus />添加贴图</button><i class="sep"/>
            <label class="line">不透明度<input type="range" min="1" max="100" :value="active.opacity * 100"
              @input="update({ opacity: +($event.target as HTMLInputElement).value / 100 })"/>{{ Math.round(active.opacity * 100) }}%</label>
            <i class="sep"/>
            <label class="line">角度<input type="number" :value="active.angle" min="-180" max="180" @change="update({ angle: angle(+($event.target as HTMLInputElement).value) })"/>°</label>
            <button title="水平翻转贴图" @click="update({ flip: !active.flip })"><FlipHorizontal2 /></button>
          </template>
          <template v-else>
            <template v-if="!active">
              <GlassTrack v-if="toolGroup === 'pen'" class="line tight">
                <button :aria-pressed="tool === 'pen'" @click="selectTool('pen')"><Pencil />画笔</button>
                <button :aria-pressed="tool === 'highlighter'" @click="selectTool('highlighter')"><Highlighter />荧光笔</button>
              </GlassTrack>
              <GlassTrack v-if="toolGroup === 'rect'" class="line tight">
                <button :aria-pressed="tool === 'rect'" @click="selectTool('rect')"><Square />矩形</button>
                <button :aria-pressed="tool === 'ellipse'" @click="selectTool('ellipse')"><Circle />椭圆</button>
                <button :aria-pressed="tool === 'line'" @click="selectTool('line')">直线</button>
              </GlassTrack>
              <GlassTrack v-if="toolGroup === 'cover'" class="line tight">
                <button :aria-pressed="tool === 'cover'" @click="selectTool('cover')">实色遮挡</button>
                <button :aria-pressed="tool === 'pixel'" @click="selectTool('pixel')">马赛克</button>
              </GlassTrack>
            </template>
            <template v-if="current !== 'pixel'">
              <button v-for="c in colors" :key="c" class="swatch" :aria-label="'颜色 '+c" :aria-pressed="(active?.color ?? color) === c"
                :style="{ background: c, color: c === '#ffffff' ? '#142035' : 'white' }" @click="changeColor(c)">
                <Check v-if="(active?.color ?? color) === c"/>
              </button>
              <input type="color" title="自定义颜色" :value="active?.color ?? color" @change="changeColor(($event.target as HTMLInputElement).value)"/>
            </template>
            <template v-if="!['text','number','cover','pixel'].includes(current)">
              <i class="sep"/>
              <label class="line">粗细<input type="number" min="1" max="100" :value="Math.round(active?.stroke ?? stroke)"
                @change="changeStroke(clamp(+($event.target as HTMLInputElement).value, 1, 100))"/>px</label>
            </template>
            <button v-if="current === 'arrow'" :aria-pressed="!!(active?.curve ?? curve)" @click="curve = (active?.curve ?? curve) ? 0 : -0.32; update({ curve })">弯曲</button>
            <button v-if="['arrow','rect','ellipse','text','line'].includes(current)" :aria-pressed="active?.outline ?? outline"
              @click="outline = !(active?.outline ?? outline); update({ outline })">白色描边</button>
            <button v-if="current === 'text' && active" @click="openText()">修改文字</button>
            <span v-if="current === 'pixel'">拖动框选马赛克区域</span>
          </template>
          <template v-if="active">
            <i class="sep"/>
            <button :disabled="selected === view.marks.length - 1" title="上移" @click="arrange(1)"><BringToFront /></button>
            <button :disabled="selected === 0" title="下移" @click="arrange(-1)"><SendToBack /></button>
            <button title="删除选中对象" @click="arrange(0)"><Trash2 /></button>
          </template>
        </div>
      </div>
      <div class="stage" ref="stage" @wheel.prevent="magnify(scale * ($event.deltaY < 0 ? 1.15 : 1 / 1.15), $event)">
        <div class="sheet" ref="sheet" :style="sheetStyle" :class="{ moving: move, drawing: editing && tool !== 'select' && !space }"
          @pointerdown.prevent="begin" @pointermove="track" @pointerup="release" @pointercancel="cancelGesture" @dblclick="doubleClick">
          <img v-if="originalView" :src="scene.base.src" :alt="name" draggable="false"/>
          <canvas v-else ref="surface" :aria-label="name"/>
          <div v-if="editing && active && !comparing" class="selected" :style="markStyle(active)">
            <i v-for="corner of ['tl','tr','bl','br']" :key="corner" :data-handle="corner" :class="corner"/>
            <b v-if="current === 'sticker'" data-handle="turn" title="拖动旋转贴图"><RotateCw /></b>
          </div>
          <div v-if="box" class="crop" :style="boxStyle(box)">
            <span>{{ Math.round(box.w) }} × {{ Math.round(box.h) }} px</span>
            <i v-for="corner of ['tl','tr','bl','br']" :key="corner" :data-handle="corner" :class="corner"/>
          </div>
        </div>
        <template v-if="!editing && position.count > 1">
          <button class="prev" title="上一张" :disabled="!position.index" @click="step(-1)"><ChevronLeft /></button>
          <button class="next" title="下一张" :disabled="position.index >= position.count - 1" @click="step(1)"><ChevronRight /></button>
        </template>
      </div>
      <footer class="line">
        <div class="line meta"><FileImage />{{ view.width }} × {{ view.height }} px<i class="sep"/>{{ name.split('.').pop()?.toUpperCase() }}
          <template v-if="!editing && position.count"><i class="sep"/>{{ position.index + 1 }} / {{ position.count }}</template>
        </div>
        <div class="line zoom">
          <button class="icon-btn" title="缩小" @click="magnify(scale / 1.2)"><Minus /></button>
          <button class="percent" title="适应窗口" @click="fit">{{ Math.round(scale * 1000) / 10 }}%</button>
          <button class="icon-btn" title="放大" @click="magnify(scale * 1.2)"><Plus /></button>
          <i class="sep"/><button class="rail-link" title="适应窗口" @click="fit"><Maximize /><span>适应窗口</span></button>
          <button class="icon-btn" title="实际尺寸" @click="magnify(1)">1:1</button>
        </div>
        <button v-if="!editing" class="rail-link" @click="toggleFull"><component :is="fullscreen ? Minimize : Expand"/>{{ fullscreen ? '退出全屏' : '全屏' }}</button>
        <button v-else :disabled="!!box" class="rail-link" @pointerdown="comparing = true" @pointerleave="comparing = false" @pointerup="comparing = false" @pointercancel="comparing = false"><Columns2 />按住对比</button>
      </footer>
    </template>
    <div v-if="loading" class="loading" role="status">正在打开图片…</div>
    <dialog ref="panel" class="image-dialog">
      <form v-if="mode !== 'rotate'" class="stack" @submit.prevent="applyPanel">
        <h2 class="line">{{ mode === 'export' ? '导出图片' : mode === 'size' ? '调整尺寸' : '添加或修改文字' }}
          <span class="grow"/><button type="button" class="icon-btn" title="关闭" @click="panel?.close()"><X /></button>
        </h2>
        <template v-if="mode === 'text'">
          <input v-model="text" type="text" aria-label="标注文字" placeholder="输入标注文字" maxlength="160" required/>
          <label>文字大小 <input type="number" min="8" max="500" v-model.number="fontSize" required/> px</label>
        </template>
        <template v-else>
          <template v-if="mode === 'export'">
            <canvas ref="sample" class="sample" :class="{ white: format === 'jpeg' }"/>
            <label class="line">文件名<input class="grow" v-model="filename" maxlength="95" required/>.{{ format === 'jpeg' ? 'jpg' : format }}</label>
            <GlassTrack class="line">
              <button type="button" class="rail-link grow" v-for="f of ['png','jpeg','webp']" :key="f" :aria-pressed="format === f" @click="format = f">{{ f.toUpperCase() }}</button>
            </GlassTrack>
            <label v-if="format !== 'png'" class="line">质量<input type="range" min="10" max="100" v-model.number="quality"/>{{ quality }}%</label>
          </template>
          <div class="line wrap">
            <input type="number" min="1" max="16384" aria-label="宽度" :value="targetWidth" @input="changeSize(true,+($event.target as HTMLInputElement).value)" required/>
            × <input type="number" min="1" max="16384" aria-label="高度" :value="targetHeight" @input="changeSize(false,+($event.target as HTMLInputElement).value)" required/> px
            <small class="subtle">锁定比例</small>
          </div>
        </template>
        <div class="line"><span class="grow"/>
          <button type="button" class="action" @click="panel?.close()">取消</button>
          <button type="submit" class="action solid" :disabled="exporting">{{ mode === 'export' ? '导出副本' : '应用' }}</button>
        </div>
      </form>
      <div v-else class="stack">
        <h2 class="line">旋转整张图<span class="grow"/><button class="icon-btn" title="关闭" @click="panel?.close()"><X /></button></h2>
        <button v-for="[id,label,icon] of rotationOptions" :key="id" class="rail-link" @click="rotate(id)"><component :is="icon"/>{{ label }}</button>
      </div>
    </dialog>
  </main>
</template>
