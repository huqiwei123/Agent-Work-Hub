<script setup lang="ts">
import { ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import { useHub } from './store'

const s = useHub()
const prompt = ref('')

function submit() {
  s.ask(prompt.value)
  prompt.value = ''
}
</script>
<template>
  <div class="surface home">
    <WorkspaceHeader>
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
    </WorkspaceHeader>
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
