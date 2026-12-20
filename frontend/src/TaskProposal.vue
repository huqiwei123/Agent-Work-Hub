<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { taskLabel, type TaskChange } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import DateTimeField from '../../packages/ui/DateTimeField.vue'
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
      <span class="pending">等待确认</span>
    </div>
    <div v-if="change.original" class="muted">原任务　{{ taskLabel(change.original) }}</div>
    <fieldset v-if="editing" :disabled="busy">
      <label>任务名称<input v-model.trim="task.title" maxlength="100" required /></label>
      <DateTimeField v-model="task.date" type="date" label="日期" required />
      <div class="hours">
        <DateTimeField v-model="task.time" type="time" label="开始时间" />
        <DateTimeField v-model="task.end" type="time" label="结束时间" />
      </div>
    </fieldset>
    <div v-else class="summary">
      <span class="day"><small>{{ Number(task.date.slice(5,7)) }} 月</small>{{ task.date.slice(8) }}</span>
      <div><strong>{{ task.title }}</strong>
        <div>{{ task.date }}　{{ task.time || '全天' }}{{ task.end ? '–' + task.end : '' }}</div>
      </div>
    </div>
    <div v-if="invalid" role="alert">结束时间须晚于开始时间，且在同一天。</div>
    <div v-else-if="error" role="alert">{{ error }}</div>
    <div v-else-if="conflict" class="muted">与「{{ conflict.title }}」时间重叠</div>
    <div class="actions">
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">取消</button>
      <button type="button" class="btn" :disabled="busy" @click="toggleEdit">{{ editing ? '预览' : '修改' }}</button>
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
.pending {
  font-size: 12px;
  padding: 3px 8px;
  border-radius: 7px;
  background: #e39b3218;
  color: #995c0b;
}
.night .pending { color: #ffc574 }
.summary {
  display: flex;
  align-items: center;
  gap: 13px;
  padding-block: 6px;
  font-variant-numeric: tabular-nums;
}
.day {
  width: 46px;
  flex: none;
  text-align: center;
  border-radius: 10px;
  border: 1px solid var(--border);
  overflow: hidden;
  font-size: 19px;
  font-weight: 600;
  color: var(--blue);
}
.day small {
  display: block;
  font-size: 11px;
  background: var(--tint);
}
.summary strong {
  color: var(--secondary);
  font-size: 16px;
}
.summary div,
.wheel-field,
label,
.muted {
  font-size: 13px;
  color: var(--secondary);
}
label {
  min-width: 0;
}
input, .wheel-field :deep(input) {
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
.wheel-field :deep(input) {
  padding-right: 28px;
}
.hours {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.actions .btn {
  width: auto;
  margin-top: 0;
  padding: 0 10px;
}
[role='alert'] {
  font-size: 13px;
  color: #b43c30;
}
.night [role='alert'] {
  color: #ffb3a9;
}
</style>
