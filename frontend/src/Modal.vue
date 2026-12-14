<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useHub, call, icon } from './store'
import I from '../../packages/ui/Icon.vue'
import { tags } from '../../packages/shared/model'
const s = useHub(),
  title: Record<string, string> = {
    settings: '设置',
    app: '应用管理',
    create: '创建本地应用',
    search: '搜索工作空间',
    bot: '智能体',
    alerts: '今日提醒',
    folder: '文件中心',
  }
const edit = s.draft,
  selected = s.selection
const starters = ref('')
const name = ref(s.user),
  config = ref({ ...s.model }),
  localName = ref(''),
  text = ref(''),
  confirm = ref(false),
  busy = ref(false)
const clear = ref(false)
async function clearSamples() {
  if (!clear.value) {
    clear.value = true
    return
  }
  for (const id of ['plan', 'note', 'day']) {
    if (s.enabled(id))
      await s.put(
        id,
        s.items[id].filter((t) => !t.id.startsWith('sample-'))
      )
  }
  s.modal = ''
  s.toast('已清除已加载应用的示例记录')
}
const dialog = ref<HTMLDialogElement>()
const matches = (v: string) => v.toLowerCase().includes(s.query.toLowerCase().trim())
const notes = computed(() => s.items.note.filter((t) => matches(t.title + ' ' + t.body)))
const tasks = computed(() =>
  s.items.plan.filter(
    (t) => matches(t.title) && (s.modal !== 'alerts' || (!t.done && t.date === s.today))
  )
)
const results = computed(() => s.loaded.filter((t) => matches(t.name)))
const exists = computed(() => s.items[s.editId]?.some((t) => t.id === edit?.id))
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
        if (
          !edit?.title.trim() ||
          !edit.date ||
          (s.editId === 'day' && String(edit.end) <= String(edit.time))
        )
          return
        await s.update(s.editId, edit)
        if (s.editId === 'day') s.date = edit.date
        break
      case 'app':
        await s.toggleApp()
        break
      case 'settings':
        if (!name.value.trim()) return
        await call('settings', { name: name.value.trim() })
        s.user = name.value.trim()
        s.model = { ...config.value }
        s.toast('设置已保存')
        break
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
        s.toast('已登记到本地应用，请在市场中确认加载')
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
  <dialog ref="dialog" @cancel.prevent="s.modal = ''" @click.self="s.modal = ''">
    <form class="modal" @submit.prevent="save">
      <div class="r titlebar">
        <h2>
          {{
            s.modal === 'edit'
              ? (exists ? '编辑' : '新建') + (s.editId === 'plan' ? '任务' : '日程')
              : title[s.modal]
          }}
        </h2>
        <div class="sp"></div>
        <button type="button" title="关闭对话框" @click="s.modal = ''"><I name="close" /></button>
      </div>
      <template v-if="s.modal === 'edit' && edit">
        <input v-model="edit.title" placeholder="输入标题" maxlength="100" required />
        <div class="r fields">
          <label>日期<input v-model="edit.date" type="date" required /></label
          ><label>时间<input v-model="edit.time" type="time" required /></label>
          <label v-if="s.editId === 'day'">结束<input v-model="edit.end" type="time" required /></label>
          <label v-else
            >分类<select v-model="edit.tag">
              <option v-for="(t, i) in tags" :value="i" :key="i">{{ t[0] }}</option>
            </select></label
          >
        </div>
        <p class="danger" v-if="s.editId === 'day' && String(edit.time) >= String(edit.end)">
          结束时间需晚于开始时间
        </p>
        <div class="r">
          <button type="button" v-if="exists" class="danger" @click="remove">
            {{ confirm ? '确认删除' : '删除' }}
          </button>
          <div class="sp"></div>
          <button class="btn primary" :disabled="busy || !edit.title.trim()">保存</button>
        </div>
      </template>
      <template v-else-if="s.modal === 'app' && selected">
        <div class="r fields">
          <img :src="icon(selected.id)" width="48" />
          <div>
            <h3>{{ selected.name }}</h3>
            <p class="muted">
              {{ selected.builtin ? '官方内置' : '本地应用' }} · {{ selected.id }} · v{{
                selected.version
              }}
            </p>
          </div>
        </div>
        <p>{{ selected.description }}</p>
        <p v-if="selected.enabled">卸载将关闭应用并撤销权限，应用文件和已保存的数据会保留。</p>
        <template v-else
          ><div>
            申请权限：{{
              selected.permissions
                .map((x) => (x === 'storage.read' ? '读取本应用数据' : '写入本应用数据'))
                .join('、') || '无'
            }}
          </div>
          <small class="muted">只加载你信任的应用。重新加载时可使用此前保存的数据。</small></template
        >
        <button class="btn" :class="selected.enabled ? 'danger' : 'primary'" :disabled="busy">
          {{ selected.enabled ? '卸载应用' : '确认加载' }}
        </button>
      </template>
      <template v-else-if="s.modal === 'settings'">
        <label>显示名称<input v-model="name" maxlength="16" required /></label>
        <div>
          <div class="sm">当前工作空间</div>
          {{ s.root }}
        </div>
        <button type="button" class="btn" @click="call('choose')">选择其他工作空间并重启</button>
        <button type="button" class="btn danger" @click="clearSamples">
          {{ clear ? '确认清除（含修改过的示例）' : '清除已加载应用的示例数据' }}
        </button>
        <details>
          <summary>模型连接 · 可选</summary>
          <p class="sm">仅当前会话生效。仅发送你提交的提问。默认在本机按规则排程。</p>
          <label
            >兼容 Chat Completions 的完整地址<input
              type="url"
              v-model="config.url"
              placeholder="http://localhost:11434/v1/chat/completions"
          /></label>
          <label>模型名称<input v-model="config.model" :required="!!config.url" /></label>
          <label>API Key<input v-model="config.key" autocomplete="off" type="password" /></label>
        </details>
        <button class="btn primary">保存设置</button>
      </template>
      <template v-else-if="s.modal === 'create'">
        <p>
          首版使用清单模板，支持新增、搜索和打卡。确认创建后会在本地应用目录生成独立应用，加载前不会运行。
        </p>
        <template v-if="s.model.url">
          <textarea v-model="text" placeholder="描述清单用途"></textarea
          ><button type="button" class="btn" :disabled="busy" @click="suggest">
            发送描述给模型并生成清单
          </button></template
        >
        <button v-else type="button" class="sm blue" @click="s.show('settings')">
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
        <button type="button" class="result" @click="s.show('settings')">
          <I name="settings" />配置对话模型
        </button></template
      >
      <template v-else>
        <input v-if="s.modal !== 'alerts'" v-model="s.query" placeholder="输入关键词" />
        <button v-if="s.modal === 'folder'" type="button" class="btn" @click="call('folder')">
          在资源管理器中打开工作空间
        </button>
        <div class="scroll choices">
          <template v-if="s.modal === 'search'"
            ><button
              type="button"
              class="result"
              v-for="a in results"
              :key="a.id"
              @click="s.navigate(a.id)"
            >
              <img :src="icon(a.id)" width="18" />{{ a.name }}
            </button></template
          >
          <template v-if="s.modal !== 'alerts'"
            ><button
              class="result"
              type="button"
              v-for="n in notes"
              :key="n.id"
              @click="s.launch('note', n.id)"
            >
              <I name="edit" />{{ n.title }}
            </button></template
          >
          <template v-if="s.modal !== 'folder'"
            ><button
              class="result"
              type="button"
              v-for="t in tasks"
              :key="t.id"
              @click="s.edit('plan', t)"
            >
              <I name="tasks" />{{ t.title }}<span class="sp"></span>{{ t.time }}
            </button></template
          >
          <p
            v-if="
              !(
                (s.modal === 'search' && results.length) ||
                (s.modal !== 'alerts' && notes.length) ||
                (s.modal !== 'folder' && tasks.length)
              )
            "
            class="muted"
          >
            暂无匹配内容
          </p>
        </div></template
      >
      <p v-if="s.status" role="status" class="sm">{{ s.status }}</p>
    </form>
  </dialog>
</template>
