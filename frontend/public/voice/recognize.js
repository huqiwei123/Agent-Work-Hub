// Keep the decoder and the recording in one short-lived worker.
const runtime = './sherpa-2.0.4/'
const rate = 16000
self.Module = {
  locateFile: name => runtime + name,
  onRuntimeInitialized: ready,
  onAbort: () => self.postMessage({ error: true }),
}
importScripts(
  runtime + 'sherpa-onnx-online-stream.js',
  runtime + 'sherpa-onnx-asr.js',
  runtime + 'sherpa-onnx-vad.js',
  runtime + 'sherpa-onnx-wasm-main-vad-asr.js',
)

function ready() {
  const recognizer = new SherpaOnnx.OfflineRecognizer({
    modelConfig: {
      debug: 0,
      tokens: './tokens.txt',
      senseVoice: { model: './sense-voice.onnx', language: 'zh', useInverseTextNormalization: 1 },
    },
  }, Module)
  const vad = SherpaOnnx.createVad(Module, {
    sileroVad: {
      model: './silero_vad.onnx', threshold: 0.45, minSpeechDuration: 0.16,
      minSilenceDuration: 0.55, maxSpeechDuration: 12, windowSize: 512,
    },
    sampleRate: rate, numThreads: 1, provider: 'cpu',
  })
  const input = vad.createStream()
  // Keep up to one minute of audio so a late VAD trigger cannot cut off a soft first syllable.
  const recording = new Float32Array(rate * 60)
  let length = 0
  let lastEnd = 0
  let text = ''
  let nextPreview = rate * 1.4
  let elapsed = 0

  function decode({ start, samples }, final) {
    if (!samples.length) return ''
    const from = Math.max(lastEnd, start - rate * 0.4)
    const to = Math.min(length, start + samples.length + rate * 0.12)
    if (to <= from) return ''
    if (final) lastEnd = to
    const stream = recognizer.createStream()
    try {
      stream.acceptWaveform(rate, recording.subarray(from, to))
      recognizer.decode(stream)
      return recognizer.getResult(stream).text.trim()
    } finally {
      stream.free()
    }
  }

  self.onmessage = ({ data }) => {
    const done = data === null
    if (!done) {
      data = data.subarray(0, recording.length - length)
      if (!data.length) return
      recording.set(data, length)
      length += data.length
    }
    // Drain the last VAD window even if the user stops mid-syllable.
    input.acceptWaveform(rate, done ? new Float32Array(rate * 0.7) : data)
    while (vad.isReady(input)) vad.process(input)
    if (done) vad.flush(input)
    while (!vad.isEmpty(input)) {
      text += decode(vad.front(input), true)
      vad.pop(input)
      elapsed = 0
      nextPreview = rate * 1.4
      if (!done) self.postMessage({ text })
    }
    if (done) return self.postMessage({ text, done: true })

    // Only completed utterances become part of the draft. Space out provisional re-decodes.
    if (!vad.isDetected(input)) return
    elapsed += data.length
    if (elapsed >= nextPreview) {
      const preview = decode(vad.currentSegment(input), false)
      if (preview) self.postMessage({ text: text + preview })
      nextPreview *= 2
    }
  }
  self.postMessage({ ready: true })
}
