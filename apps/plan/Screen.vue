<script setup lang="ts">
import I from '../../packages/ui/Icon.vue'
import PlanCalendar from './PlanCalendar.vue'
import { defaults } from './calendar'
import { dayKey, type Item } from '../../packages/shared/model'
import { ref, onUnmounted } from 'vue'
const p = defineProps<{ items: Item[]; save: (items: Item[]) => Promise<boolean> }>()
const settings = ref(defaults)
const saving = ref(false)
const calendar = ref<InstanceType<typeof PlanCalendar>>()
const date = ref(dayKey())
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'plan-settings') settings.value = payload
  if (type === 'plan-schedule') calendar.value?.plan(payload)
  if (type === 'show-date') date.value = payload
}))
function edit(task?: Item) {
  window.awh.request('edit', task ? { ...task } : { date: date.value })
}
async function update(changes: Item[]) {
  if (saving.value) return false
  saving.value = true
  try {
    const changed = Date.now()
    const byId = new Map(changes.map(t => [t.id, { ...t, changed }]))
    return await p.save(p.items.map(t => byId.get(t.id) ?? t))
  } finally {
    saving.value = false
  }
}
function toggle(t: Item) {
  update([{ ...t, done: !t.done }])
}
</script>
<template>
  <section class="planner">
    <div class="r titlebar">
      <h1>工作规划</h1>
      <div class="sp"></div>
      <button class="btn primary" @click="edit()"><I name="plus" :size="17" />新建任务</button>
    </div>
    <PlanCalendar ref="calendar" v-model="date" :items="items" :settings="settings" :saving="saving"
      :update="update" @toggle="toggle" @edit="edit" />
  </section>
</template>

<style scoped>
.planner {
  --muted: light-dark(#475670, #c1cce1);
  --border: light-dark(#20375826, #e1ebff2b);
  display: flex;
  flex-direction: column;
  height: 100vh;
  padding: 0 clamp(18px, 2.55vw, 46px);
  color: light-dark(#1d273a, #f1f5ff);
  font-variant-numeric: tabular-nums;
  --paper: light-dark(#fff, #232b39);
  background:
    linear-gradient(145deg, light-dark(#f7faffaa, #081226eb) 20%,
      light-dark(#f7faff73, #081226d6) 55%, light-dark(#f7faffb3, #081226c5)),
    url('./desk.webp') 88% center / cover no-repeat;
  background-attachment: fixed;
}
.titlebar {
  flex: none;
  height: clamp(64px, 8vh, 82px);
  border-bottom: 1px solid var(--border);
  gap: 18px;
}
.titlebar h1 {
  white-space: nowrap;
  font-size: clamp(21px, 2.15vw, 27px);
}
.titlebar button {
  white-space: nowrap;
}
@media (max-width: 700px) {
  .titlebar { gap: 6px }
  .titlebar .primary { padding-inline: 10px }
}
</style>
