<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy } from 'lucide-vue-next'
import { copyText } from '../../packages/sdk/desk'
const input = defineModel<string>({ required: true })
const background = ref('#ffffff')
function rgb(value: string) {
  if (!CSS.supports('color', value) || !/^(#|rgb|hsl|[a-z]+$)/i.test(value)) return
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = value
  ctx.fillRect(0, 0, 1, 1)
  return Array.from(ctx.getImageData(0,0,1,1).data)
}
const channels = computed(() => rgb(input.value.trim() || '#147d83'))
const result = computed(() => {
  if (!channels.value) return
  const [r,g,b,a] = channels.value
  const [red, green, blue] = [r,g,b].map(x => x / 255)
  const max = Math.max(red, green, blue), min = Math.min(red, green, blue)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const hue = !d ? 0 : max === red ? ((green - blue) / d) % 6 : max === green ? (blue - red) / d + 2 : (red - green) / d + 4
  const h = (hue * 60 + 360) % 360
  const hex = '#' + [r,g,b,...(a < 255 ? [a] : [])].map(i => i.toString(16).padStart(2,'0')).join('')
  const alpha = a < 255 ? ' / ' + Math.round(a / 255 * 1000) / 1000 : ''
  const css = 'rgb(' + [r,g,b].join(' ') + alpha + ')'
  const hsl = 'hsl(' + Math.round(h) + ' ' + Math.round(s * 100) + '% ' + Math.round(l * 100) + '%' + alpha + ')'
  return { hex, css, hsl }
})
function luminance(colors: number[]) {
  const [r,g,b] = colors.map(value => value / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}
const contrast = computed(() => {
  const fg = channels.value
  if (!fg) return 0
  const bg = rgb(background.value)!
  const ratio = fg[3] / 255
  const l1 = luminance(fg.slice(0,3).map((n, i) => n * ratio + bg[i] * (1-ratio)))
  const l2 = luminance(bg)
  return (Math.max(l1,l2) + .05) / (Math.min(l1,l2) + .05)
})
</script>
<template>
  <section class="tile studio stack">
    <div class="line">
      <input type="color" aria-label="前景色" :value="result?.hex.slice(0,7)" @input="input = ($event.target as HTMLInputElement).value" />
      <input v-model="input" class="grow mono" placeholder="#147d83" aria-label="颜色值" />
      <label class="line">背景<input v-model="background" type="color" /></label>
    </div>
    <template v-if="result">
      <div class="sample" :style="{ background, color: result.hex }">Aa<span>专注每一个细节</span></div>
      <div v-for="(v, name) in result" :key="name" class="line result-row">
        <b class="key">{{ name.toUpperCase() }}</b><code class="grow">{{ v }}</code>
        <button class="icon-btn" :title="'复制 ' + name" @click="copyText(v)"><Copy /></button>
      </div>
      <div class="line wrap"><b>对比度</b><b class="num grow">{{ contrast.toFixed(2) }} : 1</b>
        <span class="lozenge">普通文字 AA · {{ contrast >= 4.5 ? '通过' : '不足' }}</span>
        <span class="lozenge">大字 AA · {{ contrast >= 3 ? '通过' : '不足' }}</span>
      </div>
    </template>
    <p v-else class="warn">请输入有效的 HEX、RGB、HSL 或 CSS 颜色名称。</p>
  </section>
</template>
<style scoped>
input[type=color] { width: 46px; height: 44px }
.sample { border: 1px solid var(--border); border-radius: 12px; text-align: center; padding: 30px; font-size: 64px; font-weight: 700 }
.sample span { display: block; font-size: 16px; font-weight: 450 }
</style>
