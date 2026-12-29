<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CalendarDays, Files, Images, LayoutGrid, Orbit, Pause, Play, RotateCcw, Type } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { annualReview, wallGrid } from './annual'
import { cover } from './art'
import type { Folder, Note } from './book'
import I from './NoteIcon.vue'
import StarField from './StarField.vue'

const props = defineProps<{ notes: Note[]; folders: Map<string, Folder> }>()
const year = defineModel<number>('year', { required: true })
const emit = defineEmits<{ open: [id: string]; create: [] }>()
const now = new Date().getFullYear()
const filters = ['全部', '照片', '记录', '数据']
const filter = ref('全部')
const review = computed(() => annualReview(props.notes, year.value, props.folders))
const metrics = [
  { name: '笔记', unit: '篇', icon: Files, color: '#e29065' },
  { name: '照片', unit: '张', icon: Images, color: '#609adc' },
  { name: '写下文字', unit: '字', icon: Type, color: '#a986d8' },
  { name: '记录天数', unit: '天', icon: CalendarDays, color: '#d5a341' },
]
const wall = ref(false)
const spread = ref(false)
const layout = ref('moving')
const selected = computed(() => {
  const { cards } = review.value
  if (filter.value === '全部') return cards
  if (filter.value === '数据') return []
  const photos = filter.value === '照片'
  return cards.filter(c => !!c.image === photos)
})
const tiles = computed(() => {
  const { cards, totals } = review.value
  if (!cards.length) return []
  // Sample across the year for the rotating view. The wall includes every card.
  const source = selected.value
  const count = spread.value ? source.length : Math.min(72, source.length)
  const items: (typeof cards[number] & { metric?: number })[] = count === source.length
    ? source.slice() : Array.from({ length: count }, (_, i) => source[Math.floor(i * source.length / count)])
  if (filter.value === '全部' || filter.value === '数据') {
    metrics.forEach((m, i) => items.splice(Math.round((i + .5) * count / metrics.length) + i, 0,
      { id: '', date: '', title: m.name, tag: m.unit, metric: totals[i] }))
  }
  return items
})

const stage = ref<HTMLElement>()
const deck = ref<HTMLElement>()
const width = ref(0), height = ref(0), firstRow = ref(0)
const diameter = computed(() => Math.min(width.value * .92, height.value * .96, 740))
// Keep the sphere centered and leave room for card corners at the edge of the stage.
const maxZoom = computed(() => diameter.value ? Math.max(1, Math.min(width.value, height.value) * .99 / diameter.value) : 1)
const grid = computed(() => wallGrid(tiles.value.length, width.value, height.value))
const visible = computed(() => {
  const all = tiles.value
  const { start, end } = spread.value ? grid.value.range(firstRow.value) : { start: 0, end: all.length }
  return all.slice(start, end).map((item, offset) => ({ item, i: start + offset }))
})
function scrollWall() {
  firstRow.value = spread.value ? grid.value.rowAt(stage.value!.scrollTop) : 0
}
function measure() {
  const area = stage.value
  if (!area) return
  width.value = area.clientWidth
  height.value = area.clientHeight
  scrollWall()
}
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const reduceMotion = () => motion.matches || document.documentElement.hasAttribute('data-awh-reduce')
const reduced = ref(reduceMotion())
const paused = ref(reduced.value)
const observer = new MutationObserver(motionChanged)
const resize = new ResizeObserver(measure)
let frame = 0, last = 0, yaw = 0, pitch = -.19, phase = .5
let zoom = 1, targetZoom = 1
let drag: { x: number; y: number; yaw: number; pitch: number } | undefined
let moved = false

