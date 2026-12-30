<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Focus, Minus, Orbit, Pause, Play, Plus } from 'lucide-vue-next'
import { cover } from './art'
import { label, type FolderPath, type Note } from './book'
import { excerpt } from './wiki'
import { arrange, groupColor, noteGraph, placePreview, type Edge } from './graph'
import vertices from './brain.obj?raw'
import { axon, camera, cortex, drawCortex, spatialLayout, traceAxon } from './neuralSpace'
import './graph.css'

// Keep the offline pinyin dictionary out of the notebook entry bundle.
const GraphPicker = defineAsyncComponent(() => import('./GraphPicker.vue'))
const props = defineProps<{
  notes: Note[]; folders: Map<string, FolderPath>; encrypted: boolean; center: string
}>()
const emit = defineEmits<{ open: [id: string]; create: [] }>()
const previews = defineModel<boolean>('previews', { required: true })
const graph = computed(() => noteGraph(props.notes))
const kinds = ['文件夹', '标签', '文件'] as const
const kind = ref<typeof kinds[number]>('文件夹')
const highlight = ref('')
const selectedFile = computed(() => kind.value === '文件' && highlight.value
  ? graph.value.notes.find(n => n.id === highlight.value) : undefined)
const anchor = computed(() => selectedFile.value ?? graph.value.notes.find(n => n.id === props.center) ?? graph.value.notes[0])
const layout = computed(() => spatialLayout(arrange(graph.value).points))
const paused = ref(false)
const stage = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const width = ref(0), height = ref(0)
const yaw = ref(0), pitch = ref(0)
const mesh = cortex(vertices)
const zoom = ref(1), panX = ref(0), panY = ref(0)
const project = computed(() => camera(width.value, height.value, zoom.value, yaw.value, pitch.value))
const hovered = ref('')
const drag = ref<{ x: number; y: number; id: number; pan: boolean; moving: boolean }>()

function folder(note: Note) {
  const f = props.folders.get(note.folder)
  return props.encrypted ? '加密文件夹' : f ? [...f.ancestors, f].map(part => part.name).join(' / ') : '其他'
}
function groups(note: Note) {
  if (kind.value !== '标签') return [folder(note)]
  return note.tags?.length ? note.tags.map(tag => '#' + tag) : ['无标签']
}
function group(note: Note) {
  const names = groups(note)
  return names.includes(highlight.value) ? highlight.value : names[0]
}
const collator = new Intl.Collator('zh-CN-u-co-pinyin', { numeric: true })
const colors = computed(() => {
  const names = [...new Set(graph.value.notes.flatMap(groups))].sort(collator.compare)
  return new Map(names.map((name, i) => [name, groupColor(i)]))
})
const choices = computed(() => {
  if (kind.value !== '文件') return [...colors.value].map(([name, color]) => ({ name, value: name, color }))
  return graph.value.notes.map(note => {
    const detail = folder(note)
    return { name: label(note), value: note.id, detail, color: colors.value.get(detail) }
  }).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.detail, b.detail))
})
watch(choices, items => {
  if (!items.some(item => item.value === highlight.value)) highlight.value = ''
})
function cells(x: number, y: number, half: number, radius = 9) {
  const keys = []
  for (let i = Math.floor((x - half) / 12); i <= Math.floor((x + half) / 12); i++)
    for (let j = Math.floor((y - radius) / 10); j <= Math.floor((y + radius) / 10); j++) keys.push(i + ',' + j)
  return keys
}
const nodes = computed(() => {
  const notes = new Map(graph.value.notes.map(n => [n.id, n]))
  const result = new Map<string, {
    x: number; y: number; depth: number; note: Note; color: string; size: number; caption: boolean; current: boolean
  }>()
  // A selected file has a separate, stable label layout while the graph rotates.
  const selected = selectedFile.value?.id
  const occupied = new Set<string>()
  for (const [id, pos] of layout.value) {
    const note = notes.get(id)
    if (!note) continue
    const { x, y, depth, scale } = project.value(pos)
    const current = id === selected
    const size = current ? 16 : Math.min(15, 7 + Math.sqrt(graph.value.neighbors.get(id)!.size) * 2) * scale
    if (!selected) for (const key of cells(x, y, 10)) occupied.add(key)
    result.set(id, { x, y, depth, note, current, caption: false, color: colors.value.get(group(note))!, size })
  }
  if (selected) return result
  for (const p of [...result.values()].sort((a, b) => b.depth - a.depth)) {
    const half = Math.min(72, label(p.note).length * 7)
    const box = cells(p.x, p.y + 29, half + 5)
    p.caption = !box.some(key => occupied.has(key))
    if (p.caption) for (const key of box) occupied.add(key)
  }
  return result
})
const fibres = computed(() => graph.value.edges.map(edge => ({
  ...edge, points: axon(layout.value.get(edge.from)!, layout.value.get(edge.to)!, edge.from + '/' + edge.to),
})))
const lines = computed(() => fibres.value.map(edge => ({ ...edge, ...traceAxon(edge.points, project.value) })))
const preview = computed(() => nodes.value.get(hovered.value))
const matchingIds = computed(() => highlight.value && kind.value !== '文件'
  ? new Set(graph.value.notes.filter(n => group(n) === highlight.value).map(n => n.id))
  : null)
