<script setup lang="ts">
import { computed } from 'vue'
import { Check, Compass, Plus } from 'lucide-vue-next'
import Portrait from './Portrait.vue'
import type { Subscription } from './state'
import { findTopics, topics, type Recommendation } from './discovery'

const props = defineProps<{ authors: Subscription[]; query: string; topic?: string }>()
defineEmits<{ open: [handle: string]; subscribe: [account: Recommendation]; author: [id: string] }>()
const total = topics.reduce((n, t) => n + t.accounts.length, 0)
const results = computed(() => findTopics(props.query, props.topic))
const subscribed = computed(() => new Map(props.authors.map(a => [a.handle.toLowerCase(), a])))
</script>

<template>
  <div v-if="!query.trim() && !topic" class="banner r">
    <div class="sp">
      <h2>发现值得关注的博主</h2>
      <p>{{ topics.length }} 个主题 · {{ total }} 个精选账号</p>
    </div>
    <Compass :size="68" :stroke-width="1.2" aria-hidden="true" />
  </div>
  <section v-for="t in results" :key="t.title">
    <h3>{{ t.title }} <small class="muted">{{ t.accounts.length }}</small></h3>
    <div class="cards">
      <div v-for="a in t.accounts" :key="a.handle" class="account">
        <div class="r x-gap">
          <Portrait :author="subscribed.get(a.handle.toLowerCase()) || a" :size="38" />
          <button class="sp" :title="'在 X 查看 @' + a.handle" @click="$emit('open', a.handle)">
            <b class="cut">{{ a.name }}</b>
            <small class="muted cut">@{{ a.handle }}</small>
          </button>
          <button
            v-if="subscribed.has(a.handle.toLowerCase())"
            class="action following"
            :title="'已订阅 @' + a.handle"
            @click="$emit('author', subscribed.get(a.handle.toLowerCase())!.id)"
          ><Check :size="17" /></button>
          <button v-else class="action" :title="'订阅 @' + a.handle" @click="$emit('subscribe', a)">
            <Plus :size="18" />
          </button>
        </div>
        <p>{{ a.hint }}</p>
      </div>
    </div>
  </section>
  <p v-if="!results.length" class="muted empty">未找到匹配的博主</p>
</template>

<style scoped>
.banner {
  overflow: hidden;
  margin-top: 8px;
  padding: 24px clamp(18px, 4vw, 44px);
  border-radius: 16px;
  background: radial-gradient(circle at 90% 60%, #729aff 0, transparent 36%), linear-gradient(110deg, #142957, #2e59bf);
  color: white;
}
.banner h2 { font-size: clamp(18px, 2.3vw, 24px); }
.banner p { color: #dbe6ff; margin-top: 8px; }
.banner svg { box-shadow: 0 0 0 20px #ffffff10, 0 0 0 42px #ffffff0c; border-radius: 50%; }
section { margin: 26px 0; }
h3 { font-size: 16px; margin-bottom: 12px; }
small { font-size: 12.5px; font-weight: 400; }
h3 small { margin-left: 6px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 264px), 1fr)); gap: 12px; }
.account { padding: 16px; border: 1px solid var(--border); border-radius: 14px; }
.account:hover { border-color: color-mix(in srgb, var(--blue) 50%, var(--border)); }
.account p { color: var(--secondary); font-size: 13px; line-height: 1.55; margin-top: 10px; }
.cut { display: block; }
button small { margin-top: 2px; }
.action { flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; color: var(--blue); background: var(--tint); }
.following { background: none; }
.action:hover { background: #325ff3; color: white; }
.empty { margin: 72px 0; text-align: center; }
</style>
