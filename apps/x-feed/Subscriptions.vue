<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import type { Recommendation } from './discovery'
import { publicId, username, type Author, type FeedSource, type Post } from '../../packages/shared/feed'
import type { createSources } from './sources'
import { colors, message, type FeedState, type Subscription } from './state'
import Portrait from './Portrait.vue'
const props = defineProps<{
  mode: 'add' | 'edit' | 'remove' | 'group' | 'import'
  target?: Subscription
  suggestion?: Recommendation
  readPublic: ReturnType<typeof createSources>['readPublic']
  group: string
  data: FeedState
  api?: FeedSource
  following?: { me: Author; users: Author[] }
}>()
const emit = defineEmits<{
  close: []
  added: [list: Author[], group: string, star: boolean, posts?: Post[]]
  remove: [target: Subscription]
  connect: [kind: FeedSource | 'import']
}>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
const page = ref(props.mode)
const suggested = props.suggestion
const group = ref(props.target?.group ?? suggested?.group ?? props.group)
const newGroup = computed(() => suggested && !props.data.groups.some(g => g.name === suggested.group) ? suggested.group : undefined)
const name = ref(''),
  color = ref(colors[0]),
  input = ref(''),
  error = ref(''),
  loading = ref(false)
const star = ref(props.target?.star ?? false),
  alert = ref(props.target?.alert ?? true)
