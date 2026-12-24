<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { useHub } from './store'

const props = defineProps<{ field?: HTMLTextAreaElement | HTMLInputElement }>()
const active = defineModel<boolean>({ required: true })
const s = useHub()
const status = ref('')
const preview = ref('')
const seconds = ref(0)
let worker: Worker | undefined
let stream: MediaStream | undefined
let context: AudioContext | undefined
let timer = 0
let timeout = 0

function releaseMic() {
  clearInterval(timer)
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  void context?.close()
  context = undefined
}
function cancel() {
  if (!worker) return
  window.removeEventListener('keydown', escape, true)
  window.removeEventListener('blur', cancel)
  clearTimeout(timeout)
  releaseMic()
  worker.terminate()
  worker = undefined
  active.value = false
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  cancel()
  props.field?.focus()
}
watch(() => [s.active, s.page, s.modal], cancel)
onBeforeUnmount(cancel)

function fail(reason: string) {
  cancel()
  s.toast(reason)
}
function finish() {
  if (!stream) return
  status.value = '正在转写…'
  releaseMic()
  worker?.postMessage(null)
  timeout = window.setTimeout(() => fail('转写超时，请重新输入'), 20000)
}
async function listen(session: Worker) {
  try {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    })
    if (worker !== session) {
      mic.getTracks().forEach(track => track.stop())
      return
    }
    stream = mic
    const audio = new AudioContext({ sampleRate: 16000 })
    context = audio
    await audio.audioWorklet.addModule('./voice/microphone.js')
    if (worker !== session) return
    const capture = new AudioWorkletNode(audio, 'microphone', { numberOfOutputs: 0 })
    capture.port.onmessage = ({ data }) => {
      if (worker === session && stream) session.postMessage(data, [data.buffer])
    }
    audio.createMediaStreamSource(mic).connect(capture)
    await audio.resume()
    if (worker !== session) return
    mic.getAudioTracks()[0].onended = finish
    window.addEventListener('blur', cancel)
    status.value = ''
    timer = window.setInterval(() => {
      if (++seconds.value >= 60) finish()
    }, 1000)
  } catch (error) {
    if (worker !== session) return
    fail(error instanceof DOMException && error.name === 'NotAllowedError'
      ? '请在系统隐私设置中允许麦克风访问'
      : '无法启动麦克风，请检查输入设备')
  }
}
function start() {
  const field = props.field
  if (!field || worker) return
  const { value, selectionStart, selectionEnd } = field
  const session = new Worker('./voice/recognize.js')
  worker = session
  active.value = true
  seconds.value = 0
  preview.value = ''
  status.value = '正在加载语音模型…'
  window.addEventListener('keydown', escape, true)
  const unavailable = () => {
    if (worker === session) fail('无法加载本地语音模型，请重试')
  }
  session.onerror = unavailable
  timeout = window.setTimeout(unavailable, 20000)
  session.onmessage = async ({ data }) => {
    if (worker !== session) return
    if (data.error) return unavailable()
    if (data.ready) {
      clearTimeout(timeout)
      if (document.hidden) return cancel()
      status.value = '正在开启麦克风…'
      return listen(session)
    }
    preview.value = data.text
    if (!data.done) return
    cancel()
    await nextTick()
    if (props.field !== field || !field.isConnected || field.value !== value) return
    field.focus()
    if (!data.text) return s.toast('没有听清，请再试一次')
    field.setRangeText(data.text, selectionStart ?? value.length, selectionEnd ?? value.length, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
}
</script>

<template>
  <button v-if="!active" class="mic" type="button" title="语音输入" aria-label="语音输入"
    @mousedown.prevent @click="start"><I name="mic" :size="19" /></button>
  <div v-else class="r listening" role="group" aria-label="语音输入">
    <button type="button" title="取消语音输入" @click="cancel"><I name="close" :size="16" /></button>
    <span class="sp cut" role="status">{{ status || preview || '正在听' }}</span>
    <template v-if="!status">
      <time>0:{{ String(seconds).padStart(2, '0') }}</time>
      <button type="button" class="done" title="完成语音输入" @click="finish"><I name="check" :size="18" /></button>
    </template>
  </div>
</template>

<style scoped>
.mic, .listening button {
  display: grid;
  place-items: center;
  height: 34px;
  width: 34px;
  border-radius: 50%;
  flex: none;
  color: var(--secondary);
}
.mic:hover, .listening button:hover {
  color: var(--blue);
  background: var(--tint);
}
.listening {
  width: 100%;
  gap: 9px;
  font-size: 14px;
}
.listening .cut {
  text-align: left;
  direction: rtl;
  unicode-bidi: plaintext;
}
time {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
time::before {
  content: '';
  display: inline-block;
  margin-right: 6px;
  width: 7px;
  height: 7px;
  background: #ed5364;
  border-radius: 50%;
}
.listening .done {
  background: var(--blue);
  color: white;
}
</style>
