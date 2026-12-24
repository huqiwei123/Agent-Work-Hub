class Microphone extends AudioWorkletProcessor {
  process([input]) {
    if (input[0]) this.port.postMessage(input[0])
    return true
  }
}
registerProcessor('microphone', Microphone)
