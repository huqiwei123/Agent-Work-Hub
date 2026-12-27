<script setup lang="ts">
import { computed, ref } from 'vue'
import { parts, type Entry } from './fitness'
import artwork from './fitness-body-map.json'

const props = defineProps<{ actions: Entry[] }>()
defineEmits<{ select: [part: string] }>()
const labels: Record<string, string> = {
  traps: '斜方肌', 'traps-middle': '斜方肌', 'front-shoulders': '肩部', 'rear-shoulders': '肩部',
  chest: '胸肌', biceps: '肱二头肌', forearms: '前臂', abdominals: '腹肌', obliques: '腹斜肌',
  quads: '股四头肌', calves: '小腿肌', triceps: '肱三头肌', lats: '背阔肌', lowerback: '下背部',
  glutes: '臀肌', hamstrings: '腘绳肌',
}
const active = ref('')
const counts = computed(() => Object.fromEntries(parts.map(p => [p, props.actions.filter(a => a.labels.includes(p)).length])))
</script>

<template>
  <section class="body-map scroll">
    <h2 aria-live="polite">{{ active ? active + ' · ' + counts[active] + ' 个动作' : '选择训练部位' }}</h2>
    <div class="figures">
      <figure v-for="(side, key) in { front: '正面', back: '背面' }" :key="key">
        <figcaption>{{ side }}</figcaption>
        <svg viewBox="0 0 660.46 1206.46" :aria-label="side + '身体部位'">
          <g v-for="{ id, markup } in artwork[key]" :key="id"
            :class="{ active: active === labels[id] }" :role="labels[id] && 'button'" :tabindex="labels[id] && 0"
            :aria-label="labels[id] && side + ' · ' + labels[id] + '，' + counts[labels[id]] + ' 个动作'"
            @mouseenter="active = labels[id]" @mouseleave="active = ''"
            @focus="active = labels[id]" @blur="active = ''" @click="$emit('select', labels[id])"
            @keydown.enter.prevent="$emit('select', labels[id])" @keydown.space.prevent="$emit('select', labels[id])"
            v-html="markup" />
        </svg>
      </figure>
    </div>
    <div class="line wrap">
      <button v-for="part in parts" :key="part" class="action" :class="{ active: active === part }"
        @mouseenter="active = part" @mouseleave="active = ''" @focus="active = part" @blur="active = ''"
        @click="$emit('select', part)">{{ part }} <small>{{ counts[part] }}</small></button>
    </div>
  </section>
</template>

<style scoped>
.body-map { flex: 1; text-align: center; padding: 26px 16px }
.figures { display: flex; justify-content: center; gap: 6vw; margin: 10px auto 20px }
figure { width: min(38vw, 340px); color: var(--muted); font-size: 13px }
svg { width: 100%; height: clamp(270px, 100vh - 320px, 610px); margin-top: 8px; --dim: var(--muted) }
g { color: light-dark(#dce4f1, #354155); pointer-events: none }
g[role] { cursor: pointer; pointer-events: auto }
g.active { color: var(--blue) }
.line { justify-content: center; max-width: 770px; margin: auto }
small { color: var(--muted) }
button.active { border-color: var(--blue); color: var(--blue); background: var(--tint) }
</style>
