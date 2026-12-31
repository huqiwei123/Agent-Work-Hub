<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Captions, FilePlus2, ListEnd, ListVideo, Maximize, Minimize, Pause, Play, Repeat1, RotateCcw,
  SkipBack, SkipForward, Volume1, Volume2, VolumeX,
} from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { clock, speeds } from './playback'
import type { usePlayback } from './usePlayback'

const props = defineProps<{ player: ReturnType<typeof usePlayback>; fullscreen: boolean }>()
const emit = defineEmits<{ fullscreen: []; captions: [] }>()
const {
  time, duration, playing, speed, volume, muted, mode, subtitles, hasCaptions, index, queue,
  toggle, select, seek, toggleMute, changeVolume, changeSpeed,
} = props.player
const count = computed(() => queue.value!.files.length)
const effectiveVolume = computed(() => muted.value ? 0 : volume.value)
const hovering = ref<number>()
const done = computed(() => duration.value > 0 && time.value >= duration.value)
const playLabel = computed(() => done.value ? '重新播放' : playing.value ? '暂停' : '播放')
const subtitleLabel = computed(() => !hasCaptions.value ? '载入字幕' : subtitles.value ? '隐藏字幕' : '显示字幕')
const modeLabel = computed(() => mode.value === 'repeat' ? '单个循环' : mode.value === 'next' ? '列表连播' : '单个播放')
const nextMode = computed(() => mode.value === 'single' && count.value > 1 ? 'next' : mode.value === 'repeat' ? 'single' : 'repeat')
const nextLabel = computed(() => ({ single: '单个播放', next: '列表连播', repeat: '单个循环' })[nextMode.value])
function preview(e: PointerEvent) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  hovering.value = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
}
</script>

<template>
  <footer class="control-bar" aria-label="播放控制">
    <div v-if="duration" class="timeline" @pointermove="preview" @pointerleave="hovering = undefined">
      <output v-if="hovering != null" :style="{ left: 'clamp(34px, ' + hovering * 100 + '%, 100% - 34px)' }">
        {{ clock(hovering * duration) }}
      </output>
      <input type="range" aria-label="播放进度" :aria-valuetext="clock(time) + ' / ' + clock(duration)"
        min="0" :max="duration" step="0.01" :value="time" :style="{ '--filled': time / duration * 100 + '%' }"
        @input="seek(($event.target as HTMLInputElement).valueAsNumber)" />
    </div>
    <div class="transport">
      <button class="play" :title="playLabel + '（空格）'" :aria-label="playLabel" @click="toggle">
        <RotateCcw v-if="done" />
        <Pause v-else-if="playing" fill="currentColor" />
        <Play v-else fill="currentColor" />
      </button>
      <GlassTrack v-if="count > 1" class="skip" actions aria-label="切换视频">
        <button title="上一个视频" aria-label="上一个视频" :disabled="!index" @click="select(index - 1)"><SkipBack /></button>
        <button title="下一个视频" aria-label="下一个视频" :disabled="index + 1 >= count" @click="select(index + 1)"><SkipForward /></button>
      </GlassTrack>
      <div class="times"><span>{{ clock(time) }}</span><span v-if="duration" class="total"> / {{ clock(duration) }}</span></div>
      <div class="sound">
        <button :title="effectiveVolume ? '静音（M）' : '取消静音（M）'" :aria-label="effectiveVolume ? '静音' : '取消静音'" @click="toggleMute">
          <VolumeX v-if="!effectiveVolume" /><Volume1 v-else-if="effectiveVolume < .5" /><Volume2 v-else />
        </button>
        <input type="range" min="0" max="1" step=".01" aria-label="音量" :title="Math.round(effectiveVolume * 100) + '%'"
          :aria-valuetext="Math.round(effectiveVolume * 100) + '%'" :value="effectiveVolume"
          :style="{ '--filled': effectiveVolume * 100 + '%' }" @input="changeVolume(($event.target as HTMLInputElement).valueAsNumber)" />
      </div>
      <button class="mode" :aria-label="modeLabel" :title="modeLabel + '，切换为' + nextLabel"
        :class="{ enabled: mode !== 'single' }" @click="mode = nextMode">
        <Repeat1 v-if="mode === 'repeat'" /><ListVideo v-else-if="mode === 'next'" /><ListEnd v-else />
      </button>
      <button :aria-label="subtitleLabel" :title="subtitleLabel + '（SRT / VTT）'" :class="{ enabled: subtitles }"
        @click="hasCaptions ? subtitles = !subtitles : emit('captions')"><Captions /></button>
      <button v-if="hasCaptions" title="更换字幕" aria-label="更换字幕" @click="emit('captions')"><FilePlus2 /></button>
      <select class="speed" :value="speed" aria-label="播放速度" title="播放速度（[ / ]）"
        @change="changeSpeed(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="rate in speeds" :key="rate" :value="rate">{{ rate }}×</option>
      </select>
      <button :title="fullscreen ? '退出全屏（Esc）' : '全屏（F）'" :aria-label="fullscreen ? '退出全屏' : '全屏'" @click="emit('fullscreen')">
        <Minimize v-if="fullscreen" /><Maximize v-else />
      </button>
    </div>
  </footer>
</template>
