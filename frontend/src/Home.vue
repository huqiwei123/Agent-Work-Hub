<script setup lang="ts">
import { computed, ref } from 'vue'
import { week, dayKey, offset, weekdays } from '../../packages/shared/model'
import I from '../../packages/ui/Icon.vue'
import TaskRow from '../../packages/ui/TaskRow.vue'
import { useHub } from './store'
import { mountains } from './landscape'
const s = useHub(),
  landscape = mountains(),
  prompt = ref(''),
  expanded = ref(false),
  hour = new Date().getHours()
const date = computed(() =>
  new Date(s.today + 'T12:00:00')
    .toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
    .replace(/([年月日])/g, ' $1 ')
)
const recent = computed(() => {
  const list = [...s.items.note]
    .sort((a, b) => (b.changed || 0) - (a.changed || 0))
    .slice(0, 3)
    .map((n, i) => ({
      id: 'note',
      key: n.id,
      title: n.title,
      meta: '智能笔记　·　' + elapsed(n.changed),
      pic: i % 2,
    }))
  if (s.enabled('wallet') && list.length < 3)
    list.push({
      id: 'wallet',
      key: '',
      title: Number(s.today.slice(5, 7)) + ' 月个人开支统计',
      meta: '个人记账　·　本月',
      pic: 2,
    })
  return list
})
function elapsed(at?: number) {
  if (!at) return '本地'
  const min = Math.max(0, Math.floor((Date.now() - at) / 60000))
  return min < 1
    ? '刚刚'
    : min < 60
      ? min + ' 分钟前'
      : min < 1440
        ? Math.floor(min / 60) + ' 小时前'
        : Math.floor(min / 1440) + ' 天前'
}
function submit() {
  s.ask(prompt.value)
  prompt.value = ''
}
</script>
<template>
  <div class="surface scroll">
    <div class="hero">
      <div v-html="landscape"></div>
      <h1>
        {{ hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好' }}，{{ s.user }}
      </h1>
      <div class="r date">{{ date }}</div>
      <form class="ask" @submit.prevent="submit">
        <I class="blue" name="spark" :size="24" />
        <input
          v-model="prompt"
          placeholder="让 AI 帮你查找笔记、整理待办或安排日程…"
          aria-label="向助手提问"
        />
        <button type="button" title="查找笔记和任务" @click="s.show('search')">
          <I name="search" :size="20" />
        </button>
        <button class="send" title="发送"><I name="arrow" :size="21" /></button>
      </form>
    </div>
    <div class="content">
      <div class="section">
        <h2>继续工作</h2>
        <button class="sm" @click="s.show('folder')">查看全部 <I name="right" :size="14" /></button>
      </div>
      <div class="recent">
        <button v-for="r in recent" :key="r.key" class="item" @click="s.launch(r.id, r.key)">
          <img class="doc" :src="'./doc' + r.pic + '.svg'" width="44" alt="" />
          <div class="cut">
            <b>{{ r.title }}</b>
            <div class="sm">{{ r.meta }}</div>
          </div>
          <I name="right" :size="15" />
        </button>
        <button v-if="!recent.length" class="btn" @click="s.navigate('note')">打开智能笔记</button>
      </div>
      <div class="columns">
        <div class="tasks">
          <div class="section">
            <h2>今日待办</h2>
            <span class="count">{{ s.tasks.filter((t) => !t.done).length }}</span>
            <div class="sp"></div>
            <div class="tool">
              <button title="新建待办" @click="s.edit('plan')"><I name="plus" :size="19" /></button
              ><button title="打开工作规划" @click="s.navigate('plan')"><I name="more" /></button>
            </div>
          </div>
          <TaskRow
            v-for="t in s.tasks.slice(0, expanded ? undefined : 5)"
            :key="t.id"
            :item="t"
            @toggle="s.update('plan', { ...t, done: !t.done })"
            @edit="s.edit('plan', t)"
          />
          <div class="r">
            <button class="r add" @click="s.edit('plan')">
              <I name="plus" />{{ s.enabled('plan') ? '添加待办' : '去加载工作规划' }}</button
            ><span class="sp"></span
            ><button v-if="s.tasks.length > 5" class="sm" @click="expanded = !expanded">
              {{ expanded ? '收起' : '全部 ' + s.tasks.length + ' 项' }}
            </button>
          </div>
        </div>
        <div class="events">
          <div class="section">
            <h2>日程安排</h2>
            <div class="chevs r">
              <button title="返回今天" @click="s.date = dayKey()">{{ +s.date.slice(5, 7) }} 月</button>
              <div class="r arrowpair">
                <button
                  v-for="n in [-1, 1]"
                  :key="n"
                  :title="n === 1 ? '下周' : '上周'"
                  @click="s.date = offset(s.date, n * 7)"
                >
                  <I :name="n === 1 ? 'right' : 'left'" :size="16" />
                </button>
              </div>
            </div>
          </div>
          <div class="week r">
            <div v-for="(d, i) in week(s.date)" :key="d" :class="{ sel: d === s.date }">
              <button @click="s.date = d">
                {{ weekdays[i] }}<b>{{ +d.slice(8) }}</b>
              </button>
            </div>
          </div>
          <button v-for="e in s.events" :key="e.id" class="evt" @click="s.launch('day', e.id)">
            <span
              class="stripe"
              :style="{ background: ['#3467ee', '#9568ea', '#24b49e'][(e.tag || 0) % 3] }"
            ></span>
            <div class="cut">
              <b>{{ e.title }}</b>
              <div class="sm">{{ e.time }} – {{ e.end }}</div>
            </div>
          </button>
          <button v-if="!s.events.length" class="r add" @click="s.edit('day')">
            <I name="plus" />{{ s.enabled('day') ? '添加日程' : '去加载日历' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
