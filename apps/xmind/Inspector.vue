<script setup lang="ts">
import { Bold, Check, ChevronDown, ChevronUp, RotateCcw, Trash2, X } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { palettes, structures, type Sheet, type Topic } from '../../packages/mindmap/map'

const { sheet, item } = defineProps<{ sheet: Sheet; item: Topic }>()
const panel = defineModel<string>({ required: true })
const emit = defineEmits<{ change: [patch: Partial<Topic>]; format: [patch: Partial<Sheet>]; move: [step: number]; remove: [] }>()
const shapes = ['圆角', '胶囊', '直角', '下划线'] as const
const paths = [
  'M23 15H37 M23 15C14 15 18 6 7 6 M23 15C14 15 18 24 7 24 M37 15C46 15 42 6 53 6 M37 15C46 15 42 24 53 24',
  'M7 15H21C35 15 26 6 39 6H52 M21 15C35 15 26 24 39 24H52 M33 15H49',
  'M53 15H39C25 15 34 6 21 6H8 M39 15C25 15 34 24 21 24H8 M27 15H11',
  'M24 4H36M30 4V14M10 23V14H50V23M30 14V23M5 24H15M25 24H35M45 24H55',
  'M9 4H30M14 4V24H36M14 14H32M25 14V19H45',
  'M5 15H19Q25 15 25 9T31 3H47M19 15Q25 15 25 21T31 27H47M34 15H48',
  'M4 15H56M14 15V5H23M30 15V25H39M46 15V5H55',
  'M4 15H56M21 15L30 4H38M21 15L30 26H38M40 15L49 4H56M40 15L49 26H56',
]
</script>

<template>
  <aside class="mind-panel scroll">
    <div class="line">
      <GlassTrack class="toggle-set grow">
        <button v-for="name in ['画布', '主题', '标记']" :key="name" class="grow" :aria-pressed="panel === name" @click="panel = name">{{ name }}</button>
      </GlassTrack>
      <button class="icon-btn small" title="关闭格式面板" @click="panel = ''"><X /></button>
    </div>
    <template v-if="panel === '画布'">
      <h3>结构</h3>
      <div class="structures">
        <button v-for="(kind, i) in structures" :key="kind" :aria-pressed="sheet.structure === kind" @click="emit('format', { structure: kind })">
          <svg viewBox="0 0 60 30" fill="none" stroke-width="3.2" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
            <path :d="paths[i]" />
          </svg>{{ kind }}
        </button>
      </div>
      <h3>配色</h3>
      <button v-for="(colors, name) in palettes" :key="name" class="rail-link palette" :aria-pressed="sheet.theme === name"
        @click="emit('format', { theme: name })">
        <span class="grow">{{ name }}</span><i v-for="c in colors" :key="c" :style="{ background: c }" />
        <Check :style="{ visibility: sheet.theme === name ? 'visible' : 'hidden' }" />
      </button>
    </template>
    <template v-else>
      <h3 class="cut" :title="item.text">{{ item.text }}</h3>
      <template v-if="panel === '主题'">
        <div class="line wrap">
          <button class="icon-btn" title="加粗" :aria-pressed="!!item.bold" @click="emit('change', { bold: !item.bold })"><Bold /></button>
          <button class="icon-btn" title="重置样式" @click="emit('change', { color: undefined, shape: undefined, bold: false })"><RotateCcw /></button>
          <span class="grow" />
          <button class="icon-btn" title="上移主题" :disabled="item === sheet.root" @click="emit('move', -1)"><ChevronUp /></button>
          <button class="icon-btn" title="下移主题" :disabled="item === sheet.root" @click="emit('move', 1)"><ChevronDown /></button>
          <button class="icon-btn" title="删除主题" :disabled="item === sheet.root" @click="emit('remove')"><Trash2 /></button>
        </div>
        <h3>形状</h3>
        <div class="structures">
          <button v-for="s in shapes" :key="s" :aria-pressed="item.shape === s" @click="emit('change', { shape: s })">{{ s }}</button>
        </div>
        <h3>分支颜色</h3>
        <div class="line wrap">
          <button v-for="c in palettes[sheet.theme]" :key="c" class="swatch" :title="c" :style="{ background: c }" @click="emit('change', { color: c })">
            <Check v-if="item.color === c" />
          </button>
        </div>
        <h3>备注</h3>
        <textarea :key="item.id" :value="item.note" aria-label="主题备注" rows="5" maxlength="5000"
          @change="emit('change', { note: ($event.target as HTMLTextAreaElement).value.trim() })" />
        <h3>联系</h3>
        <div v-for="link in sheet.relations.filter(l => l.from === item.id || l.to === item.id)" :key="link.from + link.to" class="line">
          <span class="grow cut">{{ link.label }}</span>
          <button class="icon-btn" title="删除联系" @click="emit('format', { relations: sheet.relations.filter(l => l !== link) })"><Trash2 /></button>
        </div>
        <small v-if="!sheet.relations.some(l => l.from === item.id || l.to === item.id)" class="subtle">暂无联系</small>
      </template>
      <template v-else>
        <div v-for="(icons, group) in { 优先级: '1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣', 进度: '⬜ 🟨 🟧 🟩 ✅ ⛔', 标记: '⭐ 🔥 ⚠️ 💡 📌 🎯 💬 📚 💻 🗓️ 🚀 ❤️ 🧳 🚲 🏯 🏡 🍜 📷' }" :key="group">
          <h3>{{ group }}</h3>
          <div class="markers">
            <button v-for="icon in icons.split(' ')" :key="icon" class="icon-btn" :aria-pressed="item.marker === icon"
              @click="emit('change', { marker: item.marker === icon ? '' : icon })">{{ icon }}</button>
          </div>
        </div>
        <button class="rail-link" :disabled="!item.marker" @click="emit('change', { marker: '' })"><X />移除标记</button>
      </template>
    </template>
  </aside>
</template>
