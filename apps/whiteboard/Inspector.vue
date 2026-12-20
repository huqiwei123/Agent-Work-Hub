<script setup lang="ts">
import { computed } from 'vue'
import { AlignCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyStart, AlignLeft, AlignRight, AlignVerticalJustifyCenter,
  AlignVerticalJustifyStart, ArrowDownToLine, ArrowUpToLine, Copy, Group, Lock, LockOpen, Pencil, Spline, Trash2, Ungroup, X } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { bindable, fills, sketchable, strokes, type Element } from './scene'

const { nodes } = defineProps<{ nodes: Element[] }>()
const emit = defineEmits<{
  change: [patch: Partial<Element>]; layer: [front: boolean]; align: [axis: 'x' | 'y', middle?: boolean]
  duplicate: []; remove: []; edit: [el: Element]; group: []; close: []
}>()
const first = computed(() => nodes[0])
const sketched = computed(() => nodes.filter(sketchable).every(e => e.sketch))
const grouped = computed(() => first.value.group && nodes.every(i => i.group === first.value.group))
const locked = computed(() => nodes.some(e => e.locked))
const hasText = computed(() => nodes.some(e => bindable(e) && e.kind !== 'image'))
const names = { rect: '矩形', ellipse: '椭圆', diamond: '菱形', sticky: '便签', image: '图片', text: '文本', pen: '画笔', line: '直线', arrow: '箭头' }
const alignments = [{ id: 'left', icon: AlignLeft, label: '左对齐' }, { id: 'center', icon: AlignCenter, label: '居中' }, { id: 'right', icon: AlignRight, label: '右对齐' }] as const
</script>

<template>
  <aside class="props tile stack scroll" aria-label="元素属性">
    <div class="line">
      <b class="grow">{{ nodes.length > 1 ? '已选 ' + nodes.length + ' 个' : names[first.kind] }}</b>
      <button class="icon-btn small" :title="locked ? '解锁' : '锁定'" @click="emit('change', { locked: !locked })">
        <Lock v-if="locked" /><LockOpen v-else />
      </button>
      <button class="icon-btn small" title="取消选择" @click="emit('close')"><X /></button>
    </div>
    <template v-if="!locked">
      <div v-if="nodes.some(e => ['rect','ellipse','diamond','sticky'].includes(e.kind))" class="paint">
        <small>填充</small>
        <div class="colors">
          <button v-for="(c, n) in fills" :key="c" :aria-label="'填充 ' + (n + 1)" :class="{ clear: c === 'none' }"
            :aria-pressed="first.fill === c" :style="{ backgroundColor: c }" @click="emit('change', { fill: c })" />
        </div>
      </div>
      <div v-if="nodes.some(e => e.kind !== 'image')" class="paint">
        <small>描边与文字</small>
        <div class="colors">
          <button v-for="(c, n) in strokes" :key="c" :aria-label="'颜色 ' + (n + 1)" :aria-pressed="first.stroke === c"
            :style="{ background: c }" @click="emit('change', { stroke: c })" />
        </div>
      </div>
      <div v-if="nodes.some(e => !['text','sticky','image'].includes(e.kind))" class="line">
        <GlassTrack class="toggle-set grow">
          <button v-for="n in [1, 2, 4, 7]" :key="n" :title="'线宽 ' + n" :aria-pressed="first.width === n" @click="emit('change', { width: n })">
            <i :style="{ height: n + 'px' }" />
          </button>
        </GlassTrack>
        <button v-if="nodes.some(sketchable)" class="icon-btn" title="手绘描边" :aria-pressed="sketched" @click="emit('change', { sketch: !sketched })"><Spline /></button>
        <button class="icon-btn" title="虚线" :aria-pressed="!!first.dashed" @click="emit('change', { dashed: !first.dashed })">┄</button>
      </div>
      <template v-if="hasText">
        <div class="line">
          <select aria-label="字号" :value="first.size" @change="emit('change', { size: Number(($event.target as HTMLSelectElement).value) })">
            <option v-for="size in [12, 14, 16, 18, 20, 24, 25, 28, 32, 40, 48, 64]" :key="size" :value="size">{{ size }}</option>
          </select>
          <GlassTrack class="toggle-set grow">
            <button v-for="a in alignments" :key="a.id" :title="a.label" :aria-pressed="first.align === a.id" @click="emit('change', { align: a.id })"><component :is="a.icon" /></button>
          </GlassTrack>
        </div>
        <button v-if="nodes.length === 1" class="action" @click="emit('edit', first)"><Pencil />编辑文字</button>
      </template>
      <div v-if="nodes.length > 1" class="line tight">
        <button title="左侧对齐" class="icon-btn" @click="emit('align', 'x')"><AlignHorizontalJustifyStart /></button>
        <button title="水平居中" class="icon-btn" @click="emit('align', 'x', true)"><AlignHorizontalJustifyCenter /></button>
        <button title="顶部对齐" class="icon-btn" @click="emit('align', 'y')"><AlignVerticalJustifyStart /></button>
        <button title="垂直居中" class="icon-btn" @click="emit('align', 'y', true)"><AlignVerticalJustifyCenter /></button>
        <button :title="grouped ? '取消组合' : '组合'" class="icon-btn" @click="emit('group')"><Ungroup v-if="grouped" /><Group v-else /></button>
      </div>
      <div class="line tight">
        <button class="icon-btn" title="置顶" @click="emit('layer', true)"><ArrowUpToLine /></button>
        <button class="icon-btn" title="置底" @click="emit('layer', false)"><ArrowDownToLine /></button>
        <button class="icon-btn" title="创建副本" @click="emit('duplicate')"><Copy /></button>
        <span class="grow" />
        <button class="icon-btn warn" title="删除" @click="emit('remove')"><Trash2 /></button>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.props { width: 223px; padding: 14px 15px; font-size: 13px }
.paint small { display: block; margin-bottom: 9px; color: var(--muted) }
.colors { display: flex; justify-content: space-between; gap: 6px }
.colors button { width: 18px; height: 18px; border: 1px solid #47556928; border-radius: 5px }
.colors button[aria-pressed=true] { outline: 2px solid var(--blue); outline-offset: 2px }
.clear { background: linear-gradient(-45deg, transparent 44%, #e47171 44% 54%, transparent 54%) }
.toggle-set button { flex: 1; min-height: 27px; padding: 0 }
select { height: 33px; font-size: 13px; line-height: 1; padding: 6px 9px }
i { display: block; width: 16px; border-radius: 4px; background: currentColor }
</style>
