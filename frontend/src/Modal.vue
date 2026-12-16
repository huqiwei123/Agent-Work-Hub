<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import { useHub, call, icon, setSignedOut } from './store'
import I from '../../packages/ui/Icon.vue'
import UninstallOptions from './UninstallOptions.vue'
import FeedDialog from './FeedDialog.vue'
import Help from './Help.vue'
import { tags } from '../../packages/shared/model'
const s = useHub(),
  title: Record<string, string> = {
    logout: '退出登录',
    app: s.selection?.enabled ? '卸载应用' : '安装应用',
    removeApp: '从应用市场移除',
    create: '创建本地应用',
    search: '搜索工作空间',
    bot: '智能体',
    alerts: '今日提醒',
    folder: '文件中心',
  }
const edit = s.draft,
  selected = s.selection
const starters = ref('')
const removing = s.modal === 'removeApp'
const removal = ref({ removeFiles: removing, removeData: false })
const localName = ref(''),
  text = ref(''),
  confirm = ref(false),
  busy = ref(false)
const dialog = ref<HTMLDialogElement>()
const matches = (v: string) => v.toLowerCase().includes(s.query.toLowerCase().trim())
const tasks = computed(() =>
  s.items.plan.filter(
    (t) => matches(t.title) && (s.modal !== 'alerts' || (!t.done && t.date === s.today))
  )
)
const results = computed(() => s.loaded.filter((t) => matches(t.name)))
const exists = computed(() => s.items[s.editId]?.some((t) => t.id === edit?.id))
watch(()=>s.page, page=>{
  if(page)dialog.value?.close()
  else dialog.value?.showModal()
})
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.querySelector('input')?.focus()
})
async function save() {
  if (busy.value) return
  busy.value = true
  try {
    switch (s.modal) {
      case 'edit':
        if (!edit?.title.trim() || !edit.date || (edit.end && (!edit.time || edit.end <= edit.time))) return
        await s.update(s.editId, edit)
        break
      case 'app':
        await s.toggleApp(selected!, removal.value)
        break
      case 'removeApp':
        await s.removeApp(selected!, removal.value.removeData)
        break
      case 'logout':
        await setSignedOut(true)
        return
      case 'create':
        if (!localName.value.trim()) return
        await s.applyCatalog(
          await call(
            'create',
            localName.value.trim(),
            starters.value
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean)
              .slice(0, 30)
          )
        )
        s.toast('已登记到本地应用，请在市场中确认安装')
        break
      default:
        return
    }
    s.modal = ''
  } finally {
    busy.value = false
  }
}
async function remove() {
  if (!confirm.value) {
    confirm.value = true
    return
  }
  if (edit) await s.update(s.editId, edit, true)
  s.modal = ''
}
async function suggest() {
  if (!text.value.trim() || busy.value) return
  busy.value = true
  try {
    const response = String(
      await call(
        'model',
        { ...s.model },
        '为用户设计一个习惯或任务清单应用。第一行是应用名称，之后每行一项可以打卡的具体事项，最多12项。只需要纯文本，不使用编号或 Markdown。需求：' +
          text.value
      )
    )
    const [label, ...lines] = response.trim().split(/\r?\n/)
    localName.value = label.slice(0, 35)
    starters.value = lines.filter(Boolean).slice(0, 12).join('\n')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <dialog ref="dialog" :aria-labelledby="s.modal === 'help' ? 'help-title' : undefined"
    @cancel.prevent="s.modal = ''" @click.self="s.modal = ''">
    <FeedDialog v-if="s.modal === 'feed'" />
    <Help v-else-if="s.modal === 'help'" />
    <div v-else-if="s.modal === 'assistant'" id="assistant-dialog">
      <div class="r titlebar">
        <h2>AI 助手</h2>
        <div class="sp"></div>
        <button @click="s.modal = ''">返回</button>
      </div>
    </div>
    <form v-else class="modal" @submit.prevent="save">
      <div class="r titlebar">
        <h2>
          {{
            s.modal === 'edit'
              ? (exists ? '编辑任务' : '新建任务')
              : title[s.modal]
          }}
        </h2>
        <div class="sp"></div>
        <button type="button" title="关闭对话框" @click="s.modal = ''"><I name="close" /></button>
      </div>
      <template v-if="s.modal === 'edit' && edit">
        <input v-model="edit.title" placeholder="输入标题" maxlength="100" required />
        <div class="r fields">
          <label>日期<input v-model="edit.date" type="date" required /></label>
          <label
            >分类<select v-model="edit.tag">
              <option v-for="(t, i) in tags" :value="i" :key="i">{{ t[0] }}</option>
            </select></label
          >
        </div>
        <div class="r fields">
          <label>开始时间<input v-model="edit.time" type="time" /></label>
          <label>结束时间<input v-model="edit.end" type="time" /></label>
        </div>
        <div v-if="edit.end && (!edit.time || edit.end <= edit.time)" role="alert">
          结束时间须晚于开始时间，且在同一天。
        </div>
        <div class="r">
          <button type="button" v-if="exists" class="danger" @click="remove">
            {{ confirm ? '确认删除' : '删除' }}
          </button>
          <div class="sp"></div>
          <button class="btn primary" :disabled="busy || !edit.title.trim()">保存</button>
        </div>
      </template>
      <template v-else-if="(s.modal === 'app' || removing) && selected">
        <div class="r fields">
          <img class="app-icon" :src="icon(selected.id)" width="48" alt="" />
          <div>
            <h3>{{ selected.name }}</h3>
            <p class="muted">
              {{ selected.builtin ? '官方内置' : '本地应用' }} · {{ selected.id }} · v{{
                selected.version
              }}
            </p>
          </div>
        </div>
        <p v-if="selected.description">{{ selected.description }}</p>
        <UninstallOptions v-if="selected.enabled || removing" v-model="removal"
          :builtin="selected.builtin" :removing="removing ? selected : undefined" />
        <template v-else
          ><div>
            申请权限：{{
              selected.permissions
                .map((x) => (x === 'feed.read' ? '联网读取已配置的推文和媒体' : x === 'storage.read' ? '读取本应用数据' : '写入本应用数据'))
                .join('、') || '无'
            }}
          </div>
          <small v-if="selected.builtin && selected.id === 'x-feed'" class="muted">配置数据源后可在 AWH 运行时后台同步。发送推文给模型前会另行确认。</small>
          <small v-else class="muted">只安装你信任的应用。重新安装时可使用此前保留的数据。</small></template
        >
        <small v-if="selected.enabled && selected.builtin && selected.id === 'x-feed'" class="muted">卸载将停止同步和通知，清除本机保存的数据源凭据。</small>
        <div v-if="removing" class="r fields">
          <div class="sp"></div>
          <button type="button" class="btn" :disabled="busy" @click="s.modal = ''">取消</button>
          <button class="btn danger" :disabled="busy">
            {{ removal.removeData ? '确认移除并删除数据' : '确认移除' }}
          </button>
        </div>
        <button v-else class="btn" :class="selected.enabled ? 'danger' : 'primary'" :disabled="busy">
          {{ !selected.enabled ? '确认安装' : removal.removeData || removal.removeFiles ? '确认卸载并删除' : '确认卸载' }}
        </button>
      </template>
      <template v-else-if="s.modal === 'logout'">
        <p>退出后将关闭所有应用并返回欢迎页。已保存的工作空间数据会保留，临时模型配置会清除。</p>
        <div class="r fields">
          <span class="sp"></span>
          <button type="button" class="btn" @click="s.modal = ''">取消</button>
          <button class="btn primary">退出登录</button>
        </div>
      </template>
      <template v-else-if="s.modal === 'create'">
        <p>
          首版使用清单模板，支持新增、搜索和打卡。确认创建后会在本地应用目录生成独立应用，安装前不会运行。
        </p>
        <template v-if="s.model.url">
          <textarea v-model="text" placeholder="描述清单用途"></textarea
          ><button type="button" class="btn" :disabled="busy" @click="suggest">
            发送描述给模型并生成清单
          </button></template
        >
        <button v-else type="button" class="sm blue" @click="s.show('model')">
          配置模型以使用 AI 生成清单
        </button>
        <input v-model="localName" maxlength="35" placeholder="清单名称，如旅行准备" required /><textarea
          v-model="starters"
          rows="5"
          placeholder="初始事项，每行一项（最多 30 项）"
          maxlength="4000"
        ></textarea
        ><button class="btn primary" :disabled="busy || !localName.trim()">创建清单应用</button>
      </template>
      <template v-else-if="s.modal === 'bot'">
        <button type="button" class="result" @click="s.ask('帮我规划今天的工作')">
          <I name="spark" />日程助手 · 生成本地日程草稿
        </button>
        <button type="button" class="result" @click="s.show('create')">
          <I name="market" />开发助手 · 从清单模板创建应用
        </button>
        <button type="button" class="result" @click="s.show('model')">
          <I name="settings" />配置对话模型
        </button></template
      >
      <template v-else>
        <input v-if="s.modal !== 'alerts'" v-model="s.query" placeholder="输入关键词" />
        <button v-if="s.modal === 'folder'" type="button" class="btn" @click="call('folder')">
          在资源管理器中打开工作空间
        </button>
        <div class="scroll choices">
          <template v-if="s.modal === 'alerts' && s.feed.alerts.length">
            <button v-for="a in s.feed.alerts" :key="a.id" type="button" class="result"
              @click="s.feed.alerts = s.feed.alerts.filter(item => item.id !== a.id); s.openFeed('post', a.id)">
              <img :src="icon('x-feed')" width="18" alt="X" />
              <span class="cut">{{ a.name }} · {{ a.text || a.count + ' 条新推文' }}</span>
            </button>
          </template>
          <template v-if="s.modal === 'search'"
            ><button
              type="button"
              class="result"
              v-for="a in results"
              :key="a.id"
              @click="s.navigate(a.id)"
            >
              <img class="app-icon" :src="icon(a.id)" width="18" alt="" />{{ a.name }}
            </button></template
          >
          <button
            class="result"
            type="button"
            v-for="t in tasks"
            :key="t.id"
            @click="s.edit('plan', t)"
          >
            <I name="tasks" />{{ t.title }}<span class="sp"></span>{{ t.time }}
          </button>
          <p v-if="!tasks.length && !(s.modal === 'alerts' && s.feed.alerts.length) && !(s.modal === 'search' && results.length)" class="muted">
            暂无匹配内容
          </p>
        </div></template
      >
      <p v-if="s.status" role="status" class="sm">{{ s.status }}</p>
    </form>
  </dialog>
</template>