function excluded(id: string) {
  return matchingIds.value !== null && !matchingIds.value.has(id)
}
const focusId = computed(() => selectedFile.value?.id ?? (excluded(hovered.value) ? '' : hovered.value))
const previewCard = ref<HTMLElement>()
const cardSize = ref<{ width: number; height: number }>()
watch(previewCard, (card, _, onCleanup) => {
  cardSize.value = undefined
  if (!card) return
  const observer = new ResizeObserver(([entry]) => {
    const { inlineSize, blockSize } = entry.borderBoxSize[0]
    cardSize.value = { width: inlineSize, height: blockSize }
  })
  observer.observe(card, { box: 'border-box' })
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })
const placement = computed(() => {
  if (!preview.value || !cardSize.value) return { visibility: 'hidden' as const }
  const point = { x: preview.value.x + panX.value, y: preview.value.y + panY.value }
  const { left, top } = placePreview(point, { width: width.value, height: height.value }, cardSize.value)
  return { left: left + 'px', top: top + 'px' }
})
// Keep the selected file first, then its neighbors in link order. Changing that
// order with depth would make overlapping titles trade places as the view turns.
function frontLabels(nearby: string[]) {
  const result = new Map<string, { top: string; opacity: number }>()
  // Reserve the highlighted node itself, even when its title is behind the midplane.
  const center = nodes.value.get(nearby[0])
  if (!center) return result
  const placed = [{ x: center.x, y: center.y, half: 16, opacity: 1 }]
  for (const key of nearby) {
    const p = nodes.value.get(key)!
    if (p.depth <= 0) continue
    const gap = p.current ? 38 : 26
    const y = p.y + gap
    const half = Math.min(71, label(p.note).length * 7 + 6)
    // Fade in across the front edge and fade out near an occupied label.
    // The offset stays fixed instead of jumping between candidate positions.
    let opacity = Math.min(1, p.depth / .1)
    for (const other of placed) {
      if (Math.abs(y - other.y) >= 34) continue
      const space = Math.max(Math.abs(p.x - other.x) - half - other.half, Math.abs(y - other.y) - 22, 0)
      opacity = Math.min(opacity, 1 - other.opacity + space / 12)
      if (!opacity) break
    }
    if (!opacity) continue
    placed.push({ x: p.x, y, half, opacity })
    result.set(key, { top: `calc(50% + ${gap}px)`, opacity })
  }
  return result
}

