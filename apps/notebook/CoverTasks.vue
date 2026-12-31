<script setup lang="ts">
import { computed, inject, ref, watchEffect } from 'vue'
import { ChevronUp, CircleAlert, CircleCheck, LoaderCircle, Smile, Sparkles, Tag, X } from 'lucide-vue-next'
import { emojiTasksKey, type EmojiTask } from './emojiTasks'
import EmojiTaskDialog from './EmojiTaskDialog.vue'
import { label, type Note } from './book'
import type { TagTask } from './tagTasks'
import CoverGenerator, { type CoverProgress } from './CoverGenerator.vue'

const props = defineProps<{
  current?: Note
  notes: Note[]
  privateNotes?: Note[]
  tagTasks: TagTask[]
  apply: (note: Note, image: string) => Promise<void>
}>()
const emit = defineEmits<{ navigate: [id: string]; dismissTag: [note: Note] }>()
const tasks = ref<{ note: Note; encrypted: boolean; progress?: CoverProgress }[]>([])
const active = ref<Note>()
const hasTask = computed(() => tasks.value.some(task => task.note === props.current))
const covers = computed(() => tasks.value.flatMap(({ note, progress }) => progress ? [{ note, ...progress }] : []))
const emojis = inject(emojiTasksKey)!
const background = computed(() => [...props.tagTasks, ...covers.value, ...emojis.items])
const heading = computed(() => {
  if (emojis.items.length) {
    if (props.tagTasks.length || covers.value.length) return 'AI 生成任务'
    if (emojis.items.every(task => task.kind === '表情')) return '表情生成任务'
    return emojis.items.some(task => task.kind === '表情') ? 'AI 生成任务' : '贴图生成任务'
  }
  return !props.tagTasks.length ? '封面生成任务' : covers.value.length ? 'AI 生成任务' : '标签生成任务'
})
const running = computed(() => background.value.filter(task => task.status === '生成中' || task.status === '保存中').length)
const status = computed(() => running.value ? '生成中' : background.value.some(task => task.status === '生成失败') ? '生成失败' : '已完成')
const icons = { 生成中: LoaderCircle, 保存中: LoaderCircle, 已完成: CircleCheck, 生成失败: CircleAlert }

function open() {
  const note = props.current
  if (!note || note.readOnly) return
  if (!hasTask.value) tasks.value.unshift({ note, encrypted: !!props.privateNotes })
  active.value = note
}
defineExpose({ open, hasTask })

function restore(note: Note) {
  if (note !== props.current) emit('navigate', note.id)
  active.value = note
}
function openEmoji(task: EmojiTask) {
  document.getElementById('cover-tasks')?.hidePopover()
  if (task.note !== props.current) emit('navigate', task.note.id)
  emojis.show(task)
}
function openTag(task: TagTask) {
  emit('navigate', task.note.id)
  if (task.status === '已完成') emit('dismissTag', task.note)
}
function tagDetail(task: TagTask) {
  return task.added?.length ? '新增 #' + task.added.join('、#') : task.message || task.status
}
function close(note: Note) {
  if (active.value === note) active.value = undefined
  tasks.value = tasks.value.filter(task => task.note !== note)
}
// Removing just the affected generator aborts its request and releases its preview.
watchEffect(() => {
  for (const task of emojis.items.slice()) {
    const origin = task.encrypted ? props.privateNotes : props.notes
    if (task.note.deleted || !origin?.includes(task.note)) emojis.remove(task)
  }
  for (const { note, encrypted } of tasks.value) {
    const origin = encrypted ? props.privateNotes : props.notes
    if (note.deleted || !origin?.includes(note)) close(note)
  }
})
</script>

