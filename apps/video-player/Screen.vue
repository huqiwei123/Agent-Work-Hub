<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { ArrowLeft, CircleAlert, FileVideo, FolderOpen, LibraryBig, ListVideo, LoaderCircle, Play, X } from 'lucide-vue-next'
import { fail, notify } from '../../packages/sdk/desk'
import { videoAccept, videoMime, type VideoQueue } from '../../packages/shared/video'
import { fileSize, speeds, type PlayerData } from './playback'
import { subtitleFile } from './subtitles'
import { usePlayback } from './usePlayback'
import ControlBar from './ControlBar.vue'
import icon from './icon.png'

const props = defineProps<{ data: PlayerData }>()
const player = usePlayback(props.data)
const {
  video, item, queue, index, source, loading, loaded, error, playing, time, duration, speed, mode, muted,
  volume, subtitles, hasCaptions, caption, toggle, select, setVisible, seek, changeSpeed, changeVolume,
} = player
const openInput = ref<HTMLInputElement>()
const subtitleInput = ref<HTMLInputElement>()
const listButton = ref<HTMLButtonElement>()
const list = ref<HTMLElement>()
const fullscreen = ref(false)
const expanded = ref(false)
const idle = ref(false)
const drag = ref(false)
let hideTimer = 0
let clickTimer = 0

function wake() {
  idle.value = false
  clearTimeout(hideTimer)
  if (playing.value && !expanded.value) hideTimer = window.setTimeout(() => { idle.value = true }, 2500)
}
watch([playing, expanded, source], wake)
watch(source, () => clearTimeout(clickTimer))

function full(value: boolean) {
  if (value === fullscreen.value) return
  fullscreen.value = value
  window.awh.request('video-fullscreen', value)
}

function library() {
  full(false)
  video.value?.pause()
  window.awh.request('video-library')
}

function back() {
  full(false)
  if (queue.value?.key) library()
  else player.close()
}

async function playlist(show: boolean) {
  expanded.value = show
  await nextTick()
  if (show) list.value?.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus()
  else listButton.value?.focus({ preventScroll: true })
}

function choose(i: number) {
  expanded.value = false
  if (i !== index.value || error.value) select(i)
  else if (!playing.value) toggle()
}

function moveSelection(event: KeyboardEvent) {
  const item = event.target
  if (!(item instanceof HTMLButtonElement)) return
  const next = event.key === 'ArrowUp' ? item.previousElementSibling
    : event.key === 'ArrowDown' ? item.nextElementSibling
    : event.key === 'Home' ? item.parentElement?.firstElementChild
    : event.key === 'End' ? item.parentElement?.lastElementChild : undefined
  if (next instanceof HTMLButtonElement) {
    event.preventDefault()
    next.focus()
  }
}

async function openFiles(files: File[]) {
  if (!files.length) return
  const videos = files.filter(f => videoMime(f.name))
  const subtitle = files.find(f => subtitleFile.test(f.name))
  if (videos.length) {
    expanded.value = false
    select(0, { key: '', index: 0, files: videos.map(file => ({ name: file.name, size: file.size, file })) })
  } else if (!subtitle || !item.value) {
    return notify(subtitle ? '请先打开视频' : '请选择 MP4、WebM、MOV、M4V、MKV 或 3GP 视频', true)
  }
  if (subtitle) {
    try { await player.addSubtitles(subtitle) } catch (e) { fail(e) }
  }
  const skipped = files.length - videos.length - Number(!!subtitle)
  if (skipped) notify('已跳过 ' + skipped + ' 个文件', true)
}
function input(event: Event) {
  const target = event.target as HTMLInputElement
  void openFiles(Array.from(target.files ?? []))
  target.value = ''
}
function drop(event: DragEvent) {
  drag.value = false
  void openFiles(Array.from(event.dataTransfer?.files ?? []))
}
function leave(event: DragEvent) {
  if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) drag.value = false
}

function clickVideo(event: MouseEvent) {
  clearTimeout(clickTimer)
  if (event.detail === 1) clickTimer = window.setTimeout(toggle, 240)
}

function key(event: KeyboardEvent) {
  const k = event.key.toLowerCase()
  if (event.defaultPrevented || event.isComposing || event.altKey) return
  if (event.ctrlKey || event.metaKey) {
    if (k === 'o') {
      event.preventDefault()
      openInput.value?.click()
    }
    return
  }
  if (!item.value) return
  wake()
  if (event.target instanceof HTMLSelectElement && event.target.matches(':open')) return
  if (k === 'escape') {
    if (expanded.value) void playlist(false)
    else full(false)
    return
  }
  if (expanded.value) return
  if (event.target instanceof HTMLSelectElement && [' ', 'home', 'end', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) return
  if (event.target instanceof HTMLInputElement && (k.startsWith('arrow') || k === 'home' || k === 'end')) {
    if (event.target.closest('.timeline') && k.startsWith('arrow')) {
      seek(time.value + (k === 'arrowleft' || k === 'arrowdown' ? -5 : 5))
      event.preventDefault()
    }
    return
  }
  if (k === ' ' && event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible')) return
  if (k === 'f') full(!fullscreen.value)
  else if (k === 'l') void playlist(true)
  else if (!loaded.value || error.value) return
  else if (k === ' ') toggle()
  else if (k === 'm') player.toggleMute()
  else if (k === 'v' && hasCaptions.value) subtitles.value = !subtitles.value
  else if (k === 'arrowleft' || k === 'arrowright') seek(time.value + (k === 'arrowleft' ? -5 : 5))
  else if (k === 'arrowup' || k === 'arrowdown') changeVolume((muted.value ? 0 : volume.value) + (k === 'arrowup' ? .05 : -.05))
  else if (k === 'home' || k === 'end') seek(k === 'home' ? 0 : duration.value)
  else if (k === '[' || k === ']') {
    const next = speeds.indexOf(speed.value) + (k === '[' ? -1 : 1)
    if (speeds[next]) changeSpeed(speeds[next])
  } else return
  event.preventDefault()
}

window.addEventListener('keydown', key)
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type === 'video-player-open') {
    const next: VideoQueue = payload
    expanded.value = false
    select(next.index, next)
  } else if (type === 'app-visibility') {
    clearTimeout(clickTimer)
    setVisible(payload)
  } else if (type === 'exit-fullscreen') fullscreen.value = false
}))
onUnmounted(() => {
  window.removeEventListener('keydown', key)
  clearTimeout(clickTimer)
  clearTimeout(hideTimer)
})
</script>

