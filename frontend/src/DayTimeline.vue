<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { clock, minutes } from '../../packages/shared/planActions'
import I from '../../packages/ui/Icon.vue'
import { layoutDay, type TimedTask } from './dayTimeline'
import { useHub } from './store'

const props = defineProps<{ tasks: TimedTask[]; minute: string; saving: boolean }>()
const emit = defineEmits<{ toggle: [task: TimedTask] }>()
const s = useHub()
const viewport = ref<HTMLElement>()
const blocks = computed(() => layoutDay(props.tasks))
const now = computed(() => props.minute ? minutes(props.minute) : undefined)
const hours = Array.from({ length: 24 }, (_, i) => i * 60)
const colors = ['#477af2', '#12a78c', '#9265e6', '#e58937', '#db5e97']
const next = computed(() => {
  if (!props.minute) return
  return blocks.value.find(({ task }) =>
    !task.done && (task.time >= props.minute || (task.end && task.end > props.minute))
  )
})
const countdown = computed(() => {
  if (!next.value || now.value === undefined) return ''
  const remaining = next.value.start - now.value
  return remaining <= 0 ? '进行中' : remaining < 60 ? remaining + ' 分钟后' : '接下来'
})
function time(value: string) {
  if (!s.general.clock12) return value
  const [hour, minute] = value.split(':')
  return (+hour < 12 ? '上午' : '下午') + (+hour % 12 || 12) + ':' + minute
}

// Start near now or the first appointment. A clock tick must not undo manual scrolling.
watch([viewport, () => !!props.minute, () => !!props.tasks.length], () => {
  const el = viewport.value
  if (!el) return
  const focus = now.value ?? blocks.value[0]?.start ?? minutes(s.habits.start)
  const lead = now.value === undefined ? 30 : el.clientHeight * 0.35
  el.scrollTop = Math.floor((focus - lead) / 60) * 60
}, { flush: 'post' })
</script>

<template>
  <div ref="viewport" class="timeline scroll" :class="{ twelve: s.general.clock12 }"
    role="region" aria-label="日程时间轴" tabindex="0">
    <div class="scale" :style="{ minWidth: Math.max(1, ...blocks.map(b => b.columns)) * 130 + 'px' }">
      <div v-for="hour in hours" :key="hour" class="hour" aria-hidden="true">
        <time v-if="now === undefined || Math.abs(hour - now) > 18">{{ time(clock(hour)) }}</time>
      </div>
      <div v-for="(block, i) in blocks" :key="block.task.id" class="plan-row"
        :class="{ compact: block.height < 54, finished: block.task.done, upcoming: block === next }"
        :style="{
          top: block.start + 'px', height: block.height - 3 + 'px',
          left: block.lane / block.columns * 100 + '%', width: 'calc(' + 100 / block.columns + '% - 5px)',
          '--tone': block.task.done ? 'var(--muted)' : colors[i % colors.length],
        }">
        <button class="event" @click="s.edit('plan', block.task)"
          :title="[block.task.title, time(block.task.time), block.task.end && time(block.task.end)].filter(Boolean).join(' ')">
          <strong class="cut">{{ block.task.title }}</strong>
          <span class="hours cut">
            <time>{{ time(block.task.time) }}</time><template v-if="block.task.end"> – <time>{{ time(block.task.end) }}</time></template>
          </span>
          <span v-if="block === next" class="countdown">{{ countdown }}</span>
        </button>
        <button class="tick" role="checkbox" :aria-label="block.task.title" :aria-checked="!!block.task.done"
          :disabled="saving" @click="emit('toggle', block.task)">
          <span><I v-if="block.task.done" name="check" :size="13" /></span>
        </button>
      </div>
      <div v-if="now !== undefined" class="now" :style="{ top: now + 'px' }">
        <time :datetime="minute">{{ time(minute) }}</time>
      </div>
    </div>
  </div>
</template>

<style scoped>
.timeline {
  --gutter: 62px;
  flex: 1;
  padding: 14px 0 32px var(--gutter);
  overflow-anchor: none;
}
.twelve {
  --gutter: 88px;
}
.scale {
  position: relative;
}
.hour {
  height: 60px;
  border-top: 1px solid var(--border);
}
.hour::after {
  content: '';
  display: block;
  position: relative;
  top: 29px;
  border-top: 1px dashed color-mix(in srgb, var(--border) 55%, transparent);
}
.hour time, .now time {
  position: absolute;
  right: calc(100% + 14px);
  transform: translateY(-50%);
  white-space: nowrap;
  font-size: 12px;
  color: var(--secondary);
}
.now {
  --red: light-dark(#eb4356, #ff6578);
  position: absolute;
  inset-inline: 0;
  height: 2px;
  transform: translateY(-50%);
  background: var(--red);
  pointer-events: none;
}
.now::before {
  content: '';
  position: absolute;
  inset: -3px auto auto -4px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: inherit;
}
.now time {
  right: calc(100% + 11px);
  top: 50%;
  padding: 2px 6px;
  border-radius: 7px;
  color: white;
  background: #dc354b;
  font-weight: 600;
}
.plan-row {
  --ink: color-mix(in srgb, var(--tone) 55%, light-dark(#102042, white));
  --fill: color-mix(in srgb, var(--tone) 13%, var(--paper));
  --face: var(--fill);
  position: absolute;
  container-type: inline-size;
  display: flex;
  margin-left: 3px;
  border-radius: 0 9px 9px 0;
  background: var(--face);
  box-shadow: inset 3px 0 var(--tone);
  color: var(--ink);
}
.night .plan-row {
  --fill: color-mix(in srgb, var(--tone) 25%, var(--paper));
}
.plan-row:is(:hover, :focus-within, .upcoming) {
  --face: color-mix(in srgb, var(--tone) 9%, var(--fill));
}
.event {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: start;
  min-width: 0;
  padding: 7px 0 0 14px;
  gap: 2px;
  border-radius: inherit;
}
.event strong {
  max-width: 100%;
  font-size: 14px;
  font-weight: 600;
}
/* Let the time line cross a block without striking through its text or controls. */
.event strong, .hours, .tick span, .countdown {
  z-index: 1;
  background: var(--face);
  box-shadow: 0 0 0 3px var(--face);
}
.hours, .countdown {
  font-size: 12px;
  white-space: nowrap;
  max-width: 100%;
}
.event:hover, .tick:hover {
  color: inherit;
}
.countdown {
  position: absolute;
  right: 38px;
  top: 8px;
  background: color-mix(in srgb, var(--tone) 14%, var(--face));
  padding: 1px 7px;
  border-radius: 6px;
  font-weight: 550;
}
.upcoming:not(.compact) strong {
  max-width: calc(100% - 80px);
}
.compact .event {
  padding-top: 0;
  flex-direction: row;
  gap: 9px;
  align-items: center;
}
.compact .hours {
  margin-left: auto;
  flex: none;
}
.compact .countdown {
  position: static;
}
.tick {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  align-self: start;
  height: min(100%, 36px);
  border-radius: 8px;
}
.tick span {
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
}
.finished {
  --ink: var(--secondary);
}
.finished strong {
  text-decoration: line-through;
}
@container (max-width: 300px) {
  .compact .countdown {
    display: none;
  }
}
@container (max-width: 208px) {
  .countdown {
    display: none;
  }
  .upcoming:not(.compact) strong {
    max-width: 100%;
  }
}
@container (max-width: 220px) {
  .compact .hours {
    display: none;
  }
}
</style>
