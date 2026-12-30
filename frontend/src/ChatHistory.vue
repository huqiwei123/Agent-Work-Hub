<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { Archive, ArchiveRestore, MessageSquare, Pencil, Pin, PinOff, Plus, Trash2 } from 'lucide-vue-next'
import { dayKey, offset } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import ChatTitleEditor from './ChatTitleEditor.vue'
import { useHub } from './store'
import { useAgent } from './agent'

const props = defineProps<{ open: boolean; reader: boolean; floating?: boolean }>()
const emit = defineEmits<{ choose: []; rename: [] }>()
const s = useHub()
const a = useAgent()
type Session = typeof a.selected
const filter = ref('')
const search = ref<HTMLInputElement>()
onMounted(() => {
  if (props.reader) search.value?.focus({ preventScroll: true })
})
const archived = ref(false)
const archiveCount = computed(() => a.list.filter(row => row.archived).length)
const rows = computed(() => {
  const term = filter.value.trim().toLowerCase()
  const yesterday = offset(s.today, -1)
  const week = offset(s.today, -7)
  const result = []
  for (const row of a.list) {
    if (props.floating && row.app !== s.active) continue
    if (!!row.archived !== archived.value) continue
    let match = ''
    if (term && !row.title.toLowerCase().includes(term)) {
      for (const msg of row.messages) {
        const text = [msg.ask, msg.answer].find(t => t.toLowerCase().includes(term))
        if (!text) continue
        const start = Math.max(0, text.toLowerCase().indexOf(term) - 4)
        match = (start ? '…' : '') + text.slice(start, start + term.length + 40)
        break
      }
      if (!match) continue
    }
    const date = new Date(row.updated)
    const day = dayKey(date)
    const group = archived.value ? '已归档' : row.pinned ? '置顶' : day === s.today ? '今天'
      : day === yesterday ? '昨天' : day >= week ? '过去 7 天' : '更早'
    const time = props.floating ? (date.getMonth() + 1) + '月' + date.getDate() + '日'
      : day >= yesterday ? date.toTimeString().slice(0, 5)
      : day >= week ? '周' + '日一二三四五六'[date.getDay()] : day.slice(5).replace('-', '/')
    result.push({ row, group, time, match })
  }
  return result.sort((a, b) => Number(!!b.row.pinned) - Number(!!a.row.pinned))
})
function neighbor(row: Session) {
  const index = rows.value.findIndex(item => item.row.id === row.id)
  return (rows.value[index + 1] ?? rows.value[index - 1])?.row
}
function choose(row?: Session) {
  if (row) a.enter(row)
  else a.start()
  emit('choose')
}
function toggleArchive() {
  archived.value = !archived.value
  filter.value = ''
}
watch(() => a.selected.id, () => {
  if (!a.selected.messages.length) {
    filter.value = ''
    archived.value = false
  }
})

const menu = ref<HTMLElement>()
const target = shallowRef<Session>()
const toolbar = ref(false)
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const editing = ref('')
let trigger: HTMLElement | undefined

async function showMenu(event: Event, row?: Session) {
  if (props.reader || editing.value) return
  event.preventDefault()
  const anchor = event.currentTarget as HTMLElement
  const panel = menu.value!
  panel.hidePopover()
  toolbar.value = !row
  target.value = row ?? a.selected
  trigger = anchor.querySelector<HTMLElement>('.more') ?? anchor
  await nextTick()
  panel.showPopover()
  panel.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
}
defineExpose({ showMenu })

function moveFocus(step: number) {
  const options = [...menu.value!.querySelectorAll<HTMLButtonElement>('button:enabled')]
  const index = options.indexOf(document.activeElement as HTMLButtonElement)
  options[(index + step + options.length) % options.length].focus()
}
function closeMenu() {
  menu.value?.hidePopover()
  trigger?.focus({ preventScroll: true })
}
async function remove(row: Session) {
  const duplicate = a.list.some(other => other.id !== row.id && other.title === row.title)
  const detail = duplicate
    ? '（' + new Date(row.updated).toLocaleString() + ' · ' + row.messages[0].ask.slice(0, 48) + '）'
    : ''
  const message = '将永久删除本机 AWH 中的「' + row.title + '」' + detail +
    '及其草稿。文件中心原件不受影响，也不会删除 CLI 或服务商保留的记录。'
  if (await confirmation.value?.ask('删除对话', message)) await a.remove(row, neighbor(row))
}
</script>

