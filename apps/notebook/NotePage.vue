<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { offset } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DatePicker from '../plan/DatePicker.vue'
import { fontSizes, label, references, type Note } from './book'
import { cover, covers, extendCover } from './art'
import type { CalloutStyle } from './callouts'
import I from './NoteIcon.vue'
import Writer from './Writer.vue'
import OutlineRuler from './OutlineRuler.vue'
import { trackPosition } from './readingPosition'

const props = defineProps<{
  note: Note; notes: Note[]; selected: boolean; encrypted: boolean; focusMode: boolean; side?: string
  fontFamily?: string; fontSize: number
  callouts: CalloutStyle[]; defaultCover: string; autoComplete: boolean; spellcheck: boolean; outlineRuler: boolean
}>()
const emit = defineEmits<{
  activate: []; close: []; dragPane: [event: DragEvent]; change: [patch: Partial<Note>]; daily: [day?: string]
  tag: [tag: string]; open: [id: string]; notify: [text: string]; child: [item: Note]
}>()
const paper = computed(() => props.note.paper || '随封面')
const noteCover = computed(() => cover(props.note.cover))
const backlinks = computed(() => props.notes.filter(n => n !== props.note && references(n.body, props.note.id)))
const title = ref<HTMLTextAreaElement>()
const content = ref<HTMLElement>()
const writer = ref<InstanceType<typeof Writer>>()
const scroll = ref<HTMLElement>()
const scrollId = 'note-scroll-' + props.note.id
let tracking: ReturnType<typeof trackPosition> | undefined
onMounted(() => {
  tracking = trackPosition(props, scroll.value!, title.value!, writer.value!.getEditor())
})
onBeforeUnmount(() => tracking?.stop())
const coverFrame = ref<HTMLButtonElement>()
const paperWash = ref<HTMLCanvasElement>()
// The toolbar can move the cover without changing its dimensions.
watch([coverFrame, paperWash, () => props.focusMode, () => props.side], ([frame, canvas], _, onCleanup) => {
  if (frame && canvas && scroll.value) onCleanup(extendCover(frame, canvas, scroll.value))
}, { flush: 'post' })
defineExpose({ id: props.note.id, title, writer, preserveLine: () => tracking?.preserveLine(), navigate: () => tracking?.navigate() })
</script>

<template>
  <div class="note-pane" :class="{ selected, 'read-only': note.readOnly }" :data-paper="paper">
    <template v-if="paper === '随封面' && noteCover">
      <img class="paper-tint" :src="noteCover" alt="" draggable="false" />
      <canvas ref="paperWash" class="paper-wash" aria-hidden="true"></canvas>
    </template>
    <div v-if="side" class="pane-bar r">
      <button class="r sp" :title="'切换' + side + '侧文档'" popovertarget="split-picker" draggable="true"
        @dragstart="emit('dragPane', $event)" @click="emit('activate')">
        <img v-if="noteCover" :src="noteCover" alt="" draggable="false" />
        <I v-else name="file" :size="15" />
        <span class="cut">{{ label(note) }}</span><ChevronDown :size="14" />
      </button>
      <button class="square" :title="'关闭' + side + '侧文档'" @click="emit('close')"><X :size="15" /></button>
    </div>
    <div :id="scrollId" ref="scroll" class="page-scroll" @pointerdown.capture="emit('activate')" @focusin.capture="emit('activate')"
      @dragover.capture="writer?.dropPhotos($event)" @drop.capture="writer?.dropPhotos($event)">
      <article :class="{ wide: note.wide ?? true }">
        <div v-if="note.day && !focusMode" class="r journal">
          <DatePicker :model-value="note.day" @update:model-value="emit('daily', $event)" />
          <GlassTrack actions>
            <button title="前一天" @click="emit('daily', offset(note.day, -1))"><I name="left" :size="15" /></button>
            <button @click="emit('daily')">今天</button>
            <button title="后一天" @click="emit('daily', offset(note.day, 1))"><I name="right" :size="15" /></button>
          </GlassTrack>
        </div>
        <button v-if="noteCover" ref="coverFrame" class="hero-cover" :disabled="note.readOnly || focusMode"
          :title="note.readOnly || focusMode ? undefined : '更换封面'" popovertarget="appearance">
          <span class="cover-window">
            <img :src="noteCover" :data-cover="note.cover && note.cover in covers ? note.cover : undefined" alt="" />
          </span>
        </button>
        <div ref="content" :data-font="note.font" :style="{ fontFamily, '--note-scale': fontSize / fontSizes.base }">
          <textarea ref="title" class="document-title" :value="note.title" :readonly="note.readOnly" :spellcheck="spellcheck" rows="1" aria-label="文档标题" placeholder="无标题文档"
            @input="emit('change', { title: ($event.target as HTMLTextAreaElement).value })"
            @keydown.enter="!note.readOnly && !$event.isComposing && ($event.preventDefault(), writer?.focus())" />
          <div v-if="note.tags?.length && !focusMode" class="note-tags" role="group" aria-label="文档标签">
            <button v-for="tag in note.tags" :key="tag" class="tag-chip cut" @click="emit('tag', tag)">#{{ tag }}</button>
          </div>
          <Writer ref="writer" :note="note" :notes="notes" :selected="selected" :callouts="callouts" :default-cover="defaultCover"
            :encrypted="encrypted" :spellcheck="spellcheck" :auto-complete="autoComplete" @change="emit('change', { body: $event })"
            @open="emit('open', $event)" @notify="emit('notify', $event)" @child="emit('child', $event)" />
        </div>
        <div v-if="!focusMode && backlinks.length" class="references">
          <div class="subhead">引用此文档</div>
          <button v-for="n in backlinks" :key="n.id" class="cut" @click="emit('open', n.id)"><I name="quote" />{{ label(n) }}</button>
        </div>
      </article>
    </div>
    <OutlineRuler v-if="outlineRuler && scroll && content" :scroll="scroll" :content="content" :title="label(note)"
      @activate="emit('activate'); tracking?.navigate()" />
  </div>
</template>
