<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Copy, Eraser, Wand2 } from 'lucide-vue-next'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { copyText } from '../../packages/sdk/desk'
import RegexWorker from './regex.worker?worker&inline'
import type { RegexOutput } from './regex.worker'

const input = defineModel<string>({ required: true })
const pattern = ref('')
const flags = ref(['g', 'u'])
const modes = { g: '全部匹配', i: '忽略大小写', m: '多行', s: '点号含换行', u: 'Unicode' }
const replacement = ref('')
const tab = ref('匹配')
const busy = ref(false)
const results = ref<RegexOutput>({ matches: [], output: '' })
const matches = computed(() => results.value.matches)
const output = computed(() => tab.value === '替换' ? results.value.output :
  matches.value.map(m => input.value.slice(m.start, m.end)).join('\n'))
function sample() {
  pattern.value = '(AWH)-(\\d+)'
  input.value = 'AWH-42  改进交互\nAWH-57  检查导入\nAWH-68  整理笔记'
  flags.value = ['g', 'u']
  replacement.value = '#$2'
}
watch([input, pattern, () => flags.value.join(''), replacement], ([text, expr, opts, replace], _, cleanup) => {
  busy.value = false
  results.value = { matches: [], output: '' }
  if (!expr) return
  if (text.length > 200000) {
    results.value.error = '请输入 20 万字符以内的文本'
    return
  }
  busy.value = true
  let worker: Worker | undefined
  let timer: number
  function finish(value: RegexOutput) {
    results.value = value
    busy.value = false
    stop()
  }
  function stop() {
    clearTimeout(timer)
    worker?.terminate()
  }
  timer = window.setTimeout(() => {
    try {
      worker = new RegexWorker()
      worker.onmessage = e => finish(e.data)
      worker.onerror = () => finish({ matches: [], output: '', error: '匹配失败，请检查表达式' })
      worker.postMessage({ text, pattern: expr, flags: opts, replacement: replace })
      timer = window.setTimeout(() => finish({ matches: [], output: '', error: '匹配超时，已停止计算' }), 800)
    } catch (e) { finish({ matches: [], output: '', error: (e as Error).message }) }
  }, 150)
  cleanup(stop)
})
</script>

<template>
  <div class="line wrap">
    <input v-model="pattern" maxlength="1600" class="expr mono grow" placeholder="正则表达式，不含两侧的 /" aria-label="正则表达式" spellcheck="false" />
    <label v-for="(name, id) in modes" :key="id" class="line tight" :title="name">
      <input v-model="flags" type="checkbox" :value="id" :aria-label="name" />{{ id }}
    </label>
  </div>
  <div class="panes">
    <section class="tile code-pane">
      <div class="line pane-title">
        <b class="grow">测试文本</b>
        <button class="example line" @click="sample"><Wand2 />示例</button>
        <button class="icon-btn small" title="清空" @click="input = ''"><Eraser /></button>
      </div>
      <textarea v-model="input" aria-label="测试文本" placeholder="输入待匹配的文本…" spellcheck="false" />
    </section>
    <section class="tile code-pane">
      <div class="line pane-title">
        <GlassTrack class="toggle-set">
          <button v-for="mode in ['匹配','捕获组','替换']" :key="mode" :aria-pressed="tab === mode" @click="tab = mode">{{ mode }}</button>
        </GlassTrack>
        <small class="grow">{{ busy ? '计算中…' : matches.length + ' 项' }}</small>
        <button class="icon-btn small" :disabled="!output" title="复制结果" @click="copyText(output)"><Copy /></button>
      </div>
      <input v-if="tab === '替换'" v-model="replacement" class="replacement mono" placeholder="替换为，支持 $1、$2 等" aria-label="替换为" maxlength="1600" />
      <p v-if="results.error" role="alert" class="tool-error warn">{{ results.error }}</p>
      <div v-else-if="!busy && tab === '匹配'" class="scroll preview-text mono"><template v-for="(m,n) in matches" :key="n">{{ input.slice(matches[n-1]?.end || 0, m.start) }}<mark>{{ input.slice(m.start, m.end) || '∅' }}</mark></template>{{ input.slice(matches.at(-1)?.end || 0) }}</div>
      <div v-else-if="!busy && tab === '捕获组'" class="scroll groups">
        <section v-for="(m,n) in matches" :key="n" class="stack">
          <small class="subtle">匹配 {{ n + 1 }} · {{ m.start }} – {{ m.end }}</small>
          <div v-for="(v,i) in [input.slice(m.start,m.end), ...m.captures]" :key="i" class="line mono">
            <b>{{ '$' + i }}</b><span>{{ v ?? '未匹配' }}</span>
          </div>
        </section>
      </div>
      <textarea v-else-if="tab === '替换'" readonly :value="output" aria-label="替换预览" />
    </section>
  </div>
</template>

<style scoped>
.expr { min-width: 160px }
.replacement { margin: 12px; width: calc(100% - 24px) }
.preview-text, .groups section { padding: 16px 18px; font-size: 13px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere }
.groups section { border-bottom: 1px solid var(--border); gap: 4px }
.groups b { color: var(--muted); flex-shrink: 0 }
mark { color: var(--ink); background: color-mix(in srgb, var(--blue) 26%, transparent); border-radius: 3px }
mark:nth-child(even) { background: #f0b75355 }
</style>
