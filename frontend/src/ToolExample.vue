<script setup lang="ts">
import { ref } from 'vue'
import { Braces, CircleCheck, List, MessageSquareText } from 'lucide-vue-next'
import type { Guide } from './toolGuides'
import JsonCode from './JsonCode.vue'

defineProps<{ guide: Guide }>()
const json = ref(false)
const labels: Record<string, string> = {
  title: '标题', date: '日期', keyword: '关键词', time: '开始时间', end: '结束时间',
  originalTitle: '原标题', originalDate: '原日期', operation: '操作', original: '原文', body: '正文',
  mode: '模式', goal: '目标', unit: '单位', repeat: '重复', period: '时段', icon: '图标',
  color: '颜色', scene: '场景', kind: '类型', nodes: '节点', links: '连线', direction: '方向',
  outline: '大纲', structure: '结构', theme: '主题',
}
</script>

<template>
  <div class="example">
    <dl class="scenario">
      <div>
        <dt><span><MessageSquareText :size="16" /></span>用户请求</dt>
        <dd>{{ guide[1] }}</dd>
      </div>
      <div>
        <dt><span><CircleCheck :size="17" /></span>预期结果</dt>
        <dd>{{ guide[3] }}</dd>
      </div>
    </dl>
    <div class="arguments">
      <div class="r bar">
        <strong>示例参数</strong>
        <span class="sp" />
        <button type="button" class="r" @click="json = !json">
          <component :is="json ? List : Braces" :size="15" />{{ json ? '返回列表' : '查看 JSON' }}
        </button>
      </div>
      <JsonCode v-if="json" :text="JSON.stringify(guide[2], null, 2)" />
      <div v-else class="scroll values">
        <ol v-if="Array.isArray(guide[2].tasks)">
          <li v-for="(task, i) in guide[2].tasks" :key="i" class="r">
            <time>{{ task.time }}{{ task.end ? ' – ' + task.end : '' }}</time>
            <b class="sp">{{ task.title }}</b>
            <span>{{ task.date }}</span>
          </li>
        </ol>
        <dl v-else-if="Object.keys(guide[2]).length" class="fields">
          <div v-for="(value, key) in guide[2]" :key="key">
            <dt :title="key">{{ labels[key] || key }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
        <p v-else>此工具无需填写参数。</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.example {
  --accent: light-dark(#295dcc, #a1c1ff);
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); gap: clamp(20px, 3cqw, 36px);
  height: 100%; grid-template-rows: minmax(0, 1fr); padding-top: clamp(12px, 8cqh, 28px); line-height: 1.6;
}
dl, dd, ol { margin: 0; padding: 0 }
.scenario { padding: clamp(6px, 5cqh, 18px) 0 4px 38px; align-self: start }
.scenario > div { position: relative }
.scenario > div:first-child { padding-bottom: clamp(18px, 14cqh, 46px) }
.scenario > div:first-child::before { content: ''; position: absolute; top: 31px; bottom: 9px; left: -24px; border-left: 1px solid var(--border) }
.scenario dt { font-weight: 600 }
.scenario dt span { position: absolute; display: grid; place-items: center; top: -3px; left: -38px; width: 29px; height: 29px; border-radius: 50%; color: var(--accent); background: var(--tint) }
.scenario > div + div span { color: light-dark(#08765e, #71dfbb); background: #19b8891c }
.scenario dd { margin-top: 5px; color: var(--secondary) }
.arguments { display: flex; flex-direction: column; align-self: start; max-height: 100%; min-height: 0; border: 1px solid var(--border); border-radius: 13px; background: color-mix(in srgb, var(--paper) 50%, transparent) }
.bar, .values { padding-inline: 16px }
.bar { flex: none; min-height: clamp(42px, 17cqh, 54px); border-bottom: 1px solid var(--border) }
.bar button { color: var(--accent); font-size: 12px; gap: 5px; padding: 5px 0 }
.bar button:hover { text-decoration: underline }
.values { font-size: 13px; font-variant-numeric: tabular-nums }
li, .fields div { gap: 14px; padding-block: clamp(7px, 3.5cqh, 13px) }
.fields:has(> :nth-child(6)) div { padding-block: 7px }
li { min-height: clamp(46px, 23cqh, 72px) }
li b, li time { font-size: 14px }
li + li, .fields div + div { border-top: 1px solid var(--border) }
li time { color: var(--accent); font-weight: 600; border-right: 1px solid var(--border); padding-right: 14px }
li span, .fields dt { color: var(--secondary) }
.fields div { display: grid; grid-template-columns: 68px 1fr }
.fields dd { white-space: pre-wrap }
p { margin: 18px 0; color: var(--secondary) }
@container (max-width: 560px) or (max-height: 210px) {
  .example { padding-top: 10px; gap: 16px; font-size: 13px; line-height: 1.45 }
  .scenario { padding-top: 4px }
  .scenario dd { margin-top: 3px }
  .scenario > div:first-child { padding-bottom: 12px }
  .bar { min-height: 35px }
  li { min-height: 40px }
}
@container (max-width: 560px) {
  .bar, .values { padding-inline: 9px }
  .values, li time, li b { font-size: 12px }
  li { gap: 7px }
  li time { padding-right: 7px }
  .fields div { grid-template-columns: 52px 1fr; gap: 7px }
}
@container (max-height: 140px) {
  .example { padding-top: 8px; font-size: 12px }
  .scenario { padding: 0 }
  .scenario dt span, .scenario > div:first-child::before { display: none }
  .scenario > div:first-child { padding-bottom: 6px }
  .scenario dd { margin-top: 1px }
  .bar, li { min-height: 31px }
  li { padding-block: 4px }
}
@container (max-width: 420px) {
  .example { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto; height: auto }
}
</style>
