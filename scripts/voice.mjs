import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const version = '2.0.4'
const bundle = `sherpa-onnx-wasm-${version}-vad-asr-sense-voice-int8-silero-vad`
const url = `https://github.com/k2-fsa/sherpa-onnx/releases/download/v${version}/${bundle}.tar.bz2`
const digest = '839728551f3f3abbe05fba8e8e47e17756648298c9ac5fb59cf0f1e740ebd37b'
const target = 'frontend/public/voice/sherpa-' + version
const files = ['online-stream.js', 'asr.js', 'vad.js', 'wasm-main-vad-asr.js',
  'wasm-main-vad-asr.wasm', 'wasm-main-vad-asr.data'].map(file => 'sherpa-onnx-' + file)

if (!files.every(file => existsSync(join(target, file)))) {
  mkdirSync('build', { recursive: true })
  const temp = mkdtempSync('build/voice-')
  const archive = join(temp, 'voice.tar.bz2')
  try {
    console.log('准备本地语音识别模型（首次约 159 MiB）')
    execFileSync('curl', ['-fL', '--retry', '2', '-o', archive, url], { stdio: 'inherit' })
    if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== digest)
      throw Error('语音模型校验失败')
    execFileSync('tar', ['-xjf', archive, '-C', temp, ...files.map(file => './' + bundle + '/' + file)])
    mkdirSync(target, { recursive: true })
    for (const file of files) renameSync(join(temp, bundle, file), join(target, file))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