function motionChanged() {
  if (reduced.value === reduceMotion()) return
  reduced.value = reduceMotion()
  paused.value = reduced.value
  schedule()
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(draw)
}
function draw(time: number) {
  frame = 0
  const area = stage.value
  if (!area || !tiles.value.length) return
  const dt = Math.min(48, time - last)
  last = time
  const target = wall.value ? 1 : 0
  const rotating = !paused.value && !drag && !wall.value && tiles.value.length > 1
  if (rotating) yaw += dt * (reduced.value ? .00012 : .00042)
  // Both layouts meet in one stack halfway through the transition.
  phase += reduced.value ? target - phase : Math.sign(target - phase) * Math.min(Math.abs(target - phase), dt / 960)
  layout.value = phase === target ? (wall.value ? 'wall' : 'sphere') : 'moving'
  if (spread.value !== (phase > .5)) {
    zoom = targetZoom = 1
    spread.value = phase > .5
    area.scrollTop = 0
    firstRow.value = 0
    schedule()
    return
  }
  if (zoom !== targetZoom) {
    zoom = reduced.value || Math.abs(targetZoom - zoom) < .001
      ? targetZoom : targetZoom + (zoom - targetZoom) * Math.exp(-dt / 55)
  }
  paint()
  if (rotating || phase !== target || zoom !== targetZoom) schedule()
}

// Cache the fixed part of the projection when the viewport or the mounted rows change.
const points = computed(() => {
  const n = tiles.value.length
  const size = Math.min(205, diameter.value * Math.min(.47, 1.48 / Math.sqrt(Math.min(n, 76))))
  const radius = n === 1 ? 0 : (diameter.value - size * 1.04) / 2
  const { cols, step, top } = grid.value
  return visible.value.map(({ i }) => {
    const row = Math.floor(i / cols)
    const rowSize = Math.min(cols, n - row * cols)
    const v = 1 - (2 * i + 1) / n
    const ring = Math.sqrt(1 - v * v)
    return {
      x: (i % cols - (rowSize - 1) / 2) * step, y: top + (row + .5) * step,
      v, sin: ring * Math.sin(i * 2.399963), cos: ring * Math.cos(i * 2.399963),
      turn: Math.sin(i * 17 + 1) * 7, size, radius, layer: -1, alpha: -1,
    }
  })
})
function paint() {
  const field = deck.value
  if (!field) return
  const positions = points.value
  const flat = spread.value
  const cx = width.value / 2
  const center = height.value / 2 + (flat && phase < 1 ? stage.value!.scrollTop : 0)
  const t = Math.abs(phase * 2 - 1)
  const open = t * t * (3 - 2 * t)
  const tilt = pitch + .18 * Math.sin(yaw * .75)
  const sy = Math.sin(yaw), cy = Math.cos(yaw), st = Math.sin(tilt), ct = Math.cos(tilt)
  const wallSize = grid.value.step * .88
  for (let i = 0; i < positions.length; i++) {
    const style = (field.children[i] as HTMLElement).style
    const p = positions[i]
    let x = p.x, y = p.y - center, depth = 0, cardSize = wallSize, angle = p.turn
    if (!flat) {
      const z = p.cos * cy - p.sin * sy
      depth = p.v * st + z * ct
      x = p.radius * (p.sin * cy + p.cos * sy)
      y = p.radius * (p.v * ct - z * st)
      angle += x * .018
      x *= zoom
      y *= zoom
      cardSize = p.size * (.8 + .24 * depth) * zoom
    }
    const turn = angle * open * Math.PI / 180
    const scale = (Math.min(p.size, 140) * (1 - open) + cardSize * open) / 160
    const a = Math.cos(turn) * scale, b = Math.sin(turn) * scale
    style.transform = `matrix(${a},${b},${-b},${a},${cx + x * open},${center + y * open})`
    // Avoid rebuilding the stacking order and rewriting opacity for sub-pixel depth changes.
    const layer = 100 + Math.round(depth * 64)
    const alpha = Math.round(255 * (flat ? 1 : Math.min(1, .88 + depth * .44)) * (.32 + .68 * open))
    if (p.layer !== layer) {
      p.layer = layer
      style.zIndex = String(layer)
    }
    if (p.alpha !== alpha) {
      p.alpha = alpha
      style.opacity = String(alpha / 255)
    }
  }
}
function start(event: PointerEvent) {
  moved = false
  if (wall.value || event.button !== 0) return
  drag = { x: event.clientX, y: event.clientY, yaw, pitch }
}
function turn(event: PointerEvent) {
  if (!drag) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (!moved && Math.hypot(dx, dy) < 4) return
  moved = true
  stage.value!.setPointerCapture(event.pointerId)
  yaw = drag.yaw + dx * .008
  pitch = Math.max(-1.45, Math.min(1.45, drag.pitch - dy * .008))
  schedule()
}
function end() {
  if (!drag) return
  drag = undefined
  schedule()
}
function reset() {
  zoom = targetZoom = 1
  yaw = 0
  pitch = -.19
  if (!wall.value) phase = .5
  wall.value = false
  schedule()
}
function wheel(event: WheelEvent) {
  if (event.ctrlKey || !event.deltaY || !tiles.value.length || !diameter.value || layout.value === 'moving') return
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height.value : 1)
  if (wall.value) {
    if (delta < -5 && !stage.value!.scrollTop) wall.value = false
    return
  }
  if (delta > 5 && targetZoom === 1) {
    wall.value = true
    return
  }
  const next = Math.max(1, Math.min(maxZoom.value, targetZoom * Math.exp(-delta * .0018)))
  if (next === targetZoom) return
  targetZoom = next - 1 < .000001 ? 1 : next
  schedule()
}