<template>
  <CoverGenerator v-for="task in tasks" :key="task.note.id" :note="task.note" :encrypted="task.encrypted"
    :minimized="task.note !== active" :apply="apply" @progress="task.progress = $event"
    @close="close(task.note)" @minimize="active = undefined" />
  <EmojiTaskDialog v-if="emojis.active" :task="emojis.active" />
  <div v-if="emojis.choosing" class="cover-dock locate r">
    <span>{{ emojis.choosing.error || '请在「' + label(emojis.choosing.note) + '」中单击新的插入位置' }}</span>
    <button class="btn" @click="emojis.show(emojis.choosing)">返回</button>
    <button class="btn primary" @mousedown.prevent @click="emojis.locate(emojis.choosing)">使用此位置</button>
  </div>
  <div v-else-if="!active && !emojis.active && background.length" class="cover-dock">
    <button class="cover-task" popovertarget="cover-tasks" aria-controls="cover-tasks" :title="'查看' + heading">
      <span class="task-count">{{ background.length }}</span>
      <Sparkles :size="16" class="blue" />{{ tagTasks.length || emojis.items.length ? heading : 'AI 封面与背景' }}
      <span role="status" class="task-status" :data-status="status">
        <component :is="icons[status]" :size="15" />{{ status }}
      </span>
      <ChevronUp class="caret" :size="15" />
    </button>
    <section id="cover-tasks" popover class="cover-list" :aria-label="heading">
      <div class="r list-heading">
        <strong class="sp">{{ heading }}</strong>
        <small>{{ running ? running + ' 个生成中' : '共 ' + background.length + ' 个任务' }}</small>
      </div>
      <div class="task-rows">
        <button v-for="task in emojis.items" :key="task.id" :title="task.prompt"
          aria-haspopup="dialog" @click="openEmoji(task)">
          <img v-if="task.image" class="emoji-preview" :src="task.image" alt="" />
          <Smile v-else class="blue" :size="17" />
          <span class="details">
            <strong class="cut">{{ label(task.note) }}</strong>
            <small class="cut">{{ task.kind }} · {{ task.prompt }}</small>
          </span>
          <span class="task-status" :data-status="task.status">
            <component :is="icons[task.status]" :size="15" />{{ task.status === '已完成' ? '待确认' : task.status }}
          </span>
        </button>
        <div v-for="task in tagTasks" :key="task.id" class="tag-task">
          <button class="task-link" :title="label(task.note) + ' · ' + tagDetail(task)" @click="openTag(task)">
            <Tag :size="17" class="blue" />
            <span class="details">
              <strong class="cut">{{ label(task.note) }}</strong>
              <small class="cut">文档标签{{ task.message || task.added?.length ? ' · ' + tagDetail(task) : '' }}</small>
            </span>
            <span class="task-status" :data-status="task.status">
              <component :is="icons[task.status]" :size="15" />{{ task.status }}
            </span>
          </button>
          <button v-if="task.status !== '保存中'" class="dismiss"
            :aria-label="(task.status === '生成中' ? '取消标签生成 ' : '移除标签任务 ') + label(task.note)"
            :title="task.status === '生成中' ? '取消生成' : '移除任务记录'" @click="emit('dismissTag', task.note)">
            <X :size="15" />
          </button>
        </div>
        <button v-for="task in covers" :key="task.note.id" :title="label(task.note)"
          aria-haspopup="dialog" @click="restore(task.note)">
          <img v-if="task.thumbnail" :src="task.thumbnail" alt="" loading="lazy" />
          <Sparkles v-else class="blue" :size="17" />
          <span class="details">
            <strong class="cut">{{ label(task.note) }}</strong>
            <small class="cut">{{ task.style }} · {{ task.mode === 'code' ? '代码生图' : '模型生图' }}</small>
          </span>
          <span class="task-status" :data-status="task.status">
            <component :is="icons[task.status]" :size="15" />{{ task.status }}
          </span>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.cover-dock {
  position: fixed; right: 18px; bottom: 18px; z-index: 10;
  font-size: 13px; font-weight: 500; white-space: nowrap;
}
.cover-task, .cover-list {
  background: light-dark(#fcfcfd, #20232a); color: var(--ink); border: 1px solid var(--border);
  box-shadow: 0 4px 18px var(--shade);
}
.cover-task {
  display: flex; align-items: center; gap: 7px; height: 44px; padding: 0 13px 0 10px; border-radius: 24px;
}
.cover-task:hover, .cover-dock:has(:popover-open) .cover-task { border-color: var(--blue) }
.task-count {
  min-width: 23px; padding: 0 6px; margin-right: 2px; line-height: 23px; text-align: center;
  background: color-mix(in srgb, var(--blue) 15%, transparent); color: var(--blue);
  font-variant-numeric: tabular-nums; font-weight: 650; border-radius: 12px;
}
.caret { color: var(--muted) }
.cover-dock:has(:popover-open) .caret { transform: rotate(180deg) }
.task-status { display: flex; gap: 5px; align-items: center; color: var(--blue) }
.cover-task .task-status { padding-left: 11px; margin-left: 4px; border-left: 1px solid var(--border) }
.task-status[data-status="已完成"] { color: light-dark(#087455, #62d6ad) }
.task-status[data-status="生成失败"] { color: light-dark(#bd372a, #ff9285) }
.cover-list {
  position: fixed; inset: auto 18px 72px auto; margin: 0; padding: 6px; border-radius: 16px;
  width: min(342px, 100vw - 36px); box-shadow: 0 8px 36px var(--shade); font-size: 13px;
}
.list-heading {
  padding: 10px 10px 12px; border-bottom: 1px solid var(--border); margin-bottom: 4px;
  color: var(--ink); font-size: 14px;
}
.list-heading strong { font-weight: 600 }
.task-rows { max-height: min(360px, 100vh - 150px); overflow-y: auto; overscroll-behavior: contain }
.task-rows button {
  display: flex; gap: 10px; align-items: center; width: 100%; padding: 10px;
  border-radius: 10px; text-align: left;
}
.task-rows button:hover { background: var(--hover) }
.task-rows button:focus-visible { outline-offset: -2px }
.tag-task { display: flex; align-items: center }
.tag-task .task-link { flex: 1; min-width: 0 }
.tag-task .dismiss { width: 30px; height: 30px; padding: 0; justify-content: center; color: var(--muted) }
.task-rows img { width: 52px; height: 38px; border-radius: 7px; object-fit: cover }
.task-rows img.emoji-preview { width: 38px; object-fit: contain }
.locate { max-width: calc(100vw - 36px); gap: 8px; padding: 10px; border-radius: 14px; background: var(--paper); box-shadow: 0 4px 18px var(--shade) }
.locate span { white-space: normal; overflow-wrap: anywhere; max-width: 280px }
.details { min-width: 0; flex: 1; display: grid; gap: 3px }
.details strong { font-size: 14px; font-weight: 550 }
@media (prefers-reduced-motion: no-preference) {
  .task-status:is([data-status="生成中"], [data-status="保存中"]) svg { animation: spin 1s linear infinite }
  .cover-list:popover-open { animation: appear .15s ease-out }
}
@keyframes spin { to { transform: rotate(360deg) } }
@keyframes appear { from { opacity: 0; transform: translateY(6px) } }
</style>
