<script setup lang="ts">
import { usePageHistory } from '../../packages/sdk/navigation'
import { computed, ref, shallowRef, watch } from 'vue'
import { Copy, Eye, EyeOff, Globe, KeyRound, LockKeyhole, Pencil, Plus, RefreshCw, Search, Star, Trash2, Vault as Safe } from 'lucide-vue-next'
import { messageOf, notify, uid } from '../../packages/sdk/desk'
import DeskDialog from '../../packages/ui/DeskDialog.vue'
import DeskStatus from '../../packages/ui/DeskStatus.vue'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import { webAddress, type Login } from '../../packages/shared/browser'
import { generatePassword, readVault, seal, unlock, type Account, type Vault } from './vault'

const ready = ref(false)
const exists = ref(false)
const busy = ref(false)
const error = ref('')
const master = ref('')
const repeat = ref('')
const box = shallowRef<Vault>()
const pending = ref<Login>()
const draft = ref<Account>()
const deleting = ref(false)
const reveal = ref(false)
const favorites = ref(false)
const search = ref('')
const selected = ref('')
usePageHistory(() => box.value ? [favorites.value, selected.value] : undefined, ([starred, id]) => {
  search.value = ''
  favorites.value = starred
  selected.value = id
  reveal.value = false
}, {
  blocked: () => !!draft.value || busy.value || deleting.value,
  valid: ([, id]) => !id || !!box.value?.accounts.some(a => a.id === id),
})
const filtered = computed(() => {
  const text = search.value.toLowerCase().trim()
  return box.value?.accounts.filter(a => (!favorites.value || a.favorite) &&
    [a.title, a.username, a.origin].some(s => s.toLowerCase().includes(text)))
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN')) ?? []
})
const current = computed(() => filtered.value.find(a => a.id === selected.value) ?? filtered.value[0])
const matching = computed(() => draft.value && box.value?.accounts.find(a =>
  a.origin === draft.value!.origin && a.username === draft.value!.username.trim() && a.origin))
const updating = computed(() => pending.value && matching.value)
let epoch = 0
let timer = 0
let hide = 0
function activity() {
  clearTimeout(timer)
  timer = window.setTimeout(lock, 5 * 60 * 1000)
}
window.addEventListener('pointerdown', activity)
window.addEventListener('keydown', activity)
watch([current, draft], () => reveal.value = false)
watch(reveal, show => {
  clearTimeout(hide)
  if (show) hide = window.setTimeout(() => reveal.value = false, 15000)
})

function cancel() {
  draft.value = pending.value = undefined
  deleting.value = reveal.value = false
  error.value = ''
}
function lock() {
  epoch++
  clearTimeout(timer)
  box.value = undefined
  master.value = repeat.value = search.value = selected.value = ''
  favorites.value = false
  cancel()
}
window.awh.listen(({ type, payload }) => {
  if (type === 'lock') lock()
  if (type === 'review-login') {
    pending.value = payload
    activity()
    if (box.value) edit()
  }
})
window.awh.read().then(value => {
  exists.value = !!readVault(value)
  ready.value = true
}).catch(e => error.value = messageOf(e))

async function enter() {
  if (busy.value) return
  if (!exists.value && master.value !== repeat.value) {
    error.value = '两次输入的主密码不一致'
    return
  }
  const version = epoch
  busy.value = true
  error.value = ''
  try {
    const saved = readVault(await window.awh.read())
    if (!!saved !== exists.value) throw Error('密码箱已变化，请关闭后重新打开')
    const unlocked = await unlock(master.value, saved)
    if (version !== epoch) return
    if (!saved) {
      const encrypted = await seal(unlocked)
      if (version !== epoch) return
      await window.awh.save(encrypted)
      exists.value = true
    }
    if (version !== epoch) return
    box.value = unlocked
    activity()
    if (pending.value) edit()
  } catch (e) {
    if (version === epoch) error.value = messageOf(e)
  } finally {
    master.value = repeat.value = ''
    busy.value = false
  }
}

function edit(item?: Account) {
  error.value = ''
  const login = pending.value
  draft.value = item ? { ...item } : {
    id: uid(), title: login ? new URL(login.origin).host : '', origin: '', username: '', password: '',
    note: '', favorite: false, changed: 0, ...login,
  }
}

