<script setup lang="ts">
import { computed, ref } from 'vue'
import { call, icon, useHub } from './store'
import I from '../../packages/ui/Icon.vue'
const s = useHub(),
  filter = ref(0),
  q = ref('')
const list = computed(() =>
  s.apps.filter(
    (a) =>
      [true, a.builtin, !a.builtin, a.enabled][filter.value] &&
      (a.name + a.id).toLowerCase().includes(q.value.trim().toLowerCase())
  )
)
async function scan() {
  await s.applyCatalog(await call('scan'))
  s.toast('应用目录已刷新')
}
async function folder() {
  const err = await call('folder', 'apps')
  if (err) s.toast(err)
}
</script>
<template>
  <div class="content market surface scroll">
    <div class="r titlebar">
      <h1>应用市场</h1>
      <div class="sp"></div>
      <button class="btn" @click="folder"><I name="folder" :size="16" />打开应用目录</button
      ><button class="btn" title="刷新" @click="scan"><I name="refresh" :size="16" /></button>
    </div>
    <div class="meet">
      <img class="art" src="/artwork.svg" alt="" />
      <h2>{{ s.model.url ? '用 AI 创建专属应用' : '创建专属应用' }}</h2>
      <p>从本地清单模板开始，配置 AI 后可按描述生成事项。</p>
      <button class="btn primary" @click="s.show('create')">
        <I name="spark" :size="16" />创建应用
      </button>
    </div>
    <div class="switch">
      <button
        v-for="(title, i) in ['全部应用', '官方内置', '本地应用', '已加载']"
        :key="i"
        :class="{ chosen: filter === i }"
        @click="filter = i"
      >
        {{ title }}
      </button>
      <div class="sp"></div>
      <label class="search"
        ><I name="search" :size="16" /><input v-model="q" type="search" placeholder="搜索应用"
      /></label>
    </div>
    <details v-if="s.issues.length" class="danger">
      <summary>有 {{ s.issues.length }} 个应用无法注册</summary>
      <p v-for="issue in s.issues" :key="issue">{{ issue }}</p>
    </details>
    <div class="shelf">
      <div v-for="a in list" :key="a.id" class="product">
        <div class="r">
          <img :src="icon(a.id)" width="46" alt="" /><button class="cut" @click="s.manage(a)">
            <h3 :title="a.name">{{ a.name }}</h3>
            <div class="sm">{{ a.builtin ? '官方内置' : '本地应用' }}</div>
          </button>
          <div class="sp"></div>
          <button
            class="chip"
            :class="{ open: a.enabled }"
            @click="a.enabled ? s.navigate(a.id) : s.manage(a)"
          >
            {{ a.enabled ? '打开' : '加载' }}</button
          ><button :title="'管理' + a.name" @click="s.manage(a)"><I name="more" /></button>
        </div>
        <p class="cut">{{ a.description || a.id }}</p>
      </div>
    </div>
    <div v-if="!list.length" class="empty muted">
      {{
        q
          ? '未找到匹配的应用，请更换关键词。'
          : '没有此类应用。可以打开应用目录，放入包含 manifest.json 和 main.js 的子目录。'
      }}
    </div>
  </div>
</template>