const focusLabels = computed(() => {
  const result = new Map<string, { left: string; top: string }>()
  const id = focusId.value
  if (!id) return result
  const nearby = [id, ...(graph.value.neighbors.get(id) ?? [])].filter(key => !excluded(key) && nodes.value.has(key))
  if (selectedFile.value) return frontLabels(nearby)
  // Hover pauses rotation, so the full neighborhood can be laid out at any depth.
  const occupied = new Map<string, number>()
  for (const key of nearby) {
    const { x, y } = nodes.value.get(key)!
    for (const cell of cells(x, y, 9)) occupied.set(cell, 1)
  }
  for (const key of nearby) {
    const p = nodes.value.get(key)!
    const half = Math.min(71, label(p.note).length * 7 + 6)
    const gap = 26
    const side = half + 16
    const positions = [[0, gap], [0, -gap], [side, 0], [-side, 0]]
    for (const dy of [gap, -gap, gap + 30, -gap - 30, gap + 60, -gap - 60]) {
      if (Math.abs(dy) > gap) positions.push([0, dy])
      positions.push([side, dy], [-side, dy])
    }
    // Always show the title, falling back to the least crowded position.
    let best = positions[0], score = Infinity
    for (const offset of positions) {
      const x = p.x + offset[0], y = p.y + offset[1]
      const outside = x + panX.value < half || x + panX.value > width.value - half ||
        y + panY.value < 12 || y + panY.value > height.value - 12
      let cost = outside ? 1000 : 0
      for (const cell of cells(x, y, half, 11)) cost += occupied.get(cell) ?? 0
      if (cost < score) { best = offset; score = cost }
      if (!score) break
    }
    const x = p.x + best[0], y = p.y + best[1]
    for (const cell of cells(x, y, half, 11)) occupied.set(cell, 16)
    result.set(key, { left: `calc(50% + ${best[0]}px)`, top: `calc(50% + ${best[1]}px)` })
  }
  return result
})
function dimmed(id: string) {
  const focus = focusId.value
  return excluded(id) || (!!focus && focus !== id && !graph.value.neighbors.get(focus)?.has(id))
}
function lineEmphasis({ from, to }: Edge) {
  if (excluded(from) || excluded(to)) return 'faded'
  const focus = focusId.value
  if (focus) return focus === from || focus === to ? 'lit' : 'faded'
  return matchingIds.value ? 'lit' : ''
}
function reset() {
  zoom.value = 1
  yaw.value = pitch.value = 0
  panX.value = panY.value = 0
  hovered.value = highlight.value = ''
}
watch(kind, () => {
  hovered.value = highlight.value = ''
})
function scale(factor: number, x = 0, y = 0) {
  const next = Math.max(.4, Math.min(12, zoom.value * factor))
  panX.value = x + (panX.value - x) * next / zoom.value
  panY.value = y + (panY.value - y) * next / zoom.value
  zoom.value = next
  hovered.value = ''
}
function wheel(event: WheelEvent) {
  const rect = stage.value!.getBoundingClientRect()
  scale(Math.exp(-event.deltaY * .0018), event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2)
}
function start(event: PointerEvent) {
  const button = (event.target as Element).closest('button')
  if (drag.value || ![0, 1].includes(event.button) || (button && !button.classList.contains('graph-node'))) return
  event.preventDefault()
  const target = button ?? stage.value!
  target.setPointerCapture(event.pointerId)
  if (!button) hovered.value = ''
  drag.value = {
    id: event.pointerId, x: event.clientX, y: event.clientY,
    pan: event.shiftKey || event.button === 1, moving: !button,
  }
}
function move(event: PointerEvent) {
  const d = drag.value
  if (d?.id !== event.pointerId) return
  const dx = event.clientX - d.x, dy = event.clientY - d.y
  if (!d.moving) {
    if (Math.hypot(dx, dy) < 4) return
    // Transfer capture so releasing a drag can't click the starting node.
    stage.value!.setPointerCapture(event.pointerId)
    d.moving = true
    hovered.value = ''
  }
  d.x = event.clientX
  d.y = event.clientY
  if (d.pan) {
    panX.value += dx
    panY.value += dy
  } else {
    yaw.value += dx * .007
    pitch.value = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch.value - dy * .007))
  }
}
function finish(event: PointerEvent) {
  if (drag.value?.id === event.pointerId) drag.value = undefined
}
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const reduced = ref(false)
const still = computed(() => paused.value || reduced.value)
function motionChanged() {
  reduced.value = motion.matches || document.documentElement.hasAttribute('data-awh-reduce')
}
const rotating = computed(() => !!canvas.value && width.value > 0 && height.value > 0
  && !still.value && !drag.value && !hovered.value)
watch(rotating, (active, _, onCleanup) => {
  if (!active) return
  let last = performance.now()
  function rotate(time: number) {
    const dt = Math.min(48, Math.max(0, time - last))
    last = time
    yaw.value += dt * .00042
    frame = requestAnimationFrame(rotate)
  }
  let frame = requestAnimationFrame(rotate)
  onCleanup(() => cancelAnimationFrame(frame))
})
watch([project, canvas, panX, panY], () => {
  if (canvas.value) drawCortex(canvas.value, mesh, project.value, width.value, height.value, panX.value, panY.value)
}, { flush: 'post' })
const motionObserver = new MutationObserver(motionChanged)
const observer = new ResizeObserver(([entry]) => {
  width.value = entry.contentRect.width
  height.value = entry.contentRect.height
})
onMounted(() => {
  motionChanged()
  motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-awh-reduce'] })
  motion.addEventListener('change', motionChanged)
  observer.observe(stage.value!)
})
onBeforeUnmount(() => {
  motionObserver.disconnect()
  motion.removeEventListener('change', motionChanged)
  observer.disconnect()
})
</script>

