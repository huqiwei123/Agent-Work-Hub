<script setup lang="ts">
import { computed, ref } from 'vue'
import { appSource, useHub, call, icon } from './store'
import { dayKey } from '../../packages/shared/model'
import UninstallOptions from './UninstallOptions.vue'
const s = useHub()
const revocable = computed(() => s.loaded.filter((app) => !app.builtin))
const samples = computed(() => s.items.plan.filter((t) => t.id.startsWith('sample-')).length)
const pending = ref(''),
  busy = ref(false)
const removal = ref({ removeFiles: false, removeData: false })
async function execute(key: string, fn: () => Promise<void> | void) {
  if (busy.value) return
  if (key !== pending.value) {
    removal.value = { removeFiles: false, removeData: false }
    pending.value = key
    return
  }
  busy.value = true
  try {
    await fn()
    pending.value = ''
  } catch (e) {
    s.fail(e)
  } finally {
    busy.value = false
  }
}
async function clearSamples() {
  await s.put(
    'plan',
    s.items.plan.filter((t) => !t.id.startsWith('sample-'))
  )
  s.toast('已清除示例数据')
}
function clearUsage() {
  s.saveUsage({ since: dayKey(), paused: s.usage.paused, apps: [] })
  s.toast('已清空本机使用记录')
}
async function folder(where: string) {
  const error = await call('folder', where)
  if (error) s.toast(error)
}
</script>
<template>
  <fieldset :disabled="busy">
    <template v-if="s.page === 'workspace'">
      <h2>当前位置</h2>
      <div class="setting">
        <span>{{ s.root }}</span
        ><button class="btn" @click="folder('root')">打开目录</button>
      </div>
      <div class="setting">
        <span>切换工作空间<small>选择其他目录后将重启工作台并清除临时模型配置。</small></span
        ><button class="btn" @click="call('choose')">选择其他工作空间并重启</button>
      </div>
      <div class="setting">
        <span>本地应用<small>当前工作空间的 .awh/apps 目录</small></span
        ><button class="btn" @click="folder('apps')">打开应用目录</button>
      </div>
    </template>
    <template v-else-if="s.page === 'permissions'">
      <h2>已授权应用</h2>
      <p>首次安装或代码、来源、权限变更时需重新授权。撤销授权将卸载应用。</p>
      <template v-for="a in revocable" :key="a.id">
        <div class="setting">
          <img class="app-icon" width="32" :src="icon(a.id)" alt="" />
          <span class="sp">
            {{ a.name }}
            <small>
              {{ appSource(a) }} ·
              {{
                a.permissions
                  .map((p) => (p === 'file.export' ? '通过系统保存框导出文件' : p === 'video.import' ? '导入和播放所选本地视频' : p === 'storage.read' ? '读取应用数据' : '写入应用数据'))
                  .join('、') || '无数据权限'
              }}
            </small>
          </span>
          <button class="btn danger" @click="execute(a.hash, () => s.toggleApp(a, removal))">
            {{ pending !== a.hash ? '撤销授权' : removal.removeFiles || removal.removeData ? '确认卸载并删除' : '确认卸载并撤销' }}
          </button>
        </div>
        <UninstallOptions v-if="pending === a.hash" v-model="removal" class="block" />
      </template>
      <p v-if="!revocable.length">暂无已授权应用。</p>
    </template>
    <template v-else>
      <h2>使用活动</h2>
      <div class="setting">
        <span
          >记录应用使用次数<small
            >仅在本机按日汇总当前空间的应用次数。暂停后保留已有记录。</small
          ></span
        >
        <input
          aria-label="记录应用使用次数"
          type="checkbox"
          role="switch"
          :disabled="!!s.usageError"
          :checked="!s.usage.paused && !s.usageError"
          @change="s.saveUsage({ ...s.usage, paused: !s.usage.paused })"
        />
      </div>
      <div class="setting">
        <span
          >清空使用记录<small>{{ s.usageError || '此操作无法撤销，不影响应用数据。' }}</small></span
        >
        <button
          class="btn danger"
          :disabled="!s.usage.apps.length && !s.usageError"
          @click="execute('usage', clearUsage)"
        >
          {{ pending === 'usage' ? '确认清空记录' : '清空记录' }}
        </button>
      </div>
      <h2>示例数据</h2>
      <div class="setting">
        <span
          >工作规划<small
            >将清除 {{ samples }} 条示例记录，包含修改过的示例。此操作无法撤销。</small
          ></span
        >
        <button
          class="btn danger"
          :disabled="!samples || !s.enabled('plan')"
          @click="execute('samples', clearSamples)"
        >
          {{ pending === 'samples' ? '确认清除示例数据' : '清除示例数据' }}
        </button>
      </div>
    </template>
    <button v-if="pending" class="btn block" @click="pending = ''">取消操作</button>
  </fieldset>
</template>