async function commit(account: Account, remove = false) {
  if (busy.value || !box.value) return
  error.value = ''
  const original = box.value
  busy.value = true
  try {
    const accounts = original.accounts.filter(a => a.id !== account.id)
    if (!remove) accounts.push({ ...account, changed: Date.now() })
    const next = { ...original, accounts }
    const encrypted = await seal(next)
    if (box.value !== original) return
    await window.awh.save(encrypted)
    if (box.value !== original) return
    box.value = next
    selected.value = account.id
    if (draft.value) search.value = ''
    if (draft.value && !account.favorite) favorites.value = false
    cancel()
    notify(remove ? '已删除' : '已保存')
  } catch (e) {
    if (box.value === original) error.value = messageOf(e)
  } finally { busy.value = false }
}

function save() {
  const item = draft.value!
  item.username = item.username.trim()
  item.title = item.title.trim()
  if (!item.username || !item.title || !item.password) {
    error.value = '请填写名称、账号和密码'
    return
  }
  const site = item.origin.trim()
  if (site) {
    const url = webAddress(site.includes('://') ? site : 'https://' + site)
    if (!url) {
      error.value = '请检查网站地址'
      return
    }
    item.origin = url.origin
  } else item.origin = ''
  const other = matching.value
  if (other && other.id !== item.id) {
    if (pending.value) return commit({ ...other, password: item.password })
    error.value = '此网站已有相同账号，请编辑已有项目'
    return
  }
  return commit(item)
}
async function copy(text: string) {
  try {
    await window.awh.builtin('copyLogin', text)
    notify('已复制，30 秒后清除剪贴板')
  } catch { notify('无法复制，请重试', true) }
}
</script>

