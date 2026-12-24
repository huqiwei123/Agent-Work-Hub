<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { Bookmark, Grid2X2, List, Pencil, Plus, Search, SearchX, Trash2 } from 'lucide-vue-next'
import { confirmAction, notify } from '../../packages/sdk/desk'
import { appLinkLimit, destination } from '../../packages/shared/browser'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { useSiteIcons, type Bookmarks, type Link } from './icons'

const { data } = defineProps<{ data: Bookmarks }>()
const links = useSiteIcons(data)
const query = ref('')
const list = ref<HTMLElement>()
const original = ref<Link>()
const draft = ref<Link>()
const error = ref('')
const results = computed(() => {
  const term = query.value.trim().toLowerCase()
  return term ? links.value.filter(({ item }) =>
    item.title.toLowerCase().includes(term) || item.url.toLowerCase().includes(term)) : links.value
})

function edit(item?: Link) {
  original.value = item
  draft.value = item ? { ...item } : { url: '', title: '' }
  error.value = ''
}
onUnmounted(window.awh.listen(({ type, payload }) => {
  if (type !== 'bookmark') return
  if (draft.value) return notify('请先完成当前编辑', true)
  const saved = data.items.find(item => item.url === payload.url)
  edit(saved)
  if (!saved) draft.value = { url: payload.url, title: payload.title.slice(0, 200) }
}))

function save() {
  if (!draft.value) return
  const url = destination(draft.value.url, false)
  if (!url) return error.value = '请输入有效的 HTTP 或 HTTPS 网址'
  if (url.length > appLinkLimit) return error.value = '网址太长，无法在内置浏览器中打开'
  if (data.items.some(item => item !== original.value && item.url === url))
    return error.value = '这个网址已收藏'
  const title = draft.value.title.trim() || new URL(url).host
  if (original.value) Object.assign(original.value, { url, title })
  else {
    data.items.unshift({ url, title })
    query.value = ''
    list.value?.scrollTo(0, 0)
  }
  draft.value = undefined
}
async function remove() {
  if (!original.value || !await confirmAction('删除这条收藏？', original.value.title)) return
  data.items = data.items.filter(item => item !== original.value)
  if (!data.items.length) query.value = ''
  draft.value = undefined
}
</script>

<template>
  <main class="desk-stage">
    <div v-if="!data.items.length" class="blank-slate">
      <img src="./icon.png" width="72" alt="" />
      <h1>网页收藏</h1>
      <p>点击浏览器地址栏里的 <Bookmark /> 即可收藏当前网页</p>
      <button class="action solid" @click="edit()"><Plus />添加网页</button>
    </div>
    <template v-else>
      <header class="line desk-bar">
        <h1 class="grow">网页收藏</h1>
        <label class="find-box">
          <Search /><input v-model="query" type="search" aria-label="搜索收藏" placeholder="搜索标题或网址" />
        </label>
        <GlassTrack class="toggle-set" aria-label="显示方式">
          <button class="icon-btn" title="列表" :aria-pressed="!data.gallery" @click="data.gallery = false"><List /></button>
          <button class="icon-btn" title="画廊" :aria-pressed="!!data.gallery" @click="data.gallery = true"><Grid2X2 /></button>
        </GlassTrack>
        <button class="action solid" @click="edit()"><Plus />添加网页</button>
      </header>
      <ul v-if="results.length" ref="list" class="scroll" :class="{ gallery: data.gallery }" aria-label="网页收藏">
        <li v-for="{ item, host } in results" :key="item.url" class="line">
          <a class="line grow" :href="item.url" :title="item.url">
            <img v-if="data.icons?.[host]" class="site-icon" :src="data.icons[host]" alt="" />
            <span v-else class="site-icon initial" aria-hidden="true" :style="{ '--hue': item.title.charCodeAt(0) * 47 }">{{ Array.from(item.title)[0] }}</span>
            <span class="grow">
              <strong class="cut">{{ item.title }}</strong>
              <small class="cut subtle" dir="ltr">{{ data.gallery ? host : item.url }}</small>
            </span>
          </a>
          <button class="icon-btn subtle" title="编辑收藏" :aria-label="'编辑 ' + item.title" @click="edit(item)"><Pencil /></button>
        </li>
      </ul>
      <div v-else class="blank-slate"><SearchX /><h2>没有匹配的收藏</h2></div>
    </template>
  </main>
  <DeskDialog v-if="draft" :title="original ? '编辑收藏' : '添加网页'" submit="保存" :disabled="!draft.url.trim()"
    @submit="save" @close="draft = undefined">
    <label class="field">
      <span>网址</span>
      <input v-model="draft.url" aria-label="网址" autofocus dir="ltr" spellcheck="false" autocomplete="off" placeholder="https://example.com"
        :aria-invalid="!!error" @input="error = ''" />
      <small v-if="error" role="alert" class="warn">{{ error }}</small>
    </label>
    <label class="field">
      <span>标题</span>
      <input v-model="draft.title" maxlength="200" placeholder="默认使用网站域名" />
    </label>
    <template #footer>
      <button v-if="original" type="button" class="line warn" @click="remove"><Trash2 />删除收藏</button>
    </template>
  </DeskDialog>
