<script setup lang="ts">
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
import I from '../../packages/ui/Icon.vue'
import { useHub, call, icon } from './store'
import { shareDefaults, type Page } from './preferences'
import { backgrounds } from './backgrounds'
import WindowControls from './WindowControls.vue'
import Activity from './Activity.vue'
import ProfileEditor from './ProfileEditor.vue'
import SettingsActions from './SettingsActions.vue'
import WidgetSettings from './WidgetSettings.vue'
import AppSettings from './AppSettings.vue'
import { chatEndpoint } from '../../packages/shared/chatEndpoint'

const s = useHub()
const pages: Record<Exclude<Page, 'appConfig'>, [string, string]> = {
  profile: ['基本资料', 'profile'],
  activity: ['使用活动', 'stats'],
  agent: ['智能体偏好', 'spark'],
  general: ['通用', 'settings'],
  appearance: ['外观', 'sun'],
  widgets: ['工作台', 'grid'],
  habits: ['工作习惯', 'calendar'],
  alerts: ['通知', 'bell'],
  model: ['模型连接', 'bot'],
  workspace: ['工作空间', 'folder'],
  apps: ['应用配置', 'store'],
  permissions: ['应用权限', 'shield'],
  data: ['数据管理', 'history'],
}
const colors = ['#305bec', '#7951cb', '#b63677', '#b54a14', '#00806e', '#475569']
const sharing = { name: '称呼', occupation: '职业', bio: '个人简介' }
const page = computed(() => s.page!)
const section = computed(() => page.value === 'appConfig' ? 'apps' : page.value)
const current = computed(() => pages[section.value])
const app = computed(() => s.loaded.find((item) => item.id === s.configAppId))
const form = ref<HTMLFormElement>(),
  confirm = ref<HTMLDialogElement>(),
  area = ref<HTMLElement>()
const busy = ref(false),
  error = ref(''),
  editingProfile = ref(false)
