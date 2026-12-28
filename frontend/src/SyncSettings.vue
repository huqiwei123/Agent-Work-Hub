<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Github, ShieldCheck } from 'lucide-vue-next'
import { syncDefaults, type SyncChoice, type SyncStatus } from '../../packages/shared/sync'
import { call, useHub } from './store'
import ConfirmDialog from './ConfirmDialog.vue'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const state = ref<SyncStatus>()
const options = ref({ ...syncDefaults })
const changed = computed(() => JSON.stringify(state.value?.options) !== JSON.stringify(options.value))
const create = ref(true), repo = ref(''), token = ref(''), secret = ref(''), repeat = ref('')
const overwrite = ref(false)
function restoreNotice(repository: string) {
  return '将用 ' + repository + ' 的远端数据覆盖所选范围，删除仅本机存在的同步项。会保留本机恢复点、视频和未选内容，不上传数据或安装应用包。请先保存并关闭相关应用，选中内置应用时将重载 X 订阅。恢复后自动同步保持暂停'
}
const confirm = ref<InstanceType<typeof ConfirmDialog>>()
const recovery = ref(''), keyDialog = ref<HTMLDialogElement>()
const error = ref('')
const choices = ref<Record<string, SyncChoice>>({})
const label = computed(() => {
  const v = state.value!
  if (v.busy) return '正在同步'
  if (v.error) return '同步未完成'
  if (v.paused) return '已暂停'
  if (v.conflicts.length || v.pending.length) return '有更新待处理'
  if (v.dirty || !v.last) return '等待同步'
  return v.delayed ? '已同步，部分文件按需下载' : '已同步'
})
const ranges = [
  ['apps', '内置应用数据'], ['settings', '个人资料、工作台和应用设置'],
  ['chats', '智能体会话与文件引用'], ['files', '文件中心与附件'],
  ['appearance', '通用与外观（本机所有工作空间）'],
  ['sealed', '密码箱与加密笔记（仅传输密文）'],
] as const
const time = (n: number) => new Date(n).toLocaleString('zh-CN')
const describe = (n: number) => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(1) + ' MiB'
const request = (action: string, data?: unknown) => call('workspaceSync', action, data && JSON.parse(JSON.stringify(data)))
async function act(action: string, data?: unknown) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (action === 'connect') {
      if (create.value && (secret.value !== repeat.value || secret.value.trim().length < 12))
        throw Error('请输入两次相同的同步口令，至少 12 个字符')
      const { totals, skipped, oversized } = await request('preview', options.value)
      const summary = Object.entries(totals as Record<string, {count: number; size: number}>)
        .map(([name, item]) => name + ' ' + item.count + ' 项，约 ' + describe(item.size)).join('。')
      const pull = !create.value && overwrite.value
      const note = pull ? restoreNotice(repo.value) : create.value ? '将加密上传到 ' + repo.value : '将与当前工作空间双向合并，同一内容冲突时由你选择版本'
      if (!await confirm.value?.ask(pull ? '确认连接并覆盖本机' : create.value ? '确认首次上传' : '确认连接并合并',
        note + '。' + (summary || '本机暂无可同步内容') + '。视频仅保留在本机。' + (skipped ? '已排除 ' + skipped + ' 项含视频的数据。' : '') + (oversized ? oversized + ' 个文件超过 256 MiB，将留在本机。' : ''))) return
      const result = await request(action, { create: create.value, pull, repo: repo.value.trim(), token: token.value.trim(), secret: secret.value, options: options.value })
      token.value = secret.value = repeat.value = ''
      recovery.value = result.recovery
      if (recovery.value) keyDialog.value?.showModal()
    } else {
      if (action === 'pull' && !await confirm.value?.ask('从远端覆盖本机', restoreNotice(state.value!.repo) + '。')) return
      if (action === 'disconnect' && !await confirm.value?.ask('断开连接', '移除此设备保存的同步凭据。本机数据和 GitHub 仓库内容都会保留。')) return
      if (action === 'restore' && !await confirm.value?.ask('恢复此版本', '请先保存并关闭相关应用。将替换同步范围内的本机内容，随后作为一次新修改推送。')) return
      if (action === 'apply' && !await confirm.value?.ask('重新载入', '请先保存编辑。将关闭并重新打开待更新的应用，未保存的编辑会丢失。')) return
      if (action === 'package' && !await confirm.value?.ask('导入应用市场', '确认来源可信后再导入。仍需在应用市场核对权限并安装。')) return
      await request(action, data)
    }
    state.value = await request('status')
    options.value = { ...state.value!.options }
    choices.value = {}
  } catch (e) {
    error.value = (e as Error).message.replace(/^Error invoking remote method .*?: (Error: )?/, '')
  } finally { busy.value = false }
}
onMounted(() => act('status'))
onUnmounted(window.desktop.listen(({ type, payload }) => {
  if (type === 'sync-state') state.value = payload
}))
</script>

