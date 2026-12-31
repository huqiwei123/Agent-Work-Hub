import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { messageOf, notify } from '../../packages/sdk/desk'
import type { VideoItem, VideoQueue, VideoSource } from '../../packages/shared/video'
import { clock, remember, resumable, type PlayerData, type Position } from './playback'
import { readSubtitles, type Cue } from './subtitles'

type Item = VideoItem & { file?: File; last?: Position; captions?: Cue[]; hideCaptions?: boolean }
type Queue = Omit<VideoQueue, 'files'> & { files: Item[] }

export function usePlayback(data: PlayerData) {
  const video = ref<HTMLVideoElement>()
  const queue = shallowRef<Queue>()
  const index = ref(0)
  const item = computed(() => queue.value?.files[index.value])
  const source = shallowRef<VideoSource>()
  const error = ref('')
  const loading = ref(false)
  const loaded = ref(false)
  const playing = ref(false)
  const duration = ref(0)
  const time = ref(0)
  const volume = ref(1)
  const muted = ref(false)
  const speed = ref(1)
  const mode = ref<'single' | 'next' | 'repeat'>('single')
  const subtitles = ref(false)
  const caption = ref('')
  const hasCaptions = ref(false)
  let track: TextTrack | undefined
  let visible = false
  let autoplay = false
  let generation = 0
  let saved = 0

  function save() {
    const active = source.value
    const el = video.value
    if (!item.value || !active || !el || !duration.value || error.value) return
    saved = el.ended ? 0 : el.currentTime
    item.value.last = { time: saved, version: active.version }
    if (active.version) remember(data, active.version, saved, duration.value)
  }

  function stop() {
    generation++
    save()
    if (item.value && hasCaptions.value) item.value.hideCaptions = !subtitles.value
    if (track) track.oncuechange = null
    track = undefined
    caption.value = ''
    hasCaptions.value = subtitles.value = false
    const el = video.value
    if (el) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
    if (source.value?.url.startsWith('blob:')) URL.revokeObjectURL(source.value.url)
    source.value = undefined
    time.value = duration.value = saved = 0
    loading.value = playing.value = loaded.value = false
    error.value = ''
  }

  async function load() {
    const list = queue.value
    const next = item.value
    if (!list || !next || !visible) return
    loading.value = true
    const token = generation
    try {
      const selected = next.file
        ? { url: URL.createObjectURL(next.file), name: next.name, version: '' }
        : await window.awh.builtin('videoSource', { key: list.key, index: index.value })
      if (token === generation) source.value = selected
    } catch (e) {
      if (token !== generation) return
      error.value = messageOf(e)
      loading.value = false
    }
  }

  function select(i: number, list = queue.value) {
    if (!list?.files[i]) return
    stop()
    if (queue.value?.key && list.key !== queue.value.key) window.awh.request('video-release', queue.value.key)
    if (list !== queue.value) mode.value = 'single'
    queue.value = list
    index.value = i
    autoplay = true
    void load()
  }

  function setVisible(show: boolean) {
    if (visible === show) return
    visible = show
    if (show) void load()
    else {
      autoplay = false
      stop()
    }
  }

  function close() {
    stop()
    if (queue.value?.key) window.awh.request('video-release', queue.value.key)
    queue.value = undefined
  }
  onUnmounted(stop)

  function install(cues: Cue[]) {
    const el = video.value
    if (!el) return
    caption.value = ''
    track ??= el.addTextTrack('subtitles')
    track.mode = 'hidden'
    const old = track.cues
    while (old?.length) track.removeCue(old[old.length - 1])
    track.oncuechange = () => {
      caption.value = Array.from(track?.activeCues ?? [], cue => (cue as VTTCue).text).join('\n')
    }
    for (const cue of cues) track.addCue(new VTTCue(cue.start, cue.end, cue.text))
    hasCaptions.value = subtitles.value = true
  }

  async function addSubtitles(file: File) {
    const current = item.value
    if (!current) return
    const cues = await readSubtitles(file)
    if (current !== item.value) return
    current.captions = cues
    current.hideCaptions = false
    if (loaded.value) install(cues)
    notify('已载入字幕 · ' + file.name)
  }

  async function play() {
    const el = video.value
    if (!el || error.value || !visible) return
    try {
      await el.play()
    } catch (e) {
      if (el !== video.value || !visible || (e instanceof DOMException && e.name === 'AbortError')) return
      loading.value = false
      if (!el.error) notify('请点击播放按钮继续')
    }
  }

  function toggle() {
    const el = video.value
    if (!el || !loaded.value) return
    if (el.paused) void play()
    else el.pause()
  }

  function measure() {
    // Some recorded WebM files report an unknown duration until the final frame.
    const value = video.value?.duration
    duration.value = value && Number.isFinite(value) && value > 0 ? value : 0
  }

  function ready() {
    const el = video.value
    const current = item.value
    const active = source.value
    if (!el || !active || !current) return
    if (!el.videoWidth) {
      failed()
      return
    }
    measure()
    loaded.value = true
    el.volume = volume.value
    el.muted = muted.value
    el.playbackRate = speed.value
    const previous = current.last?.version === active.version ? current.last.time
      : data.positions.find(p => p.version === active.version)?.time ?? 0
    if (resumable(previous, el.duration)) {
      time.value = saved = el.currentTime = previous
      if (autoplay) notify('从 ' + clock(previous) + ' 继续播放')
    }
    if (current.captions) {
      install(current.captions)
      subtitles.value = !current.hideCaptions
    }
    if (autoplay) void play()
  }

  function update() {
    const el = video.value
    if (!el || !loaded.value) return
    time.value = el.currentTime
    if (duration.value && Math.abs(time.value - saved) >= 8) save()
  }

  function paused() {
    playing.value = false
    save()
  }

  function ended() {
    save()
    if (mode.value === 'next' && queue.value?.files[index.value + 1]) select(index.value + 1)
  }

  function failed() {
    if (!source.value) return
    playing.value = loading.value = false
    video.value?.pause()
    error.value = video.value?.error?.code === MediaError.MEDIA_ERR_NETWORK
      ? '文件已变化或无法读取，请从文件中心重新选择。'
      : '无法解码此视频，请检查文件是否完整，或尝试 H.264 编码的 MP4。'
  }

  function seek(to: number) {
    if (!video.value || !duration.value) return
    time.value = video.value.currentTime = Math.max(0, Math.min(duration.value, to))
  }

  function changeVolume(to: number) {
    volume.value = Math.max(0, Math.min(1, to))
    muted.value = false
    if (video.value) {
      video.value.volume = volume.value
      video.value.muted = false
    }
  }

  function toggleMute() {
    if (!volume.value) changeVolume(.5)
    else if (video.value) video.value.muted = muted.value = !muted.value
  }

  function changeSpeed(value: number) {
    speed.value = value
    if (video.value) video.value.playbackRate = value
  }

  return {
    video, queue, index, item, source, playing, error, loaded, loading, duration, time, volume, muted, speed, mode,
    caption, hasCaptions, subtitles, setVisible, close, select, addSubtitles, ready, measure, update, paused,
    ended, failed, save, toggle, seek, changeVolume, toggleMute, changeSpeed,
  }
}