watch(year, () => { filter.value = '全部'; reset() })
watch(filter, () => { zoom = targetZoom = 1; stage.value!.scrollTop = 0; firstRow.value = 0; phase = .5 })
watch(maxZoom, limit => {
  zoom = Math.min(zoom, limit)
  targetZoom = Math.min(targetZoom, limit)
})
watch(points, paint, { flush: 'post' })
watch([tiles, wall, paused], schedule, { flush: 'post' })
onMounted(() => {
  measure()
  resize.observe(stage.value!)
  motion.addEventListener('change', motionChanged)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-awh-reduce'] })
  schedule()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  resize.disconnect()
  observer.disconnect()
  motion.removeEventListener('change', motionChanged)
})
</script>

<template>
  <section class="annual" aria-label="年度笔记">
    <div class="year-sky" :class="{ still: reduced || paused || wall, quiet: wall || !tiles.length }" aria-hidden="true">
      <StarField />
      <div class="year-orbit"></div>
      <div class="year-orbit cool"></div>
      <div class="year-meteor"></div>
      <div class="year-meteor late"></div>
    </div>
    <Teleport to="#annual-tools">
      <div v-if="review.cards.length" class="year-controls r">
        <GlassTrack actions>
          <button v-if="!wall" :title="paused ? '继续旋转' : '暂停旋转'" @click="paused = !paused">
            <component :is="paused ? Play : Pause" :size="15" />
          </button>
          <button title="重置视角" @click="reset"><RotateCcw :size="15" /></button>
        </GlassTrack>
        <GlassTrack class="year-filters" aria-label="年度内容">
          <button v-for="f in filters" :key="f" :aria-pressed="f === filter" @click="filter = f">{{ f }}</button>
        </GlassTrack>
        <button class="year-switch r" :title="wall ? '收拢为球体' : '展开卡片墙'" @click="wall = !wall">
          <component :is="wall ? Orbit : LayoutGrid" :size="15" /><span>{{ wall ? '球体' : '卡片墙' }}</span>
        </button>
      </div>
    </Teleport>
    <div class="year-title r">
      <button class="square" title="上一年" :disabled="year <= 1" @click="year--"><I name="left" :size="17" /></button>
      <h1><span>{{ year }}</span>，我的这一年</h1>
      <button class="square" title="下一年" :disabled="year >= review.lastYear" @click="year++"><I name="right" :size="17" /></button>
    </div>
    <p v-if="review.cards.length" class="year-sub">{{ review.totals[3] }} 天的记录，{{ review.totals[0] }} 篇笔记，{{ review.totals[1] }} 张照片。</p>
    <div ref="stage" class="year-stage" :data-layout="layout" :class="{ spread }"
      @scroll.passive="scrollWall" @pointerdown="start" @pointermove="turn" @pointerup="end" @pointercancel="end" @pointerleave="end" @wheel.passive="wheel">
      <div v-if="tiles.length" ref="deck" class="year-deck" :style="{ height: (spread ? grid.fullHeight : height) + 'px' }">
        <component :is="item.id ? 'button' : 'div'" v-for="{ item, i } in visible" :key="i" class="year-tile"
          :class="{ snapshot: item.image, number: item.metric != null, tall: i % 3 === 2, narrow: i % 5 === 4 }"
          :style="{ '--tint': (i * 83 + 19) % 360 }"
          :title="item.id ? item.title || item.text : undefined"
          @click="item.id && (!moved || !$event.detail) && emit('open', item.id)">
          <span class="year-paper">
            <img v-if="item.image" :src="cover(item.image)" :alt="item.title" draggable="false" loading="lazy" decoding="async" />
            <template v-else-if="item.metric != null">
              <b>{{ item.metric.toLocaleString() }}<small>{{ item.tag }}</small></b>
              <span>{{ item.title }}</span>
            </template>
            <template v-else>
              <time>{{ item.date.replaceAll('-', '.') }}</time>
              <strong v-if="item.title">{{ item.title }}</strong>
              <span v-if="item.text" class="excerpt">{{ item.text }}</span>
              <em class="cut">{{ item.tag }}</em>
            </template>
          </span>
        </component>
      </div>
      <div v-else class="year-empty">
        <Orbit :size="48" :stroke-width="1.2" />
        <strong>{{ review.cards.length ? '这一年还没有照片' : '这一年还没有笔记' }}</strong>
        <button v-if="review.cards.length" @click="filter = '全部'">查看全部</button>
        <button v-else-if="year !== now" @click="year = now">回到今年</button>
        <button v-else @click="emit('create')">新建文档</button>
      </div>
    </div>
    <div v-if="review.cards.length" class="year-totals r">
      <div v-for="(m, i) in metrics" :key="m.name" class="r" :style="{ '--tone': m.color }">
        <component :is="m.icon" :size="21" />
        <div><strong>{{ review.totals[i].toLocaleString() }}</strong> {{ m.unit }}<small>{{ m.name }}</small></div>
      </div>
    </div>
  </section>