<template>
  <aside v-if="open" class="history" :class="{ reader }" aria-label="会话列表">
    <button v-if="!reader" title="新对话" class="btn new" @click="choose()"><I name="edit" :size="17" />新建对话</button>
    <component :is="floating ? 'div' : 'label'" v-if="!reader || a.list.length || floating" class="search">
      <I v-if="!floating" name="search" :size="15" />
      <input ref="search" v-model="filter" aria-label="搜索对话" :placeholder="floating ? '搜索会话' : '搜索对话'" />
      <button v-if="floating" :title="archived ? '返回历史对话' : '已归档'" @click="toggleArchive"><Archive :size="15" /></button>
    </component>
    <div class="scroll sp">
      <template v-if="floating">
        <div class="r group"><span class="sp">{{ s.activeApp?.name }}</span><button title="新对话" @click="choose()"><Plus :size="16" /></button></div>
        <div class="group">{{ archived ? '已归档' : 'SESSIONS' }}</div>
      </template>
      <template v-for="({ row, group, time, match }, index) in rows" :key="row.id">
        <div v-if="!floating && group !== rows[index - 1]?.group" class="group r">
          <Pin v-if="row.pinned" :size="13" />{{ group }}
        </div>
        <div
          class="r topic"
          :class="{ active: a.selected === row, target: !toolbar && target === row }"
          @contextmenu="showMenu($event, row)"
          @keydown.shift.f10.stop="showMenu($event, row)"
        >
          <ChatTitleEditor v-if="editing === row.id" :chat="row" @close="editing = ''" />
          <template v-else>
            <button
              class="r sp title"
              :title="row.title + ' · ' + a.modelLabel(row)"
              :aria-current="a.selected === row ? 'true' : undefined"
              :disabled="floating && archived"
              @click="choose(row)"
            >
              <component v-if="floating" :is="row.pinned ? Pin : MessageSquare" :size="16" />
              <span v-if="row.running" class="dot" aria-label="正在生成"></span>
              <span class="sp">
                <span class="cut">{{ row.title }}</span>
                <small v-if="floating" class="cut">{{ match || time }}</small>
                <small v-else-if="reader || match" class="cut muted">{{ reader ? a.modelLabel(row) : match }}</small>
              </span>
            </button>
            <template v-if="floating">
              <button v-if="!archived" :title="row.pinned ? '取消置顶' : '置顶'" @click="a.updateChat(row, { pinned: !row.pinned })">
                <component :is="row.pinned ? PinOff : Pin" :size="14" />
              </button>
              <button :title="archived ? '取消归档' : '归档'" :disabled="!!row.running" @click="a.updateChat(row, { archived: !archived })">
                <component :is="archived ? ArchiveRestore : Archive" :size="15" />
              </button>
            </template>
            <button
              v-if="reader"
              class="rename"
              title="重命名"
              :aria-label="'重命名「' + row.title + '」'"
              @click="editing = row.id"
            >
              <Pencil :size="14" />
            </button>
            <button
              v-else
              class="more"
              :aria-label="row.title + '的选项'"
              :aria-expanded="!toolbar && target === row"
              @click="showMenu($event, row)"
            >
              <time>{{ time }}</time><I name="more" :size="16" />
            </button>
          </template>
        </div>
      </template>
      <div v-if="!rows.length && (reader || filter || archived)" class="empty muted">
        {{ filter ? '没有匹配的对话' : archived ? '暂无归档对话' : '暂无历史对话' }}
      </div>
    </div>
    <div v-if="!reader" class="r settings">
      <button
        class="r sp"
        :aria-label="archived ? '返回历史对话' : '已归档'"
        @click="toggleArchive"
      >
        <I v-if="archived" name="back" :size="16" /><Archive v-else :size="16" />
        {{ archived ? '返回历史对话' : '已归档' }}
        <span class="sp"></span>
        <small v-if="!archived && archiveCount">{{ archiveCount }}</small>
      </button>
      <button class="r" title="模型连接" aria-label="模型连接" @click="s.show('model')">
        <I name="settings" :size="17" />
      </button>
    </div>
  </aside>
  <div
    v-if="!reader"
    id="chat-menu"
    ref="menu"
    popover="auto"
    class="menu-panel"
    :class="{ 'from-toolbar': toolbar }"
    role="group"
    aria-label="对话操作"
    @toggle="!menu?.matches(':popover-open') && (target = undefined)"
    @click="menu?.hidePopover()"
    @keydown.down.prevent="moveFocus(1)"
    @keydown.up.prevent="moveFocus(-1)"
    @keydown.esc.stop.prevent="closeMenu"
  >
    <template v-if="target">
      <button v-if="toolbar" @click="choose()"><I name="plus" :size="16" />新建无引用对话</button>
      <template v-if="target.messages.length">
        <button v-if="!target.archived" @click="a.updateChat(target, { pinned: !target.pinned })">
          <PinOff v-if="target.pinned" :size="16" /><Pin v-else :size="16" />
          {{ target.pinned ? '取消置顶' : '置顶对话' }}
        </button>
        <button @click="toolbar ? emit('rename') : (editing = target.id)"><I name="edit" :size="16" />重命名</button>
        <button
          :disabled="!!target.running"
          @click="a.updateChat(target, { archived: !target.archived, pinned: false }, neighbor(target))"
        >
          <ArchiveRestore v-if="target.archived" :size="16" /><Archive v-else :size="16" />
          {{ target.archived ? '恢复对话' : '归档对话' }}
        </button>
        <hr />
        <button class="danger" :disabled="!!target.running" @click="remove(target)">
          <Trash2 :size="16" />删除对话
        </button>
        <small v-if="target.running" class="muted">处理结束后可归档或删除</small>
      </template>
    </template>
  </div>
  <ConfirmDialog v-if="!reader" ref="confirmation" class="delete-chat" />