<template>
  <main v-if="!box" class="gate scroll">
    <form class="stack" @submit.prevent="enter">
      <span class="vault-icon"><Safe /></span>
      <h1>{{ exists ? '解锁密码箱' : '创建密码箱' }}</h1>
      <div v-if="pending" class="pending line">
        <KeyRound /><span class="grow cut">待保存 · {{ pending.origin }}</span>
        <button type="button" @click="cancel">取消</button>
      </div>
      <template v-if="ready">
        <label class="field"><span>主密码</span>
          <input v-model="master" autofocus type="password" required autocomplete="off" maxlength="1024"
            :placeholder="exists ? '输入主密码' : '至少 12 个字符'" />
        </label>
        <label v-if="!exists" class="field"><span>确认主密码</span>
          <input v-model="repeat" type="password" required autocomplete="off" maxlength="1024" />
        </label>
        <p v-if="!exists" class="subtle">请妥善保管主密码。忘记后将无法恢复已保存的账号和密码。</p>
        <button class="action solid" :disabled="busy">{{ exists ? '解锁' : '创建密码箱' }}</button>
      </template>
      <p v-if="error" role="alert" class="warn">{{ error }}</p>
    </form>
  </main>
  <main v-else class="vault">
    <header class="line">
      <span class="vault-icon"><Safe /></span><h1>密码箱</h1>
      <span class="grow" />
      <button class="action solid" :disabled="busy" @click="edit()"><Plus />新建账号</button>
      <button class="icon-btn quiet" title="锁定密码箱" @click="lock"><LockKeyhole /></button>
    </header>
    <div class="columns grow">
      <aside class="stack">
        <label class="find-box"><Search /><input v-model="search" type="search" placeholder="搜索名称、网站或账号" /></label>
        <GlassTrack class="toggle-set">
          <button :aria-pressed="!favorites" @click="favorites = false">全部</button>
          <button :aria-pressed="favorites" @click="favorites = true"><Star />收藏</button>
        </GlassTrack>
        <div class="scroll">
          <button v-for="account in filtered" :key="account.id" class="rail-link" :aria-current="current === account"
            @click="selected = account.id">
            <span class="site">{{ account.title[0].toUpperCase() }}</span>
            <span class="grow"><b class="cut">{{ account.title }}</b><small class="cut">{{ account.username }}</small></span>
            <Star v-if="account.favorite" class="favorite" />
          </button>
        </div>
      </aside>
      <article v-if="current" class="scroll">
        <div class="stack details">
          <div class="line">
            <span class="site">{{ current.title[0].toUpperCase() }}</span>
            <h2 class="grow cut">{{ current.title }}</h2>
            <button class="icon-btn" title="收藏" :aria-pressed="current.favorite" :disabled="busy"
              @click="commit({ ...current, favorite: !current.favorite })"><Star :class="{ favorite: current.favorite }" /></button>
            <button class="action" :disabled="busy" @click="edit(current)"><Pencil />编辑</button>
          </div>
          <div class="tile">
            <div class="line">
              <div class="grow"><small>账号</small><p>{{ current.username }}</p></div>
              <button class="icon-btn" title="复制账号" @click="copy(current.username)"><Copy /></button>
            </div>
            <div class="line">
              <div class="grow"><small>密码</small><p class="mono">{{ reveal ? current.password : '••••••••••••' }}</p></div>
              <button class="icon-btn" :title="reveal ? '隐藏密码' : '显示密码'" @click="reveal = !reveal"><EyeOff v-if="reveal" /><Eye v-else /></button>
              <button class="icon-btn" title="复制密码" @click="copy(current.password)"><Copy /></button>
            </div>
            <div v-if="current.origin" class="line"><Globe class="quiet" /><p>{{ current.origin }}</p></div>
          </div>
          <div v-if="current.note" class="tile"><div><small>备注</small><p>{{ current.note }}</p></div></div>
          <footer class="line">
            <small class="grow">更新于 {{ new Date(current.changed).toLocaleString('zh-CN') }}</small>
            <button class="icon-btn warn" title="删除账号" :disabled="busy" @click="deleting = true"><Trash2 /></button>
          </footer>
          <p v-if="error && !draft && !deleting" role="alert" class="warn">{{ error }}</p>
        </div>
      </article>
      <div v-else class="blank-slate">
        <KeyRound /><h2>{{ search ? '没有匹配的账号' : favorites ? '还没有收藏' : '还没有账号' }}</h2>
        <button v-if="!search && !favorites" class="action" :disabled="busy" @click="edit()">添加第一个账号</button>
      </div>
    </div>
    <DeskDialog v-if="draft" :title="updating ? '更新已保存的密码' : pending ? '保存浏览器登录' : draft.changed ? '编辑账号' : '新建账号'"
      :submit="updating ? '更新密码' : '保存'" :disabled="busy" @close="cancel" @submit="save">
      <label v-if="!updating" class="field"><span>名称</span><input v-model="draft.title" maxlength="120" autofocus required /></label>
      <label class="field"><span>网站</span><input v-model="draft.origin" :readonly="!!pending" placeholder="example.com" maxlength="2048" /></label>
      <label class="field"><span>账号</span><input v-model="draft.username" autocomplete="off" required maxlength="512" /></label>
      <div class="field">
        <span>密码</span>
        <div class="line">
          <input v-model="draft.password" class="grow mono" aria-label="密码" :type="reveal ? 'text' : 'password'"
            autocomplete="off" spellcheck="false" required maxlength="4096" />
          <button class="icon-btn" type="button" title="显示或隐藏密码" @click="reveal = !reveal"><EyeOff v-if="reveal" /><Eye v-else /></button>
          <button v-if="!pending" type="button" class="action" @click="draft.password = generatePassword()"><RefreshCw />生成</button>
        </div>
      </div>
      <label v-if="!updating" class="field"><span>备注</span><textarea v-model="draft.note" maxlength="4096" rows="2" /></label>
      <p v-else class="subtle">将替换「{{ updating.title }}」的密码，保留名称和备注。</p>
      <p v-if="error" role="alert" class="warn">{{ error }}</p>
    </DeskDialog>
    <DeskDialog v-if="deleting && current" danger title="删除账号？" submit="删除" :disabled="busy"
      @close="cancel" @submit="commit(current, true)">
      <p>删除「{{ current.title }}」后无法恢复。</p>
      <p v-if="error" role="alert" class="warn">{{ error }}</p>
    </DeskDialog>
  </main>
  <DeskStatus />
</template>

<style src="./vault.css"></style>
