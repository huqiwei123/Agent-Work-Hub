import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { dayKey, type AppInfo, type Catalog, type Item } from '../../packages/shared/model'
export const call = window.desktop.call
export const order = ['plan', 'note', 'day', 'time', 'wallet', 'save', 'chart', 'code', 'habit']
export const icon = (id: string) => './' + (order.includes(id) ? id : 'code') + '.svg'
export const useHub = defineStore('hub', () => {
  const apps = ref<AppInfo[]>([]),
    issues = ref<string[]>([]),
    root = ref('')
  const active = ref('home'),
    tabs = ref(['home', 'plan', 'note']),
    modal = ref(''),
    assistant = ref(false),
    mini = ref(false)
  const history = ref(['home']),
    pos = ref(0),
    user = ref('Hu'),
    status = ref(''),
    ready = ref(false)
  const today = ref(dayKey()),
    items = ref<Record<string, Item[]>>({ plan: [], note: [], day: [], wallet: [] })
  const date = ref(today.value),
    selection = ref<AppInfo>(),
    draft = ref<Item>(),
    editId = ref('plan')
  const query = ref(''),
    request = ref(''),
    token = ref(0),
    model = ref({ url: '', model: '', key: '' })
  const loaded = computed(() => apps.value.filter((a) => a.enabled))
  const tasks = computed(() =>
    items.value.plan
      .filter((t) => t.date === today.value)
      .sort(
        (a, b) => Number(!!a.done) - Number(!!b.done) || String(a.time).localeCompare(String(b.time))
      )
  )
  const events = computed(() =>
    items.value.day
      .filter((t) => t.date === date.value)
      .sort((a, b) => String(a.time).localeCompare(String(b.time)))
  )
  const find = (id: string) => apps.value.find((a) => a.id === id)
  const enabled = (id: string) => !!find(id)?.enabled
  let timer = 0
  function toast(msg: string) {
    status.value = msg
    clearTimeout(timer)
    timer = window.setTimeout(() => (status.value = ''), 4000)
  }
  function fail(e: unknown) {
    toast(e instanceof Error ? e.message : String(e))
  }
  function show(name: string) {
    status.value = ''
    query.value = ''
    modal.value = name
  }
  async function refresh(id: string) {
    if (!Object.hasOwn(items.value, id)) return
    items.value[id] = enabled(id) && find(id)?.builtin ? await call('get', id) : []
  }
  async function applyCatalog(c: Catalog) {
    apps.value = c.apps.sort(
      (a, b) =>
        (order.indexOf(a.id) < 0 ? 99 : order.indexOf(a.id)) -
        (order.indexOf(b.id) < 0 ? 99 : order.indexOf(b.id))
    )
    issues.value = c.issues
    root.value = c.root
    const ok = (id: string) => ['home', 'market'].includes(id) || enabled(id)
    tabs.value = tabs.value.filter(ok)
    if (!ok(active.value)) navigate('market')
    await Promise.all(Object.keys(items.value).map(refresh))
  }
  async function init() {
    const settings = await call('settings')
    const name = await call('name')
    user.value = settings.name || name.charAt(0).toUpperCase() + name.slice(1)
    await applyCatalog(await call('scan'))
    ready.value = true
  }
  function navigate(id: string, remember = true) {
    if (id !== 'home' && id !== 'market' && !enabled(id)) {
      navigate('market')
      return
    }
    if (!tabs.value.includes(id)) id === 'market' ? tabs.value.splice(1, 0, id) : tabs.value.push(id)
    modal.value = ''
    active.value = id
    if (remember && id !== history.value[pos.value]) {
      history.value.splice(pos.value + 1, Infinity, id)
      pos.value++
    }
    if (id === 'market') assistant.value = false
  }
  function jump(n: number) {
    const next = pos.value + n
    if (history.value[next]) {
      pos.value = next
      navigate(history.value[next], false)
    }
  }
  function close(id: string) {
    if (id === 'home') return
    const index = tabs.value.indexOf(id)
    if (index >= 0) tabs.value.splice(index, 1)
    if (active.value === id) navigate(tabs.value[Math.max(index - 1, 0)])
    if (id !== 'market') void call('close', id)
  }
  async function launch(id: string, key?: string, type = 'open') {
    if (!enabled(id)) {
      navigate('market')
      return
    }
    navigate(id)
    await call('open', id)
    if (key) await call('tell', id, type, key)
  }
  function manage(app: AppInfo) {
    selection.value = app
    show('app')
  }
  async function toggleApp() {
    const a = selection.value!
    const catalog = await call('toggle', a.id, a.hash, !a.enabled)
    await applyCatalog(catalog)
    modal.value = ''
    toast(a.enabled ? '已卸载，应用数据已保留' : '已加载到我的应用')
  }
  function edit(id: string, row?: Partial<Item>) {
    if (!enabled(id)) {
      navigate('market')
      return
    }
    draft.value = {
      title: '',
      date: id === 'day' ? date.value : today.value,
      time: '10:00',
      end: '10:30',
      id: crypto.randomUUID(),
      tag: 0,
      ...row,
    }
    editId.value = id
    show('edit')
  }
  async function put(id: string, rows: Item[]) {
    await call('put', id, JSON.parse(JSON.stringify(rows)))
    items.value[id] = rows
  }
  async function update(id: string, t: Item, remove = false) {
    const list = items.value[id].filter((x) => x.id !== t.id)
    if (!remove) list.push({ ...t, title: t.title.trim() })
    await put(id, list)
  }
  function ask(text = '') {
    request.value = text.trim()
    token.value++
    assistant.value = true
    modal.value = ''
  }
  function keyboard(key: string) {
    if (key === 'Escape') {
      if (modal.value) modal.value = ''
      else assistant.value = false
    } else if (key.toLowerCase() === 'k') show('search')
  }
  window.desktop.listen(async ({ type, payload }) => {
    try {
      if (type === 'catalog') await applyCatalog(payload)
      if (type === 'changed') await refresh(payload)
      if (type === 'error') toast(payload)
      if (type === 'failure') {
        close(payload)
        toast('应用停止响应，请重新打开')
      }
      if (type === 'shortcut') keyboard(payload)
      if (type === 'action') {
        const { id, type: action, data } = payload
        if (action === 'edit') edit(id, data)
        if (action === 'assistant') ask('帮我安排今天的工作')
        if (action === 'calendar') await launch('day', data, 'date')
      }
    } catch (e) {
      fail(e)
    }
  })
  return {
    apps,
    issues,
    root,
    active,
    tabs,
    modal,
    assistant,
    mini,
    history,
    pos,
    user,
    status,
    ready,
    today,
    date,
    items,
    selection,
    draft,
    editId,
    query,
    model,
    request,
    token,
    loaded,
    tasks,
    events,
    find,
    enabled,
    show,
    toast,
    fail,
    applyCatalog,
    init,
    navigate,
    jump,
    close,
    launch,
    manage,
    toggleApp,
    edit,
    put,
    update,
    ask,
    keyboard,
  }
})
