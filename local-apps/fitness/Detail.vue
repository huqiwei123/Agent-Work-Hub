<script setup lang="ts">
import { ref } from 'vue'
import { Pencil, Plus, Trash2, X, CirclePlay } from 'lucide-vue-next'
import type { Entry, Training } from './fitness'
import Preview from './Preview.vue'
import Viewer from './Viewer.vue'

defineProps<{ item: Entry; training?: Training }>()
defineEmits<{ edit: []; remove: []; close: [] }>()
const viewing = ref<'video' | 'detail' | 'image'>()

function number(event: Event, integer = false) {
  const input = event.target as HTMLInputElement
  const value = Math.max(0, input.valueAsNumber || 0)
  input.valueAsNumber = integer ? Math.floor(value) : value
  return input.valueAsNumber
}
</script>

<template>
  <aside class="panel detail">
    <header class="line">
      <div class="grow"><h2>{{ item.name }}</h2><small>{{ item.labels.join(' · ') }}</small></div>
      <button v-if="!training" class="icon-btn" aria-label="编辑动作" @click="$emit('edit')"><Pencil /></button>
      <button class="icon-btn warn" :aria-label="training ? '从当天计划移除' : '删除动作'" @click="$emit('remove')"><Trash2 /></button>
      <button class="icon-btn compact-only" aria-label="关闭详情" @click="$emit('close')"><X /></button>
    </header>
    <div class="stack scroll">
      <button v-if="item.video" aria-label="播放动作视频" @click="viewing = 'video'"><Preview :item loop /></button>
      <Preview v-else-if="item.poster != null" :item />
      <section v-if="item.detail && !training">
        <h3>详细讲解视频</h3>
        <button class="lesson" aria-label="详细讲解视频" @click="viewing = 'detail'">
          <video :src="item.detail + '#t=0.1'" preload="metadata" muted playsinline draggable="false" />
          <CirclePlay />
        </button>
      </section>
      <button v-else-if="item.detail" class="action" @click="viewing = 'detail'"><CirclePlay />详细讲解视频</button>
      <section v-if="item.image">
        <h3>训练部位</h3>
        <button aria-label="放大训练部位图片" @click="viewing = 'image'"><img :src="item.image" alt="训练部位" /></button>
      </section>
      <section v-if="item.notes"><h3>动作讲解</h3><p>{{ item.notes }}</p></section>
      <section v-if="training">
        <h3>训练组</h3>
        <div class="set"><small>组</small><small>次数</small><small>重量 (kg)</small></div>
        <div v-for="(set, i) in training.sets" :key="i" class="set num">
          <span>{{ i + 1 }}</span>
          <input type="number" min="0" :aria-label="'第 ' + (i + 1) + ' 组次数'" :value="set.reps"
            @change="set.reps = number($event, true)" />
          <input type="number" min="0" step="0.5" :aria-label="'第 ' + (i + 1) + ' 组重量'" :value="set.weight"
            @change="set.weight = number($event)" />
          <button class="icon-btn" :aria-label="'删除第 ' + (i + 1) + ' 组'" @click="training.sets.splice(i, 1)"><Trash2 /></button>
        </div>
        <button class="action add-set" @click="training.sets.push({ reps: 8, weight: 0 })"><Plus />添加一组</button>
      </section>
    </div>
    <Viewer v-if="viewing && item[viewing]" :title="item.name" :src="item[viewing]!" :image="viewing === 'image'" @close="viewing = undefined" />
  </aside>
</template>

<style scoped>
h2 { overflow-wrap: anywhere }
h3 { margin-bottom: 7px }
p { color: var(--muted); white-space: pre-wrap; line-height: 1.8; overflow-wrap: anywhere }
img { max-height: 220px; max-width: 100%; border-radius: 10px }
.detail .scroll { padding: 16px; gap: 18px }
.lesson { display: block; position: relative; width: 100%; aspect-ratio: 16 / 9; background: #101217; border-radius: 9px; overflow: hidden }
.lesson video { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none }
.lesson svg { position: absolute; bottom: 10px; right: 10px; color: white; width: 31px; height: 31px; filter: drop-shadow(0 1px 4px #000a) }
.set { display: grid; grid-template-columns: 22px 1fr 1fr 32px; align-items: center; gap: 9px; margin-bottom: 8px }
.set input { width: 100%; padding: 6px 10px }
.set span { text-align: center; color: var(--muted) }
.add-set { margin-top: 4px; width: 100%; border-style: dashed; color: var(--blue) }
</style>