<template>
  <div class="sync">
    <fieldset v-if="state" :disabled="busy || state.busy">
      <div class="between">
        <div class="flex"><Github :size="22" /><h2>{{ state.repo || 'GitHub 私有仓库' }}</h2></div>
        <strong v-if="state.repo" role="status">{{ label }}</strong>
      </div>
      <p class="path" :title="s.root">{{ state.device }} · {{ s.root }}</p>
      <template v-if="state.repo">
        <p>{{ state.last ? '上次同步于 ' + time(state.last) : '尚未完成首次同步' }}</p>
        <p v-if="!state.saved">系统安全存储不可用。连接仅在本次运行期间有效。</p>
        <p v-if="state.busy">待上传 {{ state.uploads }} 项 · 待下载 {{ state.downloads }} 项</p>
        <div class="flex actions">
          <button class="btn primary" @click="act('run', choices)">立即同步</button>
          <button class="btn" :disabled="changed" :title="changed ? '请先保存同步设置' : ''" @click="act('pull')">从远端覆盖本机</button>
          <button class="btn" @click="act('configure', { options: state.options, paused: !state.paused })">{{ state.paused ? '继续同步' : '暂停自动同步' }}</button>
          <button v-if="state.delayed" class="btn" @click="act('download')">下载剩余 {{ state.delayed }} 个文件</button>
        </div>
        <div v-if="state.pending.length" class="setting">
          <span>{{ state.pending.map(id => s.find(id)?.name || id).join('、') }} 有更新<small>关闭应用后自动应用，或保存编辑后重新载入。</small></span>
          <button class="btn" @click="act('apply')">重新载入</button>
        </div>
        <template v-if="state.conflicts.length">
          <h2>{{ state.conflicts.length }} 项内容需要选择版本</h2>
          <div v-for="item in state.conflicts" :key="item.id" class="conflict">
            <b>{{ item.label }}</b>
            <p>本机　{{ item.local }}</p><p>远端　{{ item.remote }}</p>
            <div class="flex">
              <label><input v-model="choices[item.id]" type="radio" value="local">保留本机</label>
              <label><input v-model="choices[item.id]" type="radio" value="remote">保留远端</label>
              <label v-if="item.duplicate"><input v-model="choices[item.id]" type="radio" value="both">两份都保留</label>
            </div>
          </div>
          <button class="btn primary" :disabled="!Object.keys(choices).length" @click="act('run', choices)">应用所选版本</button>
        </template>
        <div v-for="pkg in state.packages" :key="pkg.id" class="setting">
          <span>{{ pkg.name }}<small>来自同步仓库，尚未安装</small></span>
          <button class="btn" @click="act('package', pkg.id)">导入应用市场</button>
        </div>
      </template>
      <template v-else>
        <div class="flex modes">
          <button class="btn" :class="{ primary: create }" @click="create = true">首次上传</button>
          <button class="btn" :class="{ primary: !create }" @click="create = false">连接已有工作空间</button>
        </div>
        <p v-if="create">先在 GitHub 创建空的私有仓库，不要添加 README 或其他文件。</p>
        <label v-else class="setting">
          <span>从远端覆盖本机<small>开启后只下载，删除所选范围内仅本机存在的同步项。关闭时双向合并。</small></span>
          <input v-model="overwrite" type="checkbox" role="switch">
        </label>
        <div class="formgrid">
          <label>仓库<input v-model.trim="repo" placeholder="所有者/仓库名" spellcheck="false"></label>
          <label>访问令牌<input v-model="token" type="password" autocomplete="off" placeholder="仅授权该仓库的内容读写"></label>
          <label :class="{ wide: !create }">{{ create ? '同步口令' : '同步口令或恢复密钥' }}
            <input v-model="secret" type="password" autocomplete="new-password" :placeholder="create ? '独立口令，至少 12 个字符' : '输入另一台设备的口令或恢复密钥'">
          </label>
          <label v-if="create">再次输入同步口令<input v-model="repeat" type="password" autocomplete="new-password"></label>
        </div>
      </template>
      <div class="privacy"><ShieldCheck :size="18" />数据在本机加密。视频、登录状态、密钥和应用授权仅保留在本机。</div>
      <label class="setting">
        <span>自动同步<small>保存后推送，启动、唤醒及运行期间检查远端更新。关闭后仅手动同步。</small></span>
        <input v-model="options.automatic" type="checkbox" role="switch">
      </label>
      <h2>同步范围</h2>
      <p>取消选择只停止此设备同步对应内容，仓库中的历史版本会保留。</p>
      <div class="ranges">
        <label v-for="[key, title] in ranges" :key="key"><input v-model="options[key]" type="checkbox">{{ title }}</label>
        <label v-if="options.files"><input v-model="options.lazy" type="checkbox">按需下载文件中心的大文件</label>
      </div>
      <details v-if="state.local.length || !create || state.repo">
        <summary>自定义应用与应用包</summary>
        <p>仅选择可信的应用。应用的数据和源码中可能包含个人信息。包含本机视频引用的第三方数据会跳过。</p>
        <div class="ranges">
          <label v-for="app in state.local" :key="app.id"><input v-model="options.local" type="checkbox" :value="app.id">{{ app.name }}</label>
          <label><input v-model="options.packages" type="checkbox">上传已选应用包并接收远端应用包</label>
        </div>
      </details>
      <div class="flex actions">
        <button v-if="!state.repo" class="btn primary" :disabled="!repo || !token || !secret || (create && !repeat)" @click="act('connect')">
          {{ create ? '预览并上传' : '预览并连接' }}
        </button>
        <button v-else class="btn primary" :disabled="!changed" @click="act('configure', { options, paused: state.paused })">保存同步设置</button>
        <button v-if="state.repo" class="plain right" @click="act('disconnect')">断开连接</button>
      </div>
      <details v-if="state.repo">
        <summary>同步记录与本机恢复点</summary>
        <p v-for="(line, i) in state.log" :key="i">{{ line }}</p>
        <div v-for="stamp in state.history" :key="stamp" class="setting">
          <span>{{ time(stamp) }}</span><button class="btn" @click="act('restore', stamp)">恢复此版本</button>
        </div>
      </details>
    </fieldset>
    <p v-if="error || state?.error" role="alert">{{ error || state?.error }}</p>
    <ConfirmDialog ref="confirm" />
    <dialog ref="keyDialog" aria-label="保存恢复密钥" @cancel.prevent @keydown.stop>
      <h2>请保存恢复密钥</h2>
      <p>忘记口令时可用它连接新设备。请单独妥善保管，任何持有此密钥和仓库数据的人都能解密。</p>
      <code>{{ recovery }}</code>
      <button class="btn primary" @click="keyDialog?.close(); recovery = ''">我已保存</button>
    </dialog>
  </div>
</template>

<style scoped>
.sync { padding-bottom: 20px }
.sync h2 { margin: 0 }
.sync .formgrid { margin: 18px 0 10px }
.sync fieldset > h2 { margin-top: 24px }
.sync .flex { flex-wrap: wrap }
.sync strong { color: var(--blue); font-size: 14px }
.sync .path { overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.modes, .actions { margin: 16px 0 10px }
.privacy { display: flex; align-items: center; gap: 7px; font-size: 13px; color: var(--secondary); padding: 13px 0 }
.privacy svg { flex: none }
.ranges { display: grid; grid-template-columns: repeat(auto-fit, minmax(245px, 1fr)); gap: 16px; padding: 12px 0 }
.sync input[type="checkbox"]:not([role]), .sync input[type="radio"] { vertical-align: -2px; margin: 0 9px 0 0; accent-color: var(--blue) }
details, .conflict { border-top: 1px solid var(--border); margin-top: 14px; padding: 16px 0 }
summary { font-weight: 500; cursor: pointer }
.sync dialog { max-width: min(470px, 90vw) }
.sync code { display: block; overflow-wrap: anywhere; user-select: all; padding: 14px 0 22px }
</style>
