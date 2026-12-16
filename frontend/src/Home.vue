<script setup lang="ts">
import { ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import WorkspaceHeader from './WorkspaceHeader.vue'
import HomePlan from './HomePlan.vue'
import { useHub } from './store'

const s = useHub()
const prompt = ref('')
const minute = ref('')

function submit() {
  s.ask(prompt.value)
  prompt.value = ''
}
</script>
<template>
  <div class="home-frame">
    <div class="surface home">
      <WorkspaceHeader @minute="minute = $event">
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
      <HomePlan v-if="s.enabled('plan')" :minute="minute" />
    </div>
  </div>
</template>

<style scoped>
.home-frame {
  --home-inset: clamp(10px, 1.1vw, 16px);
  --curve: clamp(16px, 1.5vw, 22px);
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  padding: var(--home-inset);
  background: light-dark(#edf1f7, #2c3341);
}
.home {
  isolation: isolate;
  overflow-y: auto;
  padding-bottom: calc(36px - var(--home-inset));
  border-radius: var(--curve);
  background: var(--paper);
}
.home-frame::after {
  content: '';
  position: absolute;
  inset: var(--home-inset);
  border-radius: var(--curve);
  pointer-events: none;
  box-shadow:
    inset 1px 1px 2px light-dark(#1d355328, #030917b3),
    inset 2px 4px 9px -3px light-dark(#172d5026, #030815bf),
    inset 7px 11px 27px -7px light-dark(#17345a21, #030919b3),
    1px 1px 1px light-dark(#fff, #dbeaff50);
}
</style>
