<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Copy, FileInput, X } from 'lucide-vue-next'
import { copyText, fail, notify, pickFiles } from '../../packages/sdk/desk'

const input = defineModel<string>({ required: true })
const file = ref<File>()
const busy = ref(false)
const expected = ref('')
const results = ref<{ algo: string; value: string }[]>([])
const matches = computed(() => results.value.find(item => item.value === expected.value.toLowerCase().replace(/\s/g,'')))
let version = 0
function select(f?: File) {
  if (f && f.size > 100 * 1024 * 1024) return notify('请选择 100 MB 以内的文件', true)
  file.value = f
}
watch([input,file], async () => {
  const step = ++version
  busy.value = true
  results.value = []
  try {
    const buf = file.value ? await file.value.arrayBuffer() : new TextEncoder().encode(input.value)
    const rows = []
    for (const algo of ['SHA-256','SHA-384','SHA-512']) {
      if (version !== step) return
      const hash = await crypto.subtle.digest(algo, buf)
      rows.push({ algo, value: Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('') })
    }
    if (version === step) results.value = rows
  } catch (e) { fail(e) } finally { if (version === step) busy.value = false }
}, { immediate: true })
</script>
<template>
  <section class="tile stack studio" @dragover.prevent @drop.prevent="select($event.dataTransfer?.files[0])">
    <div class="line wrap"><b class="grow cut">{{ file?.name || '文本' }}</b>
      <button v-if="file" class="icon-btn" title="移除文件" @click="select()"><X /></button>
      <button class="action" @click="pickFiles('').then(files => files.length && select(files[0]))"><FileInput />选择文件</button>
    </div>
    <textarea v-if="!file" v-model="input" rows="5" spellcheck="false" class="mono" placeholder="输入文本，或拖入文件…" />
    <input v-model="expected" placeholder="粘贴预期的校验和以比较" />
    <p v-if="busy" class="subtle">正在计算…</p>
    <p v-else-if="expected.trim()" :class="matches ? 'accent' : 'warn'">{{ matches ? matches.algo + ' 一致' : '结果不匹配' }}</p>
    <div v-for="item in results" :key="item.algo" class="line result-row">
      <b class="key">{{ item.algo }}</b><code class="grow">{{ item.value }}</code>
      <button class="icon-btn" :title="'复制 ' + item.algo" @click="copyText(item.value)"><Copy /></button>
    </div>
  </section>
</template>