const editButton = ref<HTMLButtonElement>()
const state = () => ({
  profile: { ...s.profile },
  agent: { ...s.agent },
  share: { ...s.share },
  general: { ...s.general },
  appearance: { ...s.appearance },
  habits: { ...s.habits },
  alerts: { ...s.alerts },
  model: { ...s.model },
})
const d = ref(state())
const dirty = computed(() => JSON.stringify(d.value) !== JSON.stringify(state()))
const editable = computed(() => page.value in d.value)
let target: Page | undefined
function reset() {
  d.value = state()
  error.value = ''
  editingProfile.value = false
  s.preview = undefined
}
async function editProfile() {
  editingProfile.value = true
  await nextTick()
  form.value?.querySelector<HTMLInputElement>('input[required]')?.focus()
}
async function finishProfile() {
  reset()
  await nextTick()
  editButton.value?.focus()
}
watch(
  () => d.value.appearance,
  (a) => {
    if (page.value === 'appearance') s.preview = { ...a }
  },
  { deep: true }
)
onUnmounted(() => (s.preview = undefined))
watch(
  page,
  async (p) => {
    if (!p) return
    reset()
    await nextTick()
    area.value?.scrollTo(0, 0)
    area.value?.querySelector('h1')?.focus()
  },
  { immediate: true }
)
function leave(next?: Page) {
  if (busy.value || page.value === next) return
  target = next
  if (dirty.value) confirm.value?.showModal()
  else s.page = next
}
function back() {
  if (confirm.value?.open) confirm.value.close()
  else leave()
}
function discard() {
  confirm.value?.close()
  s.page = target
}
defineExpose({ back })
async function test() {
  busy.value = true
  error.value = ''
  try {
    const url = chatEndpoint(d.value.model.url)
    const model = d.value.model.model.trim()
    if (!model) throw Error('请输入模型名称')
    d.value.model.url = url
    await call('model', { ...d.value.model, model }, '连接测试，请回复 OK。')
    s.toast('模型连接成功')
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    error.value = message.replace(/^Error invoking remote method 'host': (?:Error: )?/, '')
  } finally {
    busy.value = false
  }
}
async function save(exit = false) {
  if (busy.value || (page.value === 'profile' && !editingProfile.value)) return
  confirm.value?.close()
  if (!form.value?.reportValidity()) return
  if (page.value === 'profile' && !dirty.value) return finishProfile()
  error.value = ''
  busy.value = true
  const data = d.value
  try {
    switch (page.value) {
      case 'profile': {
        const p = {
          ...data.profile,
          name: data.profile.name.trim(),
          occupation: data.profile.occupation.trim(),
          bio: data.profile.bio.trim(),
        }
        if (!p.name) throw Error('请输入称呼')
        await s.saveSettings(p)
        s.profile = p
        break
      }
      case 'agent':
        await s.saveSettings({ agent: data.agent })
        s.agent = { ...data.agent }
        s.share = { ...data.share }
        break
      case 'model': {
        const model = { ...data.model, url: data.model.url.trim(), model: data.model.model.trim() }
        if (model.url) model.url = chatEndpoint(model.url)
        if (!model.url && (model.key || model.model))
          throw Error('请填写完整请求地址，或选择使用本地规则')
        if (model.url !== s.model.url) s.share = { ...shareDefaults }
        s.model = model
        break
      }
      case 'general':
        localStorage.setItem('awh:general', JSON.stringify(data.general))
        s.general = { ...data.general }
        break
      case 'appearance':
        localStorage.setItem('awh:appearance', JSON.stringify(data.appearance))
        s.appearance = { ...data.appearance }
        break
      case 'habits':
        if (data.habits.start >= data.habits.end) throw Error('工作结束时间必须晚于开始时间')
        await s.saveSettings({ habits: data.habits })
        s.habits = { ...data.habits }
        break
      case 'alerts':
        await s.saveSettings({ alerts: data.alerts })
        s.alerts = { ...data.alerts }
        break
    }
    s.toast(current.value[0] + '已保存')
    if (page.value === 'profile' && !exit) return finishProfile()
    reset()
    if (exit) s.page = target
  } catch (e) {
    error.value = '未保存，请检查后重试。' + String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="prefs">
    <nav aria-label="个人资料与设置">
      <button class="return" @click="back">
        <I name="back" />{{ s.active === 'market' && !s.modal ? '返回应用市场' : '返回工作台' }}
      </button>
      <template v-for="([title, ic], key) in pages" :key="key">
        <small v-if="key === 'profile' || key === 'general'">{{
          key === 'profile' ? '个人资料' : '设置'
        }}</small>
        <button :aria-current="section === key ? 'page' : undefined" @click="leave(key)">
          <I :name="ic" :size="19" />{{ title }}
        </button>
      </template>
    </nav>
    <div class="prefcontent">
      <div class="prefbar" @dblclick.self="call('max')"><WindowControls /></div>
      <div ref="area" class="scroll">
        <section :class="{ 'widget-page': page === 'widgets' }">
          <div class="between pageheading">
            <h1 tabindex="-1">{{ page === 'appConfig' && app ? app.name : current[0] }}</h1>
            <button v-if="page === 'appConfig'" class="blue" @click="leave('apps')">
              全部应用 <I name="right" :size="14" />
            </button>
            <div v-if="page === 'profile'" class="flex">
              <template v-if="editingProfile">
                <button class="plain" type="button" :disabled="busy" @click="finishProfile">
                  取消
                </button>
                <button class="btn primary" type="submit" form="preferences-form" :disabled="busy">
                  保存
                </button>
              </template>
              <button v-else ref="editButton" class="btn primary" type="button" @click="editProfile">
                编辑
              </button>
            </div>
          </div>
          <form v-if="editable" id="preferences-form" ref="form" @submit.prevent="save()">
            <fieldset :disabled="busy">
              <ProfileEditor
                v-if="page === 'profile'"
                :key="editingProfile ? 'edit' : 'view'"
                v-model="d.profile"
                :editing="editingProfile"
              />
              <template v-else-if="page === 'agent'">
                <h2>回复方式</h2>
                <label class="setting"
                  >回复语言<select v-model="d.agent.language">
                    <option>跟随提问语言</option>
                    <option>简体中文</option>
                    <option>繁體中文</option>
                    <option>English</option>
                    <option>日本語</option>
                  </select></label
                >
                <label class="setting"
                  >回复风格<select v-model="d.agent.style">
                    <option>跟随提问要求</option>
                    <option>先给结论</option>
                    <option>简洁直接</option>
                    <option>详细分步骤</option>
                  </select></label
                >
                <label class="wide"
                  >自定义指令 <small>仅随模型对话发送，最多 2000 字</small>
                  <textarea
                    v-model="d.agent.instructions"
                    maxlength="2000"
                    rows="3"
                    placeholder="例如，涉及产品改动时，先给设计方案，等我确认后再执行。"
                  ></textarea>
                </label>
                <div class="between block">
                  <h2>允许智能体使用的资料</h2>
                  <button class="blue" type="button" @click="leave('profile')">
                    查看资料 <I name="right" :size="14" />
                  </button>
                </div>
                <p>
                  {{
                    s.model.url
                      ? '授权只对本次会话有效，发送至 ' + s.model.url
                      : '连接模型后可逐项授权。头像和使用活动不会发送给模型。'
                  }}
                </p>
                <label class="setting" v-for="(title, k) in sharing" :key="k"
                  ><span
                    >{{ title }}<small>{{ s.profile[k] || '尚未填写' }}</small></span
                  >
                  <input
                    type="checkbox"
                    role="switch"
                    v-model="d.share[k]"
                    :disabled="!s.model.url || !s.profile[k]"
                /></label>
              </template>
              <template v-else-if="page === 'general'">
                <h2>启动与窗口</h2>
                <label class="setting"
                  >启动时打开<select v-model="d.general.startup">
                    <option>工作台首页</option>
                    <option>上次打开的标签页</option>
                    <option>应用市场</option>
                  </select></label
                >
                <label class="setting"
                  >启动时折叠侧边栏<input
                    type="checkbox"
                    role="switch"
                    v-model="d.general.collapsed"
                /></label>
                <label class="setting"
                  >记住窗口大小和位置<input
                    type="checkbox"
                    role="switch"
                    v-model="d.general.rememberSize"
                /></label>
                <h2>工作台</h2>
                <label class="setting"
                  >首页时间格式<select v-model="d.general.clock12">
                    <option :value="false">24 小时制</option>
                    <option :value="true">12 小时制</option>
                  </select></label
                >
                <label class="setting"
                  >启动时默认展开应用右侧栏<input
                    type="checkbox"
                    role="switch"
                    v-model="d.general.assistant"
                /></label>
              </template>
              <template v-else-if="page === 'appearance'">
                <h2>主题</h2>
                <div class="themes">
                  <button
                    v-for="(theme, k) in ['跟随系统', '浅色', '深色']"
                    :key="theme"
                    type="button"
                    :aria-pressed="d.appearance.theme === theme"
                    @click="d.appearance.theme = theme"
                  >
                    <span class="sample"
                      ><i v-if="k !== 2"></i><i v-if="k !== 1" class="dark"></i
                      ><I v-if="d.appearance.theme === theme" name="check" :size="21" /></span
                    >{{ theme }}
                  </button>
                </div>
                <h2 id="backgrounds-heading">工作台背景</h2>
                <div class="themes backgrounds" role="group" aria-labelledby="backgrounds-heading">
                  <button
                    v-for="item in backgrounds"
                    :key="item.id"
                    type="button"
                    :aria-pressed="d.appearance.background === item.id"
                    @click="d.appearance.background = item.id"
                  >
                    <span class="sample">
                      <img v-if="item.src" :src="item.src" alt="" />
                      <I v-if="d.appearance.background === item.id" name="check" :size="19" />
                    </span>
                    {{ item.name }}
                  </button>
                </div>
                <h2>界面样式</h2>
                <div class="setting">
                  强调色
                  <div class="colors flex">
                    <button
                      type="button"
                      v-for="(color, j) in colors"
                      :key="color"
                      :aria-label="['蓝色', '紫色', '玫红', '橙色', '青绿', '石墨'][j]"
                      :aria-pressed="d.appearance.accent === color"
                      :style="{ background: color }"
                      @click="d.appearance.accent = color"
                    >
                      <I v-if="d.appearance.accent === color" name="check" />
                    </button>
                  </div>
                </div>
                <label class="setting"
                  >工作台缩放<select v-model="d.appearance.zoom">
                    <option v-for="n in [90, 100, 110, 125]" :key="n" :value="n">{{ n }}%</option>
                  </select></label
                >
                <label class="setting"
                  >列表密度<select v-model="d.appearance.density">
                    <option>紧凑</option>
                    <option>标准</option>
                    <option>宽松</option>
                  </select></label
                >
                <label class="setting"
                  >减少动态效果<input type="checkbox" role="switch" v-model="d.appearance.reduce"
                /></label>
              </template>
              <template v-else-if="page === 'habits'">
                <h2>工作规划组件</h2>
                <label class="setting"
                  >每周开始于<select v-model="d.habits.sunday">
                    <option :value="false">星期一</option>
                    <option :value="true">星期日</option>
                  </select></label
                >
                <label class="setting"
                  ><span>工作日</span
                  ><select v-model="d.habits.workdays">
                    <option :value="5">周一至周五</option>
                    <option :value="6">周一至周六</option>
                    <option :value="7">每天</option>
                  </select></label
                >
                <h2>本地排程</h2>
                <p>用于 AI 助手生成的今日排程草稿，确认后才会更新工作规划。</p>
                <label class="setting"
                  >开始时间<input required type="time" v-model="d.habits.start"
                /></label>
                <label class="setting"
                  >结束时间<input required type="time" v-model="d.habits.end"
                /></label>
                <label class="setting"
                  >默认任务时长<select v-model="d.habits.duration">
                    <option v-for="n in [15, 30, 45, 60, 90]" :value="n" :key="n">
                      {{ n }} 分钟
                    </option>
                  </select></label
                >
                <label class="setting"
                  >避开午休时段（12:00 – 13:00）<input
                    type="checkbox"
                    role="switch"
                    v-model="d.habits.lunch"
                /></label>
              </template>
              <template v-else-if="page === 'alerts'">
                <h2>任务提醒</h2>
                <p>工作台运行时，在窗口内提醒今天尚未完成的定时任务。</p>
                <label class="setting"
                  >工作台内提醒<input type="checkbox" role="switch" v-model="d.alerts.enabled"
                /></label>
                <label class="setting"
                  >提前提醒<select :disabled="!d.alerts.enabled" v-model="d.alerts.lead">
                    <option :value="0">到点提醒</option>
                    <option v-for="n in [5, 10, 30]" :key="n" :value="n">提前 {{ n }} 分钟</option>
                  </select></label
                >
                <label class="setting"
                  >22:00 至次日 08:00 免打扰<input
                    type="checkbox"
                    role="switch"
                    v-model="d.alerts.quiet"
                    :disabled="!d.alerts.enabled"
                /></label>
              </template>
              <template v-else-if="page === 'model'">
                <div class="between">
                  <h2>模型服务</h2>
                  <button
                    class="btn"
                    type="button"
                    @click="d.model = { url: '', model: '', key: '' }"
                  >
                    使用本地规则
                  </button>
                </div>
                <p>兼容 Chat Completions。连接信息仅本次会话有效，切换地址会重置个人资料授权。</p>
                <label class="wide"
                  >完整请求地址<input
                    type="url"
                    v-model.trim="d.model.url"
                    autocomplete="off"
                    placeholder="http://localhost:11434/v1/chat/completions"
                    @change="d.model.url !== s.model.url && (d.model.key = '')"
                /></label>
                <label class="wide"
                  >模型名称<input v-model.trim="d.model.model" :required="!!d.model.url"
                /></label>
                <label class="wide"
                  >API Key<input type="password" autocomplete="off" v-model="d.model.key"
                /></label>
                <div class="setting">
                  <small>测试仅发送固定文字。对话附带智能体偏好、当前页面类型、日期和可用工具。任务列表留在本机。</small
                  ><button type="button" class="btn" :disabled="!d.model.url" @click="test">
                    测试连接
                  </button>
                </div>
              </template>
              <div v-if="page !== 'profile'" class="savebar flex">
                <small v-if="page === 'agent'">仅适用于模型对话。</small>
                <button class="plain right" type="button" @click="reset">取消</button>
                <button class="btn primary" :disabled="!dirty">
                  {{
                    busy
                      ? '正在处理…'
                      : page === 'agent'
                        ? '保存偏好'
                        : page === 'model'
                          ? '应用到本次会话'
                          : '应用更改'
                  }}
                </button>
              </div>
              <p v-if="error" role="alert">{{ error }}</p>
            </fieldset>
          </form>
          <Activity
            v-if="page === 'profile' || page === 'activity'"
            :key="page"
            :compact="page === 'profile'"
            @details="leave('activity')"
          />
          <template v-else-if="page === 'apps'">
            <button v-for="item in s.loaded" :key="item.id" class="setting app-entry" @click="s.configureApp(item.id)">
              <img class="app-icon" width="36" :src="icon(item.id)" alt="" />
              <span class="sp">{{ item.name }}<small>{{ item.builtin ? '官方内置' : '本地应用' }} · v{{ item.version }}</small></span>
              <I name="right" :size="16" />
            </button>
            <p v-if="!s.loaded.length">暂无已安装的应用。</p>
          </template>
          <WidgetSettings v-else-if="page === 'widgets'" @filter="area?.scrollTo(0, 0)" />
          <fieldset v-else-if="page === 'appConfig'" :disabled="busy">
            <AppSettings v-model:busy="busy" :app="app" />
          </fieldset>
          <SettingsActions v-else-if="!editable" :key="page" />
        </section>
      </div>
    </div>
    <dialog ref="confirm" aria-label="尚未保存" @cancel.prevent="confirm?.close()">
      <h2>要保存对{{ current[0] }}的更改吗？</h2>
      <div class="flex block">
        <button class="btn" autofocus @click="confirm?.close()">继续编辑</button>
        <button class="btn danger" @click="discard">放弃更改</button>
        <button class="btn primary" @click="save(true)">保存并离开</button>
      </div>
    </dialog>
  </div>
</template>