</template>

<style>
:root[data-desk=bookmarks] { --accent: #14756b; --bright: #65dfca }
main { height: 100%; max-width: 900px; margin: auto }
.blank-slate { padding-bottom: 10vh }
.blank-slate h1 { color: var(--ink) }
.blank-slate img { margin-bottom: 5px }
.blank-slate p .lucide { width: 15px; vertical-align: -4px; color: var(--blue) }
.desk-bar { min-height: 88px }
.desk-bar h1 { white-space: nowrap }
.find-box { flex-basis: 248px }
ul { padding: 0 calc(var(--gutter) - 10px) 24px; list-style: none }
li { padding-inline: 10px; border-radius: 12px }
li:hover, li:focus-within { background: var(--soft) }
li a.line { padding: 13px 0; gap: 14px; text-decoration: none; color: inherit; border-radius: 9px }
li a:hover strong { color: var(--blue) }
li .cut { display: block }
li strong { font-size: 15px; font-weight: 600; margin-bottom: 2px }
li .icon-btn .lucide { width: 16px }
.site-icon { flex: none; width: 40px; height: 40px; border-radius: 11px; background: white }
.initial {
  display: grid; place-items: center;
  font-size: 18px; font-weight: 600; text-transform: uppercase;
  color: light-dark(hsl(var(--hue) 48% 34%), hsl(var(--hue) 66% 76%));
  background: light-dark(hsl(var(--hue) 55% 93%), hsl(var(--hue) 29% 23%));
}
.gallery {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(min(174px, 100%), 1fr));
  gap: 14px; padding: 4px var(--gutter) 24px;
}
.gallery li {
  position: relative; padding: 0; border: 1px solid var(--border); background: var(--paper);
  border-radius: 16px; box-shadow: var(--shadow);
}
.gallery li:is(:hover, :focus-within) { border-color: var(--blue) }
.gallery a.line { flex-direction: column; padding: 24px 14px 18px; text-align: center; border-radius: inherit }
.gallery a .grow { width: 100% }
.gallery .site-icon { width: 56px; height: 56px; border-radius: 15px; font-size: 24px }
.gallery .icon-btn { position: absolute; top: 6px; right: 6px }
@media (max-width: 620px) {
  .desk-bar { padding-block: 18px }
  .find-box { order: 1; flex-basis: 100% }
  .gallery { grid-template-columns: repeat(auto-fill, minmax(min(145px, 100%), 1fr)); gap: 10px }
  .gallery .icon-btn { top: 1px; right: 1px }
}
</style>
