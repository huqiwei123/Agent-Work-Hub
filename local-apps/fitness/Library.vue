<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, CirclePlay, Pencil, Plus, Search, Tags as TagsIcon, Trash2, Video } from 'lucide-vue-next'
import { confirmAction } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { filters, move, removeEntry, type Entry, type Fitness, type Kind } from './fitness'
import Detail from './Detail.vue'
import Editor from './Editor.vue'
import Preview from './Preview.vue'
import Tags from './Tags.vue'
import Viewer from './Viewer.vue'

const props = defineProps<{ data: Fitness; kind: Kind; filter?: string; date?: string }>()
const emit = defineEmits<{ add: [ids: string[]]; close: [] }>()
const kind = ref(props.kind)
const video = kind.value === 'video'
const search = ref('')
const filter = ref(props.filter || '')
const checked = ref<string[]>([])
const selected = ref('')
const details = ref(false)
const edit = ref<Entry>()
const creating = ref(false)
const tags = ref(false)
const player = ref<Entry>()
const dragging = ref<Entry>()
const over = ref<Entry>()
const labels = computed(() => filters(props.data, kind.value))
const list = computed(() => props.data.entries[kind.value])
const matches = computed(() => {
  const exclude = props.date ? props.data.plans[props.date] : undefined
  const text = search.value.trim().toLowerCase()
  return list.value.filter(e => !exclude?.some(t => t.id === e.id) && (!filter.value || e.labels.includes(filter.value)) &&
    (!text || [e.name, e.notes, ...e.labels].some(value => value.toLowerCase().includes(text))))
})
const current = computed(() => matches.value.find(e => e.id === selected.value) || matches.value[0])
const createLabel = computed(() => video ? '上传视频' : kind.value === 'stretch' ? '新建拉伸动作' : '新建动作')
watch(() => labels.value.includes(filter.value), valid => { if (!valid) filter.value = '' })

function source(key: Kind) {
  kind.value = key
  search.value = filter.value = ''
}
function select(item: Entry) {
  if (props.date) {
    const index = checked.value.indexOf(item.id)
    if (index < 0) checked.value.push(item.id)
    else checked.value.splice(index, 1)
  } else if (video) player.value = item
  else {
    selected.value = item.id
    details.value = true
  }
}
function saved(item: Entry) {
  edit.value = undefined
  creating.value = false
  search.value = filter.value = ''
  if (!video) select(item)
}
async function remove(item: Entry) {
  const count = Object.values(props.data.plans).filter(day => day.some(t => t.id === item.id)).length
  const detail = count ? '将同时移除 ' + count + ' 天计划中的这个动作及其训练组。' : '仅删除应用内的记录和附件，保留本机原文件。'
  if (!await confirmAction('删除「' + item.name + '」？', detail)) return
  removeEntry(props.data, kind.value, item)
  details.value = false
}
</script>

<template>
  <div :class="date ? 'panel picker' : 'split library'">
    <section class="desk-stage library-body">
      <header v-if="date" class="line">
        <div class="grow">
          <h2>从动作库添加</h2>
          <small>{{ new Date(date + 'T12:00:00').toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }) }}</small>
        </div>
        <button class="action" @click="creating = true"><Plus />{{ createLabel }}</button>
      </header>
      <div class="line wrap tools-row">
        <label class="find-box">
          <Search /><input v-model="search" type="search" :aria-label="video ? '搜索健身视频' : '搜索动作'"
            :placeholder="video ? '搜索视频或标签' : '搜索动作或标签'" />
        </label>
        <template v-if="!date">
          <button class="action solid" @click="tags = true"><TagsIcon />管理标签</button>
          <button class="action solid" @click="creating = true"><Plus />{{ createLabel }}</button>
        </template>
      </div>
      <GlassTrack v-if="date" class="toggle-set sources" role="tablist" aria-label="选择动作来源">
        <button role="tab" :aria-selected="kind === 'stretch'" @click="source('stretch')">拉伸</button>
        <button role="tab" :aria-selected="kind === 'action'" @click="source('action')">动作</button>
      </GlassTrack>
      <div class="line wrap tight scroll chips">
        <button v-for="label in ['', ...labels]" :key="label" :aria-pressed="filter === label"
          @click="filter = label">{{ label || '全部标签' }}</button>
      </div>
      <div v-if="matches.length" class="scroll grow entries" :class="{ videos: video, exercises: !date && !video }">
        <article v-for="item in matches" :key="item.id" :draggable="!date"
          :class="{ over: over === item && dragging !== item }" @dragstart="dragging = item"
          @dragover.prevent="over = item" @drop.prevent="dragging && move(list, dragging, item)" @dragend="over = dragging = undefined">
          <button class="entry" :aria-pressed="date ? checked.includes(item.id) : !video && item === current"
            @click="select(item)">
            <Preview :item :loop="!video" />
            <span class="grow">
              <strong>{{ item.name }}</strong>
              <small v-if="item.labels.length">{{ item.labels.join(' · ') }}</small>
              <span v-if="!date && !video" class="summary">{{ item.notes || '还没有动作讲解。' }}</span>
            </span>
            <span v-if="date" class="check"><Check v-if="checked.includes(item.id)" /></span>
            <CirclePlay v-if="video" />
          </button>
          <div v-if="video" class="line tight">
            <button class="icon-btn" aria-label="编辑视频" @click="edit = item"><Pencil /></button>
            <button class="icon-btn warn" aria-label="删除视频" @click="remove(item)"><Trash2 /></button>
          </div>
        </article>
      </div>
      <div v-else class="blank-slate">
        <Video v-if="video" />
        <h3>{{ video ? list.length ? '没有匹配的视频' : '还没有健身视频' : '没有可选的动作' }}</h3>
      </div>
      <footer v-if="date" class="line">
        <button class="action solid grow" :disabled="!checked.length" @click="emit('add', checked)">添加到当天（{{ checked.length }}）</button>
        <button class="action" @click="emit('close')">取消</button>
      </footer>
    </section>
    <Detail v-if="!date && !video && current" :key="current.id" :class="{ collapsed: !details }" :item="current"
      @edit="edit = current" @remove="remove(current)" @close="details = false" />
    <Editor v-if="creating || edit" :data :item="edit" :kind :filter @close="creating = false; edit = undefined" @saved="saved" />
    <Tags v-if="tags" :data :kind @close="tags = false" />
    <Viewer v-if="player?.video" :src="player.video" :title="player.name" @close="player = undefined" />
  </div>
</template>