const found = ref<Author | undefined>(suggested ? {
  id: publicId(suggested.handle), handle: suggested.handle, name: suggested.name, bio: suggested.hint,
} : undefined)
const useApi = ref(false)
let posts: Post[] | undefined
const selected = ref<string[]>([])
const existing = computed(() => new Set(props.data.authors.map((a) => a.handle.toLowerCase())))
const choices = computed(() =>
  props.following?.users.filter((a) =>
    (a.name + ' @' + a.handle).toLowerCase().includes(input.value.trim().toLowerCase())
  )
)
const title = computed(
  () =>
    ({
      group: '新建分组',
      edit: '编辑订阅',
      remove: '取消订阅 ' + props.target?.name + '？',
      import: '选择要订阅的博主',
      add: '添加订阅',
    })[page.value]
)
const person = computed(() => props.target || found.value)
function resetLookup() {
  found.value = undefined
  posts = undefined
  error.value = ''
}
function createGroup() {
  page.value = 'group'
  error.value = ''
}
async function lookup() {
  if (!input.value.trim() || loading.value) return
  loading.value = true
  error.value = ''
  try {
    const name = username(input.value)
    if (existing.value.has(name.toLowerCase())) throw Error('已订阅这位博主')
    if (useApi.value) {
      found.value = await window.awh.feed('lookup', { name })
    } else {
      const feed = await props.readPublic(name)
      found.value = feed.author
      posts = feed.posts
    }
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
function save() {
  if (page.value === 'group') {
    if (!name.value.trim()) return
    if (props.data.groups.some((g) => g.name === name.value.trim())) {
      error.value = '分组名称已存在'
      return
    }
    group.value = name.value.trim()
    props.data.groups.push({ name: group.value, color: color.value })
    if (props.mode !== 'group') {
      error.value = ''
      name.value = ''
      page.value = props.mode
      return
    }
  } else if (page.value === 'remove') {
    emit('remove', props.target!)
    return
  } else if (page.value === 'edit') {
    Object.assign(props.target!, { star: star.value, group: group.value, alert: alert.value })
  } else if (page.value === 'import') {
    emit(
      'added',
      props.following!.users.filter((u) => selected.value.includes(u.id)),
      group.value,
      false
    )
  } else if (found.value) {
    if (existing.value.has(found.value.handle.toLowerCase())) {
      error.value = '已订阅这位博主'
      return
    }
    if (group.value === newGroup.value)
      props.data.groups.push({ name: group.value, color: colors[props.data.groups.length % colors.length] })
    emit('added', [found.value], group.value, star.value, posts)
  } else return lookup()
  emit('close')
}
function cancel() {
  if (page.value !== props.mode) {
    error.value = ''
    page.value = props.mode
  } else emit('close')
}
</script>
<template>
  <dialog ref="dialog" class="x-dialog" @cancel.prevent="cancel">
    <form @submit.prevent="save">
      <div class="r">
        <h2 class="sp">{{ title }}</h2>
        <button type="button" title="关闭" @click="$emit('close')"><I name="close" /></button>
      </div>
      <template v-if="page === 'group'">
        <label>分组名称<input autofocus v-model="name" required maxlength="32" /></label>
        <div>文件夹颜色</div>
        <div class="r x-gap">
          <button
            type="button"
            class="x-color"
            v-for="(c, i) in colors"
            :style="{ backgroundColor: c }"
            :aria-label="'颜色 ' + (i + 1)"
            :aria-pressed="color === c"
            @click="color = c"
          >
            <I name="check" v-if="color === c" />
          </button>
        </div>
      </template>
      <p v-else-if="page === 'remove'">
        将停止获取这位博主的新推文，已收藏的链接会保留。此操作不会更改你在 X 上的关注关系。
      </p>
      <template v-else>
        <template v-if="page === 'add' && !suggested">
          <div v-if="api" class="r x-gap">
            <GlassTrack class="x-tabs">
              <button type="button" :disabled="loading" :aria-pressed="!useApi" @click="useApi = false; resetLookup()">公开 RSS</button>
              <button type="button" :disabled="loading" :aria-pressed="useApi" @click="useApi = true; resetLookup()">{{ api === 'official' ? 'X 官方 API' : '兼容服务' }}</button>
            </GlassTrack>
            <button type="button" class="blue" @click="$emit('connect', 'import')">导入关注</button>
          </div>
          <label
            >用户名或主页链接
            <div class="r x-gap">
              <input
                class="sp"
                v-model="input"
                autofocus
                :disabled="loading"
                @input="resetLookup"
                placeholder="输入 @用户名 或 x.com 主页链接"
              /><button
                type="button"
                class="btn"
                :disabled="loading || !input.trim() || !!found"
                @click="lookup"
              >
                {{ loading ? '正在查找…' : '查找' }}
              </button>
            </div></label
          >
          <p v-if="!found" class="muted">{{ useApi ? '查找和同步可能消耗 API 额度。' : '通过第三方公开 RSS 查询用户名，无需登录 X。' }}</p>
        </template>
        <p v-else-if="suggested" class="muted">确认后通过第三方公开 RSS 同步推文，不会更改你在 X 上的关注关系。</p>
        <template v-if="page === 'import' && following">
          <div class="r">
            @{{ following.me.handle }}<span class="sp"></span
            ><button class="blue" type="button" @click="$emit('connect', 'import')">
              切换账号
            </button>
          </div>
          <input v-model="input" placeholder="搜索关注列表" />
          <div class="x-people">
            <label class="r x-gap" v-for="a in choices" :key="a.id"
              ><input
                v-model="selected"
                type="checkbox"
                :value="a.id"
                :disabled="existing.has(a.handle.toLowerCase())"
              /><Portrait :author="a" :size="30" /><span class="sp cut"
                >{{ a.name }} @{{ a.handle }}</span
              ><small v-if="existing.has(a.handle.toLowerCase())">已订阅</small></label
            >
            <p v-if="!choices?.length">没有匹配的公开博主</p>
          </div>
          <p v-if="!api">导入后还需连接 API 才能同步推文。</p>
        </template>
        <div v-if="person" class="x-person">
          <div class="r x-gap">
            <Portrait :author="person" :size="44" /><strong>{{ person.name }}</strong
            ><span v-if="person.handle" class="muted">@{{ person.handle }}</span>
          </div>
          <p v-if="found?.bio">{{ found.bio }}</p>
        </div>
        <template v-if="person || following">
          <div class="r">
            订阅分组<span class="sp"></span
            ><button
              type="button"
              class="blue"
              @click="createGroup"
            >
              新建分组
            </button>
          </div>
          <select aria-label="订阅分组" v-model="group">
            <option value="">未分组</option>
            <option v-if="newGroup">{{ newGroup }}</option>
            <option v-for="g in data.groups">{{ g.name }}</option>
          </select>
          <label v-if="person" class="x-field"
            >特别关注<input v-model="star" type="checkbox" role="switch"
          /></label>
          <label v-if="page === 'edit' && star" class="x-field"
            >特别关注通知<input v-model="alert" type="checkbox" role="switch"
          /></label>
        </template>
      </template>
      <p role="alert" class="x-danger" v-if="error">{{ error }}</p>
      <div class="r x-gap">
        <button
          type="button"
          class="blue"
          v-if="page === 'add' && !found"
          @click="$emit('connect', 'rss')"
        >
          使用 RSS 地址
        </button>
        <button type="button" class="x-danger" v-if="page === 'edit'" @click="page = 'remove'">
          取消订阅
        </button>
        <span class="sp"></span>
        <button class="btn" type="button" @click="cancel">取消</button>
        <button
          class="btn primary"
          v-if="page !== 'add' || found"
          :class="{ 'x-delete': page === 'remove' }"
          :disabled="page === 'import' && !selected.length"
        >
          {{
            page === 'group'
              ? '创建分组'
              : page === 'import'
                ? '导入 ' + selected.length + ' 位博主'
                : page === 'edit'
                  ? '保存'
                  : page === 'remove'
                    ? '取消订阅'
                    : '确认订阅'
          }}
        </button>
      </div>
    </form>
  </dialog>
</template>