</template>

<style>
.notebook main.annual-page {
  container-type: inline-size;
  isolation: isolate;
  --glow: light-dark(#fffdf6, #191714);
  --year-ink: light-dark(#43382e, #ffedcb);
  --year-soft: light-dark(#897964, #bbac91);
  background:
    radial-gradient(ellipse at 3% 16%, light-dark(#ffebd3, #382e20), transparent 46%),
    radial-gradient(ellipse at 97% 24%, light-dark(#dff5ff, #202636), transparent 45%),
    radial-gradient(ellipse at 90% 98%, light-dark(#fff0c9, #362918), transparent 48%),
    radial-gradient(ellipse at 3% 87%, light-dark(#ecebff, #292333), transparent 48%), var(--glow);
}
.year-sky {
  position: absolute; inset: 0; z-index: -1; pointer-events: none; overflow: clip; container-type: size;
  --gold: light-dark(#c27d29, #ffe6aa);
  --ice: light-dark(#578ed1, #b6dbff);
  color: var(--gold);
  mask-image: linear-gradient(#0001, #000 20%, #000 82%, #0003);
}
.year-sky::before {
  content: ''; position: absolute; inset: -10%;
  background:
    radial-gradient(ellipse 33% 24% at 15% 32%, #ffac5933, transparent),
    radial-gradient(ellipse 36% 25% at 75% 40%, #739dff38, transparent),
    radial-gradient(ellipse 44% 20% at 40% 70%, #bd7dff2b, transparent);
  animation: year-aurora 16s ease-in-out infinite alternate;
}
@keyframes year-aurora {
  from { transform: translate(-5%, -4%) skewY(-9deg); opacity: .65 }
  to { transform: translate(6%, 7%) skewY(7deg); opacity: 1 }
}
.year-sky i {
  position: absolute; width: 2px; height: 2px; border-radius: 50%; background: currentColor;
  box-shadow: 0 0 6px currentColor, 38px -29px 0 -.5px currentColor, -53px 61px 0 -.5px currentColor;
  animation: year-twinkle ease-in-out infinite;
}
.year-sky i:nth-child(3n) { color: var(--ice) }
.year-sky i:nth-child(even) { animation: none; opacity: .48 }
.year-sky i:nth-child(5n) { color: light-dark(#b17caa, #ffeaff) }
.year-sky i:nth-child(11n)::after {
  content: ''; position: absolute; inset: -5px -4px; background: currentColor;
  clip-path: polygon(50% 0, 59% 40%, 100% 50%, 59% 60%, 50% 100%, 41% 60%, 0 50%, 41% 40%);
}
@keyframes year-twinkle {
  0%, 100% { opacity: .18; transform: scale(.74) }
  46% { opacity: .82; transform: scale(1.08) }
  72% { opacity: .36; transform: scale(.88) }
}
.year-orbit {
  position: absolute; left: 50%; top: 51%; translate: -50% -50%; rotate: -21deg;
  width: min(101cqw, 126cqh, 1190px); aspect-ratio: 3.45;
  border: 1px solid color-mix(in srgb, currentColor 17%, transparent); border-radius: 50%;
  box-shadow: 0 0 28px #ffb75b0c, inset 0 0 28px #ffb75b0c;
  transition: opacity .5s;
}
.year-orbit.cool { color: var(--ice); rotate: 24deg; width: min(93cqw, 112cqh, 1080px); aspect-ratio: 3.1 }
.year-orbit::after, .year-meteor::after {
  content: ''; position: absolute; width: 4px; height: 4px; border-radius: 50%;
  background: currentColor; box-shadow: 0 0 6px 1px currentColor, 0 0 18px 3px currentColor;
}
.year-orbit::after { offset-path: ellipse(50% 50% at center); animation: year-revolve 36s linear -17s infinite }
.year-orbit.cool::after { animation-duration: 47s; animation-delay: -2s; animation-direction: reverse }
@keyframes year-revolve { to { offset-distance: 100% } }
.year-meteor {
  position: absolute; left: 92%; top: 12%; width: min(14cqw, 156px); height: 1px; rotate: -32deg;
  background: linear-gradient(90deg, currentColor, transparent); color: var(--ice);
  animation: year-shoot 18s linear 2s infinite; opacity: 0;
}
.year-meteor::after { top: -1.5px; left: -2px }
.year-meteor.late { left: 27%; top: 20%; color: var(--gold); animation-delay: 11s }
@keyframes year-shoot {
  0% { opacity: 0; transform: translateX(50%) }
  2% { opacity: .85 }
  8%, 100% { opacity: 0; transform: translateX(-220%) }
}
.year-sky.quiet .year-orbit { opacity: 0 }
.year-sky.still .year-meteor { display: none }
.year-sky.still::before, .year-sky.still i, .year-sky.still .year-orbit::after { animation-play-state: paused }
.annual { display: flex; flex: 1; flex-direction: column; min-height: 0; color: var(--year-ink) }
.year-controls { font-size: 12px; gap: 7px; color: var(--year-ink) }
.year-controls .glass-track, .year-switch, .year-totals {
  background: light-dark(#ffffff80, #16141292);
  box-shadow: 0 3px 16px #60421d0b, inset 0 0 0 1px light-dark(#8066461a, #fff1ce24);
  border-radius: 20px;
  backdrop-filter: blur(16px);
}
.year-controls .glass-track { padding: 3px; --glass-radius: 16px; --blue: light-dark(#cd8744, #fbd18b) }
.year-controls button { padding: 0 10px; height: 28px }
.year-controls button:hover, .annual button.square:hover { color: var(--year-ink); background: var(--hover) }
.year-controls .glass-actions button { padding: 0 6px }
.year-controls .year-switch { height: 34px; gap: 6px; font-weight: 540; padding: 0 13px }
.year-title { justify-content: center; gap: 14px; margin: clamp(0px, 1.4vh, 24px) 0 0 }
.year-title button { color: var(--year-soft) }
.year-title h1 { font-size: clamp(25px, 3.6cqw, 43px); margin: 0; line-height: 1.35; font-weight: 760; letter-spacing: -.035em }
.year-title h1 span {
  background: linear-gradient(110deg, light-dark(#d77a35,#f5c480), light-dark(#b87798,#e9bbdf), light-dark(#578bc6,#91cbff));
  color: transparent; background-clip: text; letter-spacing: .015em;
}
.year-sub { text-align: center; font-size: 13px; letter-spacing: .06em; margin: 8px 12px 0; color: var(--year-soft) }
.year-stage { flex: 1; min-height: 0; overflow: clip; touch-action: none; overscroll-behavior: contain }
.year-stage:not(.spread):active, .year-stage:not(.spread):active .year-tile { cursor: grabbing }
.year-stage.spread { overflow: hidden auto; touch-action: pan-y }
.year-deck { position: relative; overflow: clip; isolation: isolate }
.year-tile { position: absolute; left: 0; top: 0; translate: -50% -50%; width: 160px; text-align: left; color: var(--year-ink); opacity: 0 }
.year-stage:not([data-layout="wall"]) .year-tile { will-change: transform, opacity }
.year-paper {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 13px;
  border: 1px solid light-dark(#fff, #f8cc813f);
  border-radius: 13px;
  background: linear-gradient(135deg, light-dark(#ffffffab, #42341c4d), transparent),
    light-dark(hsl(var(--tint) 84% 94%), hsl(var(--tint) 14% 14%));
  box-shadow: 0 2px 5px #331c0812, 0 8px 24px light-dark(#7246211c, #0006);
  transition: transform .2s ease;
  overflow: hidden;
}
.year-tile.snapshot .year-paper { padding: 5px; background: light-dark(white, #201e1c) }
.year-paper img { width: 100%; height: 111px; border-radius: 8px; object-fit: cover }
.year-tile.tall img { height: 145px }
.year-tile.snapshot.narrow { width: 121px }
.year-tile.snapshot.narrow img { height: 146px }
.year-paper time { font-size: 10px; font-weight: 550; color: var(--year-soft); letter-spacing: .045em }
.year-paper strong, .year-paper .excerpt {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere;
}
.year-paper strong { font-size: 15px; line-height: 1.4 }
.year-paper .excerpt { font-size: 13px; line-height: 1.55; -webkit-line-clamp: 3 }
.year-paper strong + .excerpt { -webkit-line-clamp: 2; font-size: 12px }
.year-paper em {
  align-self: start; max-width: 100%; border-radius: 10px; padding: 2px 7px; font: 550 10px/1.45 system-ui;
  color: light-dark(hsl(var(--tint) 45% 33%), hsl(var(--tint) 78% 80%)); background: hsl(var(--tint) 68% 54% / .16);
}
.year-tile.number { width: 125px }
.year-tile.number .year-paper { min-height: 119px; justify-content: center; align-items: center; font-size: 12px }
.year-tile.number b { font-size: 25px; letter-spacing: -.035em; font-variant-numeric: tabular-nums }
.year-tile.number small { font-size: 11px; color: var(--year-soft); margin-left: 3px }
button.year-tile:is(:hover, :focus-visible) { z-index: 2001 !important; opacity: 1 !important; color: var(--year-ink) }
button.year-tile:is(:hover, :focus-visible) .year-paper { transform: scale(1.075) }
.year-totals { margin: 4px auto 16px; padding: 13px 0; border-radius: 19px; min-width: min(610px, 94%); justify-content: space-around }
.year-totals > div { gap: 10px; padding: 0 16px; font-size: 11px; line-height: 1.3; color: var(--year-soft) }
.year-totals svg { box-sizing: content-box; padding: 9px; border-radius: 12px; color: var(--tone); background: color-mix(in srgb, var(--tone) 15%, transparent) }
.year-totals strong { font-weight: 680; font-size: 20px; color: var(--year-ink) }
.year-totals small { display: block; color: inherit; font-size: 11px }
.year-empty { display: grid; height: 100%; justify-items: center; align-content: center; gap: 14px; color: var(--year-soft); cursor: default }
.year-empty button { color: var(--blue); font-size: 14px }
@container (max-width: 660px) {
  .annual-page .ribbon { padding: 0 8px; gap: 3px }
  .annual-page .crumbs { visibility: hidden }
  .year-controls .year-switch { padding: 0 10px }
  .year-switch span, .year-totals svg { display: none }
  .year-totals > div { padding: 0 6px }
  .year-totals strong { font-size: 16px }
}
@container (max-width: 510px) {
  .annual-page #annual-tools { position: absolute; top: 49px; left: 0; right: 0 }
  .year-controls { justify-content: center }
  .annual-page .crumbs { visibility: visible }
  .year-title { margin-top: 42px }
  .year-title h1 { font-size: 22px }
  .year-sub { font-size: 11px }
}
@media (prefers-reduced-motion: reduce) { .year-paper, .year-orbit { transition: none } }
[data-awh-reduce] :is(.year-paper, .year-orbit) { transition: none }
</style>
