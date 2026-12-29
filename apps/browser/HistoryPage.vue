<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Globe, History, Search, Trash2, X } from 'lucide-vue-next'
import type { BrowserCommand, BrowserVisit } from '../../packages/shared/browser'

const props = defineProps<{ visits: BrowserVisit[] }>()
const emit = defineEmits<{ run: [command: BrowserCommand] }>()
const search = ref('')
const list = ref<HTMLElement>()
const limit = ref(100)
const date = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const matches = computed(() => {
  const term = search.value.trim().toLowerCase()
  return term ? props.visits.filter(row => row.title.toLowerCase().includes(term) || row.url.toLowerCase().includes(term)) : props.visits
})
const groups = computed(() => {
  const days = new Map<string, BrowserVisit[]>()
  for (const row of matches.value.slice(0, limit.value)) {
    const day = date.format(row.time)
    if (!days.has(day)) days.set(day, [])
    days.get(day)!.push(row)
  }
  return days
})
watch(search, () => {
  limit.value = 100
  list.value?.scrollTo(0, 0)
})
</script>

<template>
  <main class="history">
    <div class="heading">
      <div class="line">
        <History class="accent" />
        <h1 class="grow">历史记录</h1>
        <button class="line clear" :disabled="!visits.length" @click="emit('run', 'clearHistory')">
          <Trash2 />清空历史记录
        </button>
      </div>
      <div class="bar line">
        <Search />
        <input v-model="search" aria-label="搜索历史记录" placeholder="搜索网页标题或网址" autocomplete="off"
          spellcheck="false" @keydown.esc="search = ''" />
        <button v-if="search" class="icon-btn small" title="清除搜索" @click="search = ''"><X /></button>
      </div>
    </div>
    <div ref="list" class="scroll visits">
      <div v-if="!matches.length" class="empty" role="status">
        <Search v-if="visits.length" /><History v-else />
        {{ visits.length ? '没有找到匹配的网页' : '暂无历史记录' }}
      </div>
      <section v-for="[day, rows] in groups" :key="day">
        <h2>{{ day }}</h2>
        <div class="sheet">
          <div v-for="row in rows" :key="row.id" class="visit line">
            <button class="open grow line" :title="row.url" @click="emit('run', { openVisit: row.id })">
              <time>{{ time.format(row.time) }}</time>
              <span class="site"><Globe /></span>
              <span class="details grow">
                <b class="cut" dir="auto">{{ row.title || '未命名网页' }}</b>
                <span class="cut" dir="ltr">{{ row.url }}</span>
              </span>
            </button>
            <button class="icon-btn small remove" title="删除记录" :aria-label="'删除记录 ' + (row.title || row.url)"
              @click="emit('run', { removeVisit: row.id })"><X /></button>
          </div>
        </div>
      </section>
      <button v-if="matches.length > limit" class="more" @click="limit += 100">显示更多记录</button>
    </div>
  </main>
</template>

<style scoped>
.history { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--ground);
  --gutter: max(18px, (100% - 810px) / 2) }
.heading { padding: 26px var(--gutter) 12px }
h1 { font-size: 21px; margin: 0; letter-spacing: .02em }
.bar { height: 40px; margin: 18px 0 0 }
.clear { color: var(--muted); font-size: 13px; gap: 6px; padding: 7px }
.clear svg { width: 15px; height: 15px }
.clear:enabled:hover, .remove:hover { color: var(--warn) }
.visits { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--gutter) 28px }
h2 { font-size: 13px; font-weight: 550; color: var(--muted); margin: 15px 0 10px 2px }
section + section { margin-top: 24px }
.sheet { background: var(--paper); border: 1px solid var(--border); border-radius: 14px; overflow: hidden }
.visit { padding: 0 14px; gap: 6px }
.visit + .visit { border-top: 1px solid var(--hair) }
.visit:hover, .visit:focus-within { background: var(--tint) }
.open { padding: 12px 0; text-align: left; gap: 14px; min-width: 0 }
time, .details span { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums }
.site { display: grid; place-items: center; flex: none; width: 32px; height: 32px;
  background: var(--tint); color: var(--blue); border-radius: 10px }
.site svg { width: 17px }
.details { display: grid; gap: 3px; min-width: 0 }
.details b { font-weight: 550; font-size: 14px }
.remove { color: var(--muted) }
.more { display: block; margin: 20px auto 0; color: var(--blue) }
.empty { display: grid; justify-items: center; gap: 14px; margin-top: 16vh; color: var(--muted) }
.empty svg { width: 36px; height: 36px; opacity: .6 }
</style>