<template>
  <main class="player" @dragover.prevent="drag = !!$event.dataTransfer?.types.includes('Files')"
    @dragleave="leave" @drop.prevent="drop">
    <input ref="openInput" type="file" hidden multiple :accept="videoAccept" aria-label="选择本机视频" @change="input" />
    <input ref="subtitleInput" type="file" hidden accept=".srt,.vtt" aria-label="选择字幕文件" @change="input" />
    <section v-if="!queue || !item" class="start">
      <img :src="icon" alt="" draggable="false" />
      <h1>视频播放器</h1>
      <div class="start-actions">
        <button class="action solid" @click="openInput?.click()"><FolderOpen />打开视频</button>
        <button class="action" @click="library"><LibraryBig />文件中心</button>
      </div>
      <p>或将视频拖到这里</p>
    </section>
    <section v-else class="cinema" :class="{ idle, fullscreen }" :aria-label="item.name"
      @pointermove="wake" @pointerdown="wake" @focusin="wake">
      <div class="screen" :inert="expanded">
        <video v-if="source" :key="source.url" ref="video" :src="source.url" :aria-label="source.name"
          :loop="mode === 'repeat'" playsinline preload="auto" disablepictureinpicture
          @loadedmetadata="player.ready" @durationchange="player.measure" @timeupdate="player.update" @pause="player.paused"
          @play="playing = true" @playing="loading = false" @canplay="loading = false"
          @waiting="loading = true" @seeked="player.save" @ended="player.ended" @error="player.failed"
          @click="clickVideo" @dblclick="full(!fullscreen)" />
        <div v-if="subtitles && caption" class="caption"><span>{{ caption }}</span></div>
        <div v-if="loading" class="loading" role="status" aria-label="正在载入视频"><LoaderCircle /></div>
        <div v-if="error" class="failure" role="alert">
          <CircleAlert />
          <h2>无法播放视频</h2>
          <p>{{ error }}</p>
          <div class="line">
            <button @click="select(index)">重试</button>
            <button @click="openInput?.click()">打开其他视频</button>
          </div>
        </div>
        <header class="video-title">
          <button :title="queue.key ? '返回文件中心' : '返回播放器首页'" :aria-label="queue.key ? '返回文件中心' : '返回播放器首页'" @click="back">
            <ArrowLeft /><span>{{ queue.key ? '文件中心' : '返回' }}</span>
          </button>
          <div class="heading cut">
            <strong class="cut" :title="source?.name || item.name">{{ source?.name || item.name }}</strong>
            <small v-if="loaded && video && !error">{{ video.videoWidth }} × {{ video.videoHeight }} · {{ fileSize(item.size) }}</small>
          </div>
          <button title="打开本机视频" aria-label="打开本机视频" @click="openInput?.click()"><FolderOpen /></button>
          <button ref="listButton" title="播放列表（L）" aria-label="播放列表" :aria-expanded="expanded" @click="playlist(true)">
            <ListVideo /><span>{{ index + 1 }} / {{ queue.files.length }}</span>
          </button>
          <button v-if="fullscreen && (error || !loaded)" title="退出全屏" aria-label="退出全屏" @click="full(false)"><X /></button>
        </header>
        <ControlBar v-if="loaded && !error" :player="player" :fullscreen="fullscreen" @fullscreen="full(!fullscreen)" @captions="subtitleInput?.click()" />
      </div>
      <template v-if="expanded">
        <div class="shade" @click="playlist(false)" />
        <aside ref="list" class="playlist" aria-label="播放列表">
          <header>
            <h2>播放列表</h2><small>{{ queue.files.length }} 部</small>
            <button title="关闭播放列表" aria-label="关闭播放列表" @click="playlist(false)"><X /></button>
          </header>
          <div class="scroll" @keydown="moveSelection">
            <button v-for="(entry, i) in queue.files" :key="i" :title="entry.name" :aria-current="i === index" @click="choose(i)">
              <Play v-if="i === index" fill="currentColor" /><span v-else class="number">{{ i + 1 }}</span>
              <span class="cut">{{ entry.name }}<small>{{ fileSize(entry.size) }}</small></span>
            </button>
          </div>
        </aside>
      </template>
    </section>
    <div v-if="drag" class="drop"><FileVideo />{{ item ? '松开以播放视频或载入字幕' : '松开以播放视频' }}</div>
  </main>
</template>
