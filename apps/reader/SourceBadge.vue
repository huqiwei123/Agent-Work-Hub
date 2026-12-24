<script setup lang="ts">
import { computed } from 'vue'
import { Bot, BrainCircuit, CodeXml, Factory, Newspaper, ScrollText } from 'lucide-vue-next'
import { recommendationByUrl, type Feed } from './feeds'

const { source } = defineProps<{ source: Pick<Feed, 'url' | 'name' | 'group' | 'icon'> }>()
const original = computed(() => recommendationByUrl.get(source.url))
// Tiles 0–323 use source-icons.webp. The next 8 × 8 sheet starts at 324.
const position = computed(() => {
  const tile = original.value?.tile
  if (tile === undefined) return
  const reading = tile >= 324
  const side = reading ? 8 : 18
  const index = reading ? tile - 324 : tile
  const offset = (index % side) * 100 / (side - 1) + '% ' + Math.floor(index / side) * 100 / (side - 1) + '%'
  return { reading, offset }
})
const symbol = computed(() => {
  const text = source.name + ' ' + source.group
  if (/factory|工厂/i.test(text)) return Factory
  if (/agent|智能体|机器人/i.test(text)) return Bot
  if (/代码|编程|开发|code|github/i.test(text)) return CodeXml
  if (/论文|研究|arxiv/i.test(text)) return ScrollText
  if (/机器学习|大模型|人工智能|machine learning|\b(ai|llm)\b/i.test(text)) return BrainCircuit
  if (/新闻|周刊|日报|资讯|news/i.test(text)) return Newspaper
})
const color = computed(() => {
  const hue = Array.from(source.name).reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 0)
  return original.value?.color || `hsl(${hue} 55% 42%)`
})
</script>

<template>
  <span v-if="position" class="source-badge logo" :class="{ reading: position.reading }" aria-hidden="true" :style="{ backgroundPosition: position.offset }" />
  <span v-else-if="source.icon" class="source-badge" aria-hidden="true"><img :src="source.icon" alt="" /></span>
  <span v-else class="source-badge generated" aria-hidden="true" :style="{ backgroundColor: color }">
    <component v-if="symbol" :is="symbol" />
    <template v-else>{{ Array.from(source.name)[0]?.toUpperCase() }}</template>
  </span>
</template>

<style scoped>
.source-badge {
  flex: none; width: 21px; height: 21px; display: grid; place-items: center; overflow: hidden;
  border-radius: 7px; background: white; outline: 1px solid var(--hair); outline-offset: -1px;
}
.logo { position: relative }
.logo::before {
  content: ''; position: absolute; inset: -1px;
  background-image: url('./source-icons.webp'); background-size: 1800% 1800%; background-position: inherit;
}
.logo.reading::before { background-image: url('./reading-icons.webp'); background-size: 800% 800%; }
img { width: 100%; height: 100%; object-fit: contain }
.generated {
  color: white; font-size: 13px; font-weight: 650;
  background-image: linear-gradient(140deg, #fff3, transparent 55%, #0002);
}
.generated svg { width: 64%; height: 64% }
</style>
