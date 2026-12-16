<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import I from '../../packages/ui/Icon.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import type { Author, FeedSource } from '../../packages/shared/feed'
import { colors, message, type FeedState, type Subscription } from './state'
import Portrait from '../../packages/ui/FeedPortrait.vue'
const props = defineProps<{
  mode: 'add' | 'edit' | 'remove' | 'group' | 'import'
  target?: Subscription
  group: string
  data: FeedState
  api?: FeedSource
  following?: { me: Author; users: Author[] }
}>()
const emit = defineEmits<{
  close: []
  added: [list: Author[], group: string, star: boolean]
  remove: [target: Subscription]
  connect: [kind: FeedSource | 'import']
}>()
const dialog = ref<HTMLDialogElement>()
onMounted(() => dialog.value?.showModal())
const page = ref(props.mode)
const group = ref(props.target?.group ?? props.group)
const name = ref(''),
  color = ref(colors[0]),
  input = ref(''),
  error = ref(''),
  loading = ref(false)
const star = ref(props.target?.star ?? false),
  alert = ref(props.target?.alert ?? true)
const found = ref<Author>()
const selected = ref<string[]>([])
const existing = computed(() => new Set(props.data.authors.map((a) => a.id)))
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
    const author = await window.awh.feed('lookup', { name: input.value })
    if (existing.value.has(author.id)) error.value = '已订阅这位博主'
    else found.value = author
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
    emit('added', [found.value], group.value, star.value)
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
        <template v-if="page === 'add'">
          <GlassTrack class="x-tabs"
            ><button type="button" aria-pressed="true">添加博主</button
            ><button type="button" @click="$emit('connect', 'import')">导入关注</button></GlassTrack
          >
          <template v-if="api">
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
                  :disabled="loading || !input.trim()"
                  @click="lookup"
                >
                  {{ loading ? '正在查找…' : '查找' }}
                </button>
              </div></label
            >
          </template>
          <div v-else class="r x-gap">
            <button class="btn" type="button" @click="$emit('connect', 'official')">
              连接 X 官方 API</button
            ><button class="btn" type="button" @click="$emit('connect', 'custom')">
              连接第三方服务
            </button>
          </div>
          <p v-if="!found" class="muted">仅在当前工作空间订阅，不会更改你的 X 关注列表。</p>
        </template>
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
                :disabled="existing.has(a.id)"
              /><Portrait :author="a" :size="30" /><span class="sp cut"
                >{{ a.name }} @{{ a.handle }}</span
              ><small v-if="existing.has(a.id)">已订阅</small></label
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