</template>

<style scoped>
.history {
  flex: none;
  width: 248px;
  background: color-mix(in srgb, var(--bar) 58%, var(--paper));
  border-right: 1px solid var(--border);
  padding: 14px 12px 10px;
  display: flex;
  flex-direction: column;
}
.history .new {
  flex: none;
  height: 37px;
  gap: 9px;
}
.history .search {
  flex: none;
  height: 32px;
  margin: 10px 0 0;
  gap: 7px;
  padding: 0 10px;
  border-radius: 8px;
  border-color: color-mix(in srgb, var(--secondary) 14%, transparent);
  background: color-mix(in srgb, var(--paper) 60%, transparent);
  box-shadow: none;
  color: var(--secondary);
  font-size: 13px;
}
.history .search:focus-within {
  --border: color-mix(in srgb, var(--blue) 48%, light-dark(var(--paper), var(--muted)));
  border-color: var(--border);
}
.group {
  padding: 15px 0 6px 10px;
  gap: 6px;
  font-size: 12px;
  color: var(--muted);
}
.topic {
  min-height: 36px;
  margin: 1px 0;
  border-radius: 8px;
  font-size: 13px;
}
.topic:hover,
.topic.target {
  background: color-mix(in srgb, var(--secondary) 8%, transparent);
}
.topic.target {
  anchor-name: --chat-row;
  box-shadow: inset 0 0 0 1px var(--border);
}
.topic.active {
  background: color-mix(in srgb, var(--blue) 14%, var(--tint));
  color: var(--blue);
  font-weight: 600;
}
.topic button {
  color: inherit;
  min-height: 36px;
  border-radius: 8px;
  outline-offset: -2px;
}
.topic .title {
  align-self: stretch;
  gap: 7px;
  padding: 0 0 0 10px;
}
.topic .sp {
  min-width: 0;
}
.topic .cut {
  display: block;
}
.topic small {
  margin-block: 2px;
  font-size: 12px;
  font-weight: 400;
}
.reader .topic,
.topic:has(small) .title {
  min-height: 50px;
}
.topic .rename {
  flex: 0 0 36px;
  text-align: center;
  color: var(--muted);
}
.topic .rename:hover {
  color: var(--blue);
}
.more {
  width: 48px;
  align-self: stretch;
  text-align: center;
}
.more time {
  color: var(--muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.more svg,
.topic:is(.active, .target, :hover, :focus-within) time {
  display: none;
}
.topic:is(.active, .target, :hover, :focus-within) svg {
  display: inline-block;
}
.more:hover {
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.settings {
  flex: none;
  border-top: 1px solid var(--border);
  padding-top: 6px;
  color: var(--secondary);
  font-size: 13px;
}
.settings button {
  height: 36px;
  gap: 8px;
  padding: 0 9px;
  border-radius: 8px;
}
.settings button:hover {
  background: var(--menu-hover);
}
.empty {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
}
#chat-menu {
  position-anchor: --chat-row;
  position-try-fallbacks: flip-block;
  position-visibility: anchors-visible;
  margin: 4px 0;
  inset: anchor(bottom) anchor(right) auto auto;
  width: 184px;
  font-size: 13.5px;
}
#chat-menu.from-toolbar {
  position-anchor: --chat-current;
}
#chat-menu button {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 11px;
}
#chat-menu hr {
  border: 0;
  border-top: 1px solid var(--border);
  margin: 6px;
}
#chat-menu .danger {
  color: light-dark(#c6323c, #ff9399);
}
#chat-menu small {
  display: block;
  padding: 6px 10px;
}
.delete-chat {
  width: 370px;
}
.delete-chat :deep(.primary) {
  background: #c83e4f;
  border-color: transparent;
  box-shadow: none;
}
.history.reader {
  width: 100%;
  max-height: min(30vh, 252px);
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 12px;
}
.reader .search { margin: 0; }
.reader .scroll { flex: 0 1 auto; min-height: 0; }
.reader .group { padding: 8px 8px 3px; }
.reader .empty { padding: 10px 0; }
@container (max-width: 1020px) {
  .history:not(.reader) {
    width: 220px;
  }
}
@container (max-width: 900px) {
  .history:not(.reader) {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 3;
    /* The drawer covers text even when the workspace wallpaper is translucent. */
    background: var(--paper) !important;
    box-shadow: 5px 0 18px #17284a12;
  }
}
@media (pointer: coarse) {
  .topic button, .settings button, #chat-menu button {
    min-height: 44px;
  }
  .more time {
    display: none;
  }
  .more svg {
    display: inline-block;
  }
}
</style>
