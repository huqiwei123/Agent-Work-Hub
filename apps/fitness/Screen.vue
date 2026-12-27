<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { ref } from 'vue'
import { Dumbbell } from 'lucide-vue-next'
import { dayKey } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { libraries, type Fitness } from './fitness'
import BodyMap from './BodyMap.vue'
import WeekPlan from './WeekPlan.vue'
import Library from './Library.vue'

defineProps<{ data: Fitness }>()
const tabs = { plan: '本周计划', body: '身体部位拆解', ...libraries }
const view = ref<keyof typeof tabs>('plan')
const filter = ref('')
const date = ref(dayKey())
usePageHistory(() => [view.value, filter.value, date.value], ([tab, part, day]) => {
  show(tab, part)
  date.value = day
})

function show(tab: keyof typeof tabs, part = '') {
  view.value = tab
  filter.value = part
}
</script>

<template>
  <main class="desk-stage fitness">
    <header class="desk-bar line">
      <span class="desk-badge"><Dumbbell /></span>
      <h1>健身计划</h1>
      <GlassTrack class="toggle-set" role="tablist" aria-label="健身计划">
        <button v-for="(title, key) in tabs" :key="key" role="tab"
          :aria-selected="view === key" @click="show(key)">{{ title }}</button>
      </GlassTrack>
    </header>
    <WeekPlan v-model="date" v-if="view === 'plan'" :data />
    <BodyMap v-else-if="view === 'body'" :actions="data.entries.action" @select="show('action', $event)" />
    <Library v-else :key="view" :data :kind="view" :filter />
  </main>
</template>
