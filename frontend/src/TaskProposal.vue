<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { taskLabel, type TaskChange } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'

const props = defineProps<{ change: TaskChange; busy: boolean; error?: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const s = useHub()
const editing = ref(false)
const card = ref<HTMLFormElement>()
async function toggleEdit() {
  editing.value = !editing.value
  await nextTick()
  card.value?.querySelector('input')?.focus({ preventScroll: true })
  card.value?.scrollIntoView({ block: 'nearest' })
}
const task = props.change.fields
const invalid = computed(() => !!task.end && (!task.time || task.time >= task.end))
const conflict = computed(() => s.items.plan.find(t =>
  !t.done && t.id !== props.change.original?.id && t.date === task.date && task.time && t.time &&
  (t.time === task.time || (t.time < (task.end || task.time) && task.time < (t.end || t.time)))
))
</script>

<template>
  <form ref="card" class="chatcard proposal" aria-label="工作规划草稿" @submit.prevent="emit('confirm')">
    <div class="r">
      <I name="calendar" class="blue" :size="17" />
      <b>工作规划 · {{ change.original ? '修改任务' : '新建任务' }}</b>
      <span class="sp"></span>
      <button type="button" class="blue" :disabled="busy" @click="toggleEdit">
        {{ editing ? '预览' : '修改' }}
      </button>
    </div>
    <div v-if="change.original" class="muted">原任务　{{ taskLabel(change.original) }}</div>
    <fieldset v-if="editing" :disabled="busy">
      <label>任务名称<input v-model.trim="task.title" maxlength="100" required /></label>
      <label>日期<input v-model="task.date" type="date" required /></label>
      <div class="hours">
        <label>开始时间<input v-model="task.time" type="time" /></label>
        <label>结束时间<input v-model="task.end" type="time" /></label>
      </div>
    </fieldset>
    <div v-else class="summary">
      <strong>{{ task.title }}</strong>
      <div>{{ task.date }}　{{ task.time || '全天' }}{{ task.end ? '–' + task.end : '' }}</div>
    </div>
    <div v-if="invalid" role="alert">结束时间须晚于开始时间，且在同一天。</div>
    <div v-else-if="error" role="alert">{{ error }}</div>
    <div v-else-if="conflict" class="muted">与「{{ conflict.title }}」时间重叠</div>
    <div class="actions">
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="btn primary" :disabled="busy || invalid || !task.title.trim() || !task.date">
        {{ change.original ? '确认修改' : '确认添加' }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.proposal,
fieldset {
  display: grid;
  gap: 9px;
  min-width: 0;
  line-height: 1.5;
}
fieldset {
  margin: 0;
  border: 0;
  padding: 0;
}
fieldset label {
  display: block;
}
.proposal:has(fieldset) {
  padding-block: 10px;
}
.r {
  gap: 7px;
}
.r button {
  width: auto;
  font-size: 13px;
}
.summary {
  border-left: 3px solid var(--blue);
  padding-left: 11px;
  font-variant-numeric: tabular-nums;
}
.summary strong {
  font-size: 16px;
}
.summary div,
label,
.muted {
  font-size: 13px;
  color: var(--secondary);
}
label {
  min-width: 0;
}
input {
  display: block;
  width: 100%;
  min-width: 0;
  margin-top: 4px;
  padding: 6px 7px;
  height: 34px;
  font: inherit;
  background: var(--paper);
  color: inherit;
  border: 1px solid var(--line, #8996ab80);
  border-radius: 8px;
}
.hours,
.actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.actions .btn {
  margin-top: 0;
  padding: 0 6px;
}
[role='alert'] {
  font-size: 13px;
  color: #b43c30;
}
.night [role='alert'] {
  color: #ffb3a9;
}
</style>