<template>
  <section class="knowledge" :class="{ paused: still }" aria-label="知识图谱">
    <div class="graph-tools">
      <div class="graph-count">{{ graph.notes.length }} 篇笔记 <span>·</span> {{ graph.edges.length }} 条关联</div>
      <slot name="tools" :graph="graph" :anchor="anchor" />
    </div>
    <div ref="stage" class="graph-stage" :class="{ dragging: drag?.moving }" @wheel.prevent="wheel"
      aria-label="从节点或空白处拖动旋转，单击节点打开笔记，按住 Shift 拖动平移，滚轮缩放"
      @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture.self="finish">
      <div v-if="!anchor" class="graph-empty">
        <Orbit :size="48" :stroke-width="1" />
        <strong>还没有笔记</strong>
        <button @click="emit('create')">新建文档</button>
      </div>
      <canvas v-else ref="canvas" aria-hidden="true"></canvas>
      <div v-if="anchor" class="graph-space" :style="{ transform: 'translate(' + panX + 'px,' + panY + 'px)' }">
          <svg class="graph-lines" width="100%" height="100%" aria-hidden="true">
            <g v-for="(line, i) in lines" :key="i" :style="{ '--delay': -(i * .73 % 2.8) + 's' }"
              :class="[{ mutual: line.mutual }, lineEmphasis(line)]">
              <path v-for="(branch, j) in line.branches" :key="j" class="axon-branch" :d="branch" />
              <path :id="'axon-' + i" :d="line.path" pathLength="100" />
              <use :href="'#axon-' + i" class="stream" />
              <use :href="'#axon-' + i" class="spark" />
              <use v-if="line.mutual" :href="'#axon-' + i" class="spark reverse" />
            </g>
          </svg>
          <button v-for="([id, point], i) in nodes" :key="id" class="graph-node" :aria-label="label(point.note)" :data-note-id="id"
            :class="{ central: point.current, dimmed: dimmed(id), active: id === focusId, related: focusLabels.has(id) }"
            :style="{ transform: 'translate(' + point.x + 'px,' + point.y + 'px) translate(-50%,-50%)',
              '--depth': Math.round(100 + point.depth * 80), '--delay': -(i * 1.37 % 3.2) + 's',
              '--node-color': point.color, '--size': point.size + 'px' }"
            @mouseenter="hovered = id" @mouseleave="hovered = ''" @focus="hovered = id" @blur="hovered = ''"
            @click="emit('open', id)">
            <i></i>
            <span v-if="point.caption || (!selectedFile && hovered === id) || focusLabels.has(id)" class="cut"
              :style="focusLabels.get(id)">{{ label(point.note) }}</span>
          </button>
      </div>
      <div v-if="previews && preview" ref="previewCard" class="graph-preview" :style="placement" role="tooltip">
        <img v-if="cover(preview.note.cover)" :src="cover(preview.note.cover)" alt="" />
        <strong class="cut">{{ label(preview.note) }}</strong>
        <p>{{ excerpt(preview.note) || '暂无正文' }}</p>
        <div><i :style="{ background: preview.color }"></i><span class="cut">{{ group(preview.note) }}</span>
          <span>{{ graph.neighbors.get(preview.note.id)?.size }} 条关联</span>
        </div>
      </div>
    </div>
    <div class="graph-footer">
      <div class="graph-switch" role="group" aria-label="图谱筛选">
        <button v-for="item in kinds" :key="item" :aria-pressed="kind === item" @click="kind = item">{{ item }}</button>
      </div>
      <GraphPicker v-model="highlight" :kind :choices />
      <div class="graph-controls">
        <button title="缩小" @click="scale(.8)"><Minus :size="15" /></button>
        <button title="重置视图" @click="reset"><Focus :size="16" /></button>
        <button title="放大" @click="scale(1.25)"><Plus :size="15" /></button>
        <button v-if="!reduced" :title="paused ? '继续旋转' : '暂停旋转'" @click="paused = !paused">
          <Play v-if="paused" :size="14" /><Pause v-else :size="14" />
        </button>
      </div>
      <button type="button" class="graph-preview-switch" role="switch" :aria-checked="previews"
        :title="previews ? '关闭悬停预览' : '开启悬停预览'" @click="previews = !previews">
        悬停预览<i aria-hidden="true"></i>
      </button>
    </div>
  </section>
</template>
