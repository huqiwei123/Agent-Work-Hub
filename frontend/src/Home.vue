<script setup lang="ts">
import { computed, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import WidgetBoard from './WidgetBoard.vue'
import { useHub } from './store'
import { backgrounds } from './backgrounds'
const s = useHub(),
  background = computed(() => backgrounds.find((item) => item.id === s.appearance.background)),
  prompt = ref(''),
  hour = new Date().getHours()
const date = computed(() =>
  new Date(s.today + 'T12:00:00')
    .toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    })
    .replace(/([年月日])/g, ' $1 ')
)
function submit() {
  s.ask(prompt.value)
  prompt.value = ''
}
</script>
<template>
  <div class="surface home">
    <div class="hero">
      <img
        v-if="background?.src"
        class="land"
        :class="{ panorama: background.id !== 'mountains' }"
        :src="background.src"
        alt=""
      />
      <h1>
        {{ hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好' }}，{{
          s.user
        }}
      </h1>
      <div class="r date">{{ date }}</div>
      <form class="ask" @submit.prevent="submit">
        <I class="blue" name="spark" :size="24" />
        <input
          v-model="prompt"
          placeholder="让 AI 帮你查找任务、整理待办或安排今天的工作…"
          aria-label="向助手提问"
        />
        <button type="button" title="查找任务" @click="s.show('search')">
          <I name="search" :size="20" />
        </button>
        <button class="send" title="发送"><I name="arrow" :size="21" /></button>
      </form>
    </div>
    <WidgetBoard />
  </div>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  overflow: clip;
  padding-bottom: 0;
}
.hero {
  flex: none;
}
</style>
