<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ArrowLeftRight, Copy, Download, Eraser, FileInput, RefreshCw, Wand2 } from 'lucide-vue-next'
import { copyText, exportAs, fail, messageOf, pickFiles, readText } from '../../packages/sdk/desk'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { parseExact, presets, transform, type Transform } from './transforms'
import JsonTree from './JsonTree.vue'

const { tool } = defineProps<{ tool: Transform }>()
const input = defineModel<string>({ required: true })
const modes = computed(() => presets[tool].modes)
const options = reactive({ mode: 0, indent: 2, find: 'AWH', replacement: 'Agent Work Hub', amount: 5 })
const serial = ref(0)
const output = computed(() => {
  void serial.value
  try { return { text: transform(tool, input.value, options), error: '' } }
  catch (e) { return { text: '', error: messageOf(e) } }
})
const json = computed(() => tool === 'json' && options.mode === 3 && output.value.text ? parseExact(output.value.text) : undefined)
const reversible = ['yaml','toml','csv','base64','url','unicode','html','hex','escape'].includes(tool)
function sample() {
  options.mode = 0
  input.value = presets[tool].sample
}
function swap() {
  if (!output.value.text) return
  input.value = output.value.text
  if (reversible) options.mode ^= 1
}
function download() {
  const ext = tool === 'json' || (['csv','yaml','toml'].includes(tool) && options.mode) ? 'json'
    : ['csv','xml','sql','yaml','toml'].includes(tool) ? tool : 'txt'
  exportAs('AWH-' + tool + '.' + ext, output.value.text)
}
async function open() {
  try {
    const [file] = await pickFiles('.txt,.json,.yml,.yaml,.toml,.csv,.xml,.md,.js,.ts,.html,.log,.sql')
    if (file) input.value = await readText(file, 3)
  } catch (e) { fail(e) }
}
if (input.value && ['yaml','toml','csv'].includes(tool) && !/^\s*[[{]/.test(input.value)) options.mode = 1
if (tool === 'unicode' && input.value.includes('\\u')) options.mode = 1
</script>

<template>
  <div class="work-options line wrap">
    <GlassTrack v-if="modes.length > 1 && modes.length <= 4" class="toggle-set">
      <button v-for="(m, i) in modes" :key="m" :aria-pressed="options.mode === i" @click="options.mode = i">{{ m }}</button>
    </GlassTrack>
    <select v-if="modes.length > 4" v-model.number="options.mode" aria-label="转换方式">
      <option v-for="(m,i) in modes" :key="m" :value="i">{{ m }}</option>
    </select>
    <template v-if="tool === 'replace'">
      <input v-model="options.find" class="grow" placeholder="查找内容" />
      <input v-model="options.replacement" class="grow" placeholder="替换为" />
    </template>
    <select v-if="['json','xml','yaml','sql'].includes(tool)" v-model.number="options.indent" aria-label="缩进">
      <option :value="2">2 空格</option><option :value="4">4 空格</option>
    </select>
    <template v-if="tool === 'uuid'">
      <label class="line">数量<input v-model.number="options.amount" min="1" max="1000" type="number" /></label>
      <button class="action solid" @click="serial++"><RefreshCw />重新生成</button>
    </template>
  </div>
  <div class="panes" :class="{ single: tool === 'uuid' }">
    <section v-if="tool !== 'uuid'" class="tile code-pane">
      <div class="line pane-title">
        <b>输入</b><small class="grow">{{ input.length }} 字符</small>
        <button class="line example" @click="sample"><Wand2 />示例</button>
        <button class="icon-btn small" title="打开文件" @click="open"><FileInput /></button>
        <button class="icon-btn small" title="清空" @click="input = ''"><Eraser /></button>
      </div>
      <textarea v-model="input" spellcheck="false" aria-label="输入" :placeholder="tool === 'cron' ? '分 时 日 月 星期，或在开头加秒' : '粘贴或输入内容…'" />
    </section>
    <section class="tile code-pane">
      <div class="line pane-title">
        <b>输出</b><small v-if="output.text">{{ output.text.length }} 字符</small><span class="grow" />
        <button v-if="tool !== 'uuid'" class="icon-btn small" :title="reversible ? '交换输入和输出' : '用结果替换输入'" :disabled="!output.text" @click="swap"><ArrowLeftRight /></button>
        <button class="icon-btn small" title="保存结果" :disabled="!output.text" @click="download"><Download /></button>
        <button class="action" :disabled="!output.text" @click="copyText(output.text)"><Copy />复制</button>
      </div>
      <p v-if="output.error" class="warn tool-error" role="alert">{{ output.error }}</p>
      <div v-else-if="json !== undefined" class="tree scroll mono"><JsonTree :value="json" path="$" name="$" :depth="0" /></div>
      <textarea v-else :value="output.text" placeholder="结果会显示在这里" readonly spellcheck="false" aria-label="输出" />
    </section>
  </div>
</template>

<style scoped>
.work-options input[type=number] { width: 95px }
.tree { font-size: 13px; padding: 12px 16px; flex: 1 }
</style>
