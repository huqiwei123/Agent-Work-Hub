<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, X } from 'lucide-vue-next'
import { offset } from '../../packages/shared/model'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import DatePicker from '../plan/DatePicker.vue'
import { fontSizes, label, references, type Note } from './book'
import { cover, covers, extendCover } from './art'
import type { CalloutStyle } from './callouts'
import I from './NoteIcon.vue'
import Writer from './Writer.vue'

const props = defineProps<{
  note: Note; notes: Note[]; selected: boolean; side?: string
  fontFamily?: string; fontSize: number; roomFor: (src: string) => boolean
  callouts: CalloutStyle[]; defaultCover: string; autoComplete: boolean
}>()
const emit = defineEmits<{
  activate: []; close: []; change: [patch: Partial<Note>]; daily: [day?: string]
  tag: [tag: string]; open: [id: string]; notify: [text: string]; child: [item: Note]
}>()
const paper = computed(() => props.note.paper || '随封面')
const noteCover = computed(() => cover(props.note.cover))
const backlinks = computed(() => props.notes.filter(n => n !== props.note && references(n.body, props.note.id)))
const title = ref<HTMLTextAreaElement>()
const writer = ref<InstanceType<typeof Writer>>()
const scroll = ref<HTMLElement>()
const coverFrame = ref<HTMLButtonElement>()
const paperWash = ref<HTMLCanvasElement>()
watch([coverFrame, paperWash], ([frame, canvas], _, onCleanup) => {
  if (frame && canvas && scroll.value) onCleanup(extendCover(frame, canvas, scroll.value))
}, { flush: 'post' })
defineExpose({ id: props.note.id, title, writer })
</script>

<template>
  <div class="note-pane" :class="{ selected }" :data-paper="paper">
    <template v-if="paper === '随封面' && noteCover">
      <img class="paper-tint" :src="noteCover" alt="" draggable="false" />
      <canvas ref="paperWash" class="paper-wash" aria-hidden="true"></canvas>
    </template>
    <div v-if="side" class="pane-bar r">
      <button class="r sp" :title="'切换' + side + '侧文档'" popovertarget="split-picker" @click="emit('activate')">
        <img v-if="noteCover" :src="noteCover" alt="" draggable="false" />
        <I v-else name="file" :size="15" />
        <span class="cut">{{ label(note) }}</span><ChevronDown :size="14" />
      </button>
      <button class="square" :title="'关闭' + side + '侧文档'" @click="emit('close')"><X :size="15" /></button>
    </div>
    <div ref="scroll" class="page-scroll" @pointerdown.capture="emit('activate')" @focusin.capture="emit('activate')">
      <article :class="{ wide: note.wide ?? true }">
        <div v-if="note.day" class="r journal">
          <DatePicker :model-value="note.day" @update:model-value="emit('daily', $event)" />
          <GlassTrack actions>
            <button title="前一天" @click="emit('daily', offset(note.day, -1))"><I name="left" :size="15" /></button>
            <button @click="emit('daily')">今天</button>
            <button title="后一天" @click="emit('daily', offset(note.day, 1))"><I name="right" :size="15" /></button>
          </GlassTrack>
        </div>
        <button v-if="noteCover" ref="coverFrame" class="hero-cover" title="更换封面" popovertarget="appearance">
          <span class="cover-window">
            <img :src="noteCover" :data-cover="note.cover && note.cover in covers ? note.cover : undefined" alt="" />
          </span>
        </button>
        <div :data-font="note.font" :style="{ fontFamily, '--note-scale': fontSize / fontSizes.base }">
          <textarea ref="title" :value="note.title" rows="1" aria-label="文档标题" placeholder="无标题文档"
            @input="emit('change', { title: ($event.target as HTMLTextAreaElement).value })"
            @keydown.enter="!$event.isComposing && ($event.preventDefault(), writer?.focus())" />
          <div v-if="note.tags?.length" class="note-tags" role="group" aria-label="文档标签">
            <button v-for="tag in note.tags" :key="tag" class="tag-chip cut" @click="emit('tag', tag)">#{{ tag }}</button>
          </div>
          <Writer ref="writer" :note="note" :notes="notes" :selected="selected" :room-for="roomFor" :callouts="callouts" :default-cover="defaultCover"
            :auto-complete="autoComplete" @change="emit('change', { body: $event })"
            @open="emit('open', $event)" @notify="emit('notify', $event)" @child="emit('child', $event)" />
        </div>
        <div v-if="backlinks.length" class="references">
          <div class="subhead">引用此文档</div>
          <button v-for="n in backlinks" :key="n.id" class="cut" @click="emit('open', n.id)"><I name="quote" />{{ label(n) }}</button>
        </div>
      </article>
    </div>
  </div>
</template>
