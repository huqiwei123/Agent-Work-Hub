<script lang="ts">
let audio: AudioContext | undefined
function tick() {
  const ctx = audio ??= new AudioContext()
  const t = ctx.currentTime
  const tone = ctx.createOscillator()
  const volume = ctx.createGain()
  tone.type = 'triangle'
  tone.frequency.setValueAtTime(1250, t)
  tone.frequency.exponentialRampToValueAtTime(380, t + .016)
  volume.gain.setValueAtTime(.085, t)
  volume.gain.exponentialRampToValueAtTime(.0001, t + .022)
  tone.connect(volume).connect(ctx.destination)
  tone.start(t)
  tone.stop(t + .023)
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { dayKey } from '../shared/model'
import GlassTrack from './GlassTrack.vue'
import I from './Icon.vue'
import WheelColumn from './WheelColumn.vue'

const props = defineProps<{ type: 'date' | 'time'; label: string; required?: boolean; validationMessage?: string }>()
const value = defineModel<string>()
const id = useId()
const field = ref<HTMLInputElement>()
const panel = ref<HTMLElement>()
const active = ref(false)
const parts = ref<number[]>([])
let original: string | undefined
const date = computed(() => props.type === 'date')
const days = computed(() => new Date(parts.value[0], parts.value[1], 0).getDate())
const limits = computed(() => date.value ? [9999, 12, days.value] : [23, 59])
const formatted = computed(() => parts.value.map((v, i) =>
  String(v).padStart(date.value && !i ? 4 : 2, '0')
).join(date.value ? '-' : ':'))

function current() {
  return date.value ? dayKey() : new Date().toTimeString().slice(0, 5)
}
function open() {
  original = value.value
  parts.value = (value.value || current()).split(/[-:]/).map(Number)
  active.value = true
  panel.value!.showPopover()
  nextTick(() => panel.value?.querySelector<HTMLElement>('[role="spinbutton"]')?.focus({ preventScroll: true }))
}
function choose(index: number, n: number) {
  parts.value[index] = n
  if (date.value) parts.value[2] = Math.min(parts.value[2], days.value)
  value.value = formatted.value
  tick()
}
function finish(result: string | undefined) {
  value.value = result
  panel.value!.hidePopover()
  field.value?.focus({ preventScroll: true })
}
</script>

<template>
  <div class="wheel-field" :style="{ '--wheel-anchor': '--' + id }">
    <label :for="id">{{ label }}</label>
    <span class="wheel-entry">
      <input :id="id" ref="field" v-model="value" :type="type" :required="required"
        :aria-invalid="validationMessage ? true : undefined" :aria-description="validationMessage || undefined"
        aria-haspopup="dialog" :aria-expanded="active" :aria-controls="id + '-panel'"
        @click.prevent="open" @keydown.enter.prevent="open" @keydown.space.prevent="open"
        @keydown.alt.down.prevent="open" @keydown.f4.prevent="open" />
      <I :name="date ? 'calendar' : 'clock'" :size="16" />
    </span>
    <div :id="id + '-panel'" ref="panel" popover="auto" role="dialog" :aria-label="date ? '年月日滚轮' : '时分滚轮'"
      class="menu-panel wheel-panel" :class="{ calendar: date }"
      @beforetoggle="active = $event.newState === 'open'" @keydown.esc.stop.prevent="finish(original)">
      <template v-if="active">
        <div class="wheel-actions">
          <button type="button" @click="finish(required ? current() : '')">{{ required ? (date ? '今天' : '现在') : '清空' }}</button>
          <b>{{ label }}</b>
          <button type="button" @click="finish(formatted)">完成</button>
        </div>
        <GlassTrack class="wheels" @keydown.enter.prevent="finish(formatted)">
          <span class="selection" aria-selected="true" aria-hidden="true" />
          <WheelColumn v-for="(max, i) in limits" :key="i" :label="(date ? '年月日' : '时分')[i]"
            :min="date ? 1 : 0" :max="max" :value="parts[i]" @choose="choose(i, $event)" />
          <span v-if="!date" class="colon" aria-hidden="true">:</span>
        </GlassTrack>
      </template>
    </div>
  </div>
</template>

<style scoped>
.wheel-field {
  min-width: 0;
}
.wheel-entry {
  display: block;
  position: relative;
  anchor-name: var(--wheel-anchor);
}
.wheel-entry input {
  display: block;
  width: 100%;
  padding-right: 34px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.wheel-entry input::-webkit-calendar-picker-indicator {
  display: none;
}
.wheel-entry .i {
  position: absolute;
  top: 50%;
  right: 12px;
  translate: 0 -50%;
  pointer-events: none;
  opacity: .8;
}
.wheel-entry input[aria-expanded='true'] {
  border-color: var(--blue);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--blue) 16%, transparent);
}
.wheel-entry input[aria-invalid='true'] {
  border-color: light-dark(#d25265, #ff96a7);
  box-shadow: 0 0 0 2px #f5738b29;
}
.wheel-panel {
  position-anchor: var(--wheel-anchor);
  position-area: bottom;
  position-try-fallbacks: flip-block;
  inset: auto;
  margin: 6px 0;
  width: clamp(186px, anchor-size(width), 280px);
  padding: 7px 9px 10px;
  font-size: 14px;
  font-weight: 450;
  color: light-dark(#1e2635, #edf1fc);
  background: light-dark(#fffffff5, #232b39f5);
  backdrop-filter: blur(24px) saturate(150%);
  box-shadow: 0 10px 36px #07133129, 0 2px 6px #08122a14;
  user-select: none;
  overscroll-behavior: contain;
}
.wheel-panel.calendar {
  min-width: 206px;
}
.wheel-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 3px;
}
.wheel-actions button {
  flex: none;
  width: auto;
  border-radius: 8px;
  padding: 6px;
  color: light-dark(var(--blue), color-mix(in srgb, var(--blue), white 57%));
}
.wheel-actions button:hover {
  background: var(--menu-hover);
}
.wheel-actions b {
  font-weight: 600;
}
.wheels {
  --glass-radius: 10px;
  font-variant-numeric: tabular-nums;
}
.selection {
  position: absolute;
  inset-inline: 0;
  height: 34px;
  pointer-events: none;
}
.colon {
  position: absolute;
  left: 50%;
  translate: -50% -1px;
  font-size: 19px;
  pointer-events: none;
}
</style>
