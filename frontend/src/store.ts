import { newConnection, type Connection } from '../../packages/shared/agent'
import { feedSession } from './feed'
import { feedId, isFeed } from '../../packages/shared/feed'
import { defineStore } from 'pinia'
import { validAvatar } from './avatars'
import { ref, computed, shallowRef, watch } from 'vue'
import { recordActivity, type Activity } from '../../packages/shared/activity'
import {
  addWidget,
  type Placement,
  type WidgetBackgrounds,
  type WidgetId,
} from '../../packages/shared/widgets'
import {
  profileDefaults,
  agentDefaults,
  habitsDefaults,
  alertDefaults,
  shareDefaults,
  devicePreferences,
  values,
  loadUsage,
  type Page,
} from './preferences'
import { dayKey, type AppInfo, type Catalog, type Item, type PlanCategory, type UninstallOptions } from '../../packages/shared/model'
const pages = ['home', 'widgetBoard', 'market', 'bot', 'folder']
export const call = window.desktop.call
export const signedOut = localStorage.getItem('awh:signedOut') === '1'
export function setSignedOut(value: boolean) {
  if (value) localStorage.setItem('awh:signedOut', '1')
  else localStorage.removeItem('awh:signedOut')
  return call('reload')
}
export function appSource(app: AppInfo) {
  return app.builtin ? '官方应用' : '本地应用'
}
export function icon(id: string): string {
  return useHub().find(id)?.iconImage ?? (id === 'plan' ? './plan.png' : './code.svg')
}
export const useHub = defineStore('hub', () => {
  const feed = feedSession()
  const apps = ref<AppInfo[]>([]),
    issues = ref<string[]>([]),
    root = ref('')
  const active = ref('home'),
    tabs = ref(['plan']),
    modal = ref(''),
    planOpen = ref(false),
    otherOpen = ref(false),
    mini = ref(false)
  const rightOpen = computed({
    get: () => active.value === 'plan' ? planOpen.value : otherOpen.value,
    set(open: boolean) {
      if (active.value === 'plan') planOpen.value = open
      else otherOpen.value = open
    },
  })
  const history = ref(['home']),
    pos = ref(0),
    status = ref(''),
    ready = ref(false)
  const page = ref<Page>(),
    configAppId = ref(''),
    profile = ref({ ...profileDefaults }),
    agent = ref({ ...agentDefaults }),
    share = ref({ ...shareDefaults }),
    habits = ref({ ...habitsDefaults }),
    alerts = ref({ ...alertDefaults })
  const planCategories = shallowRef<PlanCategory[]>([])
  const user = computed(() => profile.value.name)
  const device = devicePreferences()
  const usage = ref<Activity>({ since: dayKey(), paused: false, apps: [] })
  const usageError = ref('')
  function saveUsage(data: Activity) {
    localStorage.setItem('awh:usage:' + root.value, JSON.stringify(data))
    usage.value = data
    usageError.value = ''
  }
  function countVisit(id: string) {
    const app = find(id)
    if (!app || usage.value.paused || usageError.value) return
    try {
      const data: Activity = JSON.parse(JSON.stringify(usage.value))
      recordActivity(data, app, dayKey())
      saveUsage(data)
    } catch {
      usageError.value = '使用记录保存失败，已暂停计数。'
    }
  }
  async function saveSettings(patch: Record<string, unknown>) {
    await call('settings', JSON.parse(JSON.stringify(patch)))
  }
  const widgets = ref<Placement[]>([])
  const widgetBackgrounds = ref<WidgetBackgrounds>({})
  const widgetError = ref('')
  // Keep the latest widget selection available while a workspace write is in flight.
  type WidgetUpdate = { layout: Placement[]; images?: WidgetBackgrounds }
  const pendingWidgets = shallowRef<WidgetUpdate>()
  const selectionLayout = computed(() => pendingWidgets.value?.layout ?? widgets.value)
  const selectionImages = computed(() => pendingWidgets.value?.images ?? widgetBackgrounds.value)
  function toggleWidget(id: WidgetId) {
    const current = selectionLayout.value
    const next = current.some((item) => item.id === id)
      ? current.filter((item) => item.id !== id)
      : addWidget(current, id)
    return applyWidgets(next, pendingWidgets.value?.images)
  }
  function setWidgetImage(id: WidgetId, image?: string) {
    const images = { ...selectionImages.value }
    if (image) images[id] = image
    else delete images[id]
    return applyWidgets(selectionLayout.value, images)
  }
  async function applyWidgets(layout: Placement[], images?: WidgetBackgrounds) {
    const writing = !!pendingWidgets.value
    pendingWidgets.value = { layout, images }
    if (writing) return
    while (pendingWidgets.value) {
      const next: WidgetUpdate = pendingWidgets.value
      try {
        await saveWidgets(next.layout, next.images)
      } catch (e) {
        if (next === pendingWidgets.value) fail(e)
      }
      // A newer selection includes all preceding changes. Only the last write clears it.
      if (next === pendingWidgets.value) pendingWidgets.value = undefined
    }
  }
  async function saveWidgets(layout: Placement[], backgrounds?: WidgetBackgrounds) {
    const images = backgrounds && { ...backgrounds }
    widgets.value = await call('widgets', layout.map(({ id, slot }) => ({ id, slot })), images)
    if (images) widgetBackgrounds.value = images
    widgetError.value = ''
  }
  async function loadWidgets() {
    try {
      const layout = await call('widgets')
      widgets.value = layout.widgets
      widgetBackgrounds.value = layout.backgrounds
      widgetError.value = ''
    } catch (error) {
      widgetError.value = '无法读取组件台布局。' + String(error)
    }
  }
  const today = ref(dayKey()),
    items = ref<Record<string, Item[]>>({ plan: [] })
  const date = ref(today.value),
    selection = ref<AppInfo>(),
    draft = ref<Item>(),
    editId = ref('plan')
  const query = ref(''),
    request = ref(''),
    token = ref(0),
    connections = ref<Connection[]>([])
  const model = computed(() => connections.value.find(c => c.primary) ?? newConnection())
  const loaded = computed(() => apps.value.filter((a) => a.enabled))
  watch(() => model.value.id, () => {
    feed.conversation.value = []
    feed.working.value = false
  })
  const activeApp = computed(() => loaded.value.find((app) => app.id === active.value))
  function instructionsFor(connection: string) {
    const a = agent.value,
      p = profile.value
    return [
      a.language !== agentDefaults.language && '回复语言：' + a.language,
      a.style !== agentDefaults.style && '回复风格：' + a.style,
      a.instructions.trim(),
      connection === model.value.id && share.value.name && '称呼：' + p.name,
      connection === model.value.id && share.value.occupation && p.occupation && '职业：' + p.occupation,
      connection === model.value.id && share.value.bio && p.bio && '个人简介：' + p.bio,
    ]
      .filter(Boolean)
      .join('\n')
  }
  const tasks = computed(() =>
    items.value.plan
      .filter((t) => t.date === today.value)
      .sort(
        (a, b) =>
          Number(!!a.done) - Number(!!b.done) || String(a.time).localeCompare(String(b.time))
      )
  )
  const find = (id: string) => apps.value.find((a) => a.id === id)
  const enabled = (id: string) => !!find(id)?.enabled
  const favoriteIds = ref<string[]>([])
  const favorites = computed(() =>
    favoriteIds.value.map(find).filter((app): app is AppInfo => !!app?.enabled)
  )
  async function setFavorite(id: string, on: boolean) {
    if (favoriteIds.value.includes(id) === on || (on && !enabled(id))) return
    const next = on ? [...favoriteIds.value, id] : favoriteIds.value.filter((item) => item !== id)
    await saveSettings({ favorites: next })
    favoriteIds.value = next
  }
  // A pinned timer and its tab share one isolated app and one writer.
  const pinnedTimers = computed(() => new Set(
    loaded.value.filter(a => a.widget && widgets.value.some(w => w.id === 'app:' + a.id)).map(a => a.id)
  ))
  watch(pinnedTimers, (current, previous) => {
    for (const id of previous)
      if (!current.has(id) && !tabs.value.includes(id)) void call('close', id)
  })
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
    if (name === 'profile' || name === 'settings' || name === 'model') {
      page.value = name === 'settings' ? 'general' : name
      return
    }
    query.value = ''
    modal.value = name
  }
  async function refresh(id: string) {
    if (!Object.hasOwn(items.value, id)) return
    items.value[id] = enabled(id) && find(id)?.builtin ? await call('get', id) : []
  }
  async function applyCatalog(c: Catalog) {
    const previousFeed = find(feedId)
    apps.value = c.apps
    issues.value = c.issues
    root.value = c.root
    tabs.value = tabs.value.filter(enabled)
    if (!pages.includes(active.value) && !enabled(active.value)) navigate('market')
    await Promise.all(Object.keys(items.value).map(refresh))
    const reader = find(feedId)
    if (!isFeed(reader)) {
      feed.reset()
      if (modal.value === 'feed') modal.value = ''
    } else if (!isFeed(previousFeed) || reader?.hash !== previousFeed?.hash) {
      await call('open', feedId).catch(fail)
    }
  }
  async function init() {
    const settings = await call('settings')
    const name = await call('name')
    profile.value = values(profileDefaults, settings)
    if (!profile.value.name.trim())
      profile.value.name = name.charAt(0).toUpperCase() + name.slice(1)
    if (!validAvatar(profile.value.avatar)) profile.value.avatar = ''
    agent.value = values(agentDefaults, settings.agent)
    habits.value = values(habitsDefaults, settings.habits)
    alerts.value = values(alertDefaults, settings.alerts)
    if (Array.isArray(settings.planCategories))
      planCategories.value = settings.planCategories.filter((c: PlanCategory) =>
        typeof c?.id === 'string' && typeof c.name === 'string' && c.name.trim())
    await applyCatalog(await call('scan'))
    if (Array.isArray(settings.favorites))
      favoriteIds.value = [...new Set<string>(settings.favorites.filter(enabled))]
    connections.value = await call('connections')
    await loadWidgets()
    try {
      usage.value = loadUsage(root.value)
      if (!localStorage.getItem('awh:usage:' + root.value)) saveUsage(usage.value)
    } catch {
      usageError.value = '使用记录读取失败，请在数据管理中重置。'
    }
    const prefs = device.general.value
    mini.value = prefs.collapsed
    if (prefs.startup === '应用市场') navigate('market')
    if (
      prefs.startup === '上次打开的标签页' ||
      (import.meta.env.DEV && !localStorage.getItem('awh:general'))
    ) {
      const previous = localStorage.getItem('awh:last:' + root.value)
      if (previous && (pages.includes(previous) || enabled(previous))) navigate(previous)
    }
    otherOpen.value = prefs.assistant
    ready.value = true
  }
  function navigate(id: string, remember = true) {
    if (!pages.includes(id)) {
      if (!enabled(id)) {
        navigate('market')
        return
      }
      if (!tabs.value.includes(id)) tabs.value.push(id)
    }
    modal.value = ''
    if (id === feedId && active.value !== id && isFeed(find(id))) void feed.tell('opened')
    if (active.value === feedId && id !== feedId && isFeed(find(feedId))) void feed.tell('hidden')
    active.value = id
    if (root.value) {
      try {
        localStorage.setItem('awh:last:' + root.value, id)
      } catch {
        toast('本机存储空间不足，无法记住上次打开的页面')
      }
    }
    if (remember && id !== history.value[pos.value]) {
      history.value.splice(pos.value + 1, Infinity, id)
      pos.value++
    }
  }
  function jump(n: number) {
    const next = pos.value + n
    if (history.value[next]) {
      pos.value = next
      navigate(history.value[next], false)
    }
  }
  function close(id: string) {
    if (pages.includes(id)) return
    const index = tabs.value.indexOf(id)
    if (index >= 0) tabs.value.splice(index, 1)
    if (active.value === id) navigate(tabs.value[Math.max(index - 1, 0)] ?? 'home')
    if (!isFeed(find(id)) && !pinnedTimers.value.has(id)) void call('close', id)
  }
  async function openFeed(type: string, payload?: string) {
    if (!isFeed(find(feedId))) return
    page.value = undefined
    navigate(feedId)
    await call('open', feedId)
    await feed.tell(type, payload)
  }
  function manage(app: AppInfo, action: 'app' | 'removeApp' = 'app') {
    if (app.builtin) return
    selection.value = app
    show(action)
  }
  async function removeApp(app: AppInfo, removeData: boolean) {
    const catalog = await call('removeApp', app.id, app.hash, app.enabled, removeData)
    await applyCatalog(catalog)
    if (catalog.failed.length) toast('未能完整删除' + catalog.failed.join('和') + '，请检查应用目录')
    else toast(removeData ? '已从市场移除并删除应用数据' : '已从市场移除，应用数据已保留')
    await setFavorite(app.id, false).catch(fail)
  }
  function configureApp(id: string) {
    if (!enabled(id)) return
    status.value = ''
    configAppId.value = id
    page.value = 'appConfig'
  }
  async function toggleApp(a: AppInfo, options: UninstallOptions) {
    const catalog = await call('toggle', a.id, a.hash, !a.enabled, { ...options })
    await applyCatalog(catalog)
    if (!a.enabled) toast('已安装到我的应用')
    else if (catalog.failed.length) toast('已卸载，未能完整删除' + catalog.failed.join('和'))
    else if (options.removeFiles) toast(options.removeData ? '已卸载并删除应用文件和数据' : '已删除应用文件，数据已保留')
    else toast(options.removeData ? '已卸载并删除应用数据' : '已卸载，应用文件和数据已保留')
    if (a.enabled) await setFavorite(a.id, false).catch(fail)
  }
  function edit(id: string, row?: Partial<Item>, mode: 'edit' | 'timelineTask' | 'newTodo' = 'edit') {
    if (!enabled(id)) {
      navigate('market')
      return
    }
    draft.value = {
      title: '',
      date: today.value,
      time: row?.id ? '' : '10:00',
      id: crypto.randomUUID(),
      ...row,
      tag: planCategories.value.some(c => c.id === row?.tag) ? row?.tag : '',
    }
    editId.value = id
    show(mode)
  }
  async function put(id: string, rows: Item[]) {
    await call('put', id, JSON.parse(JSON.stringify(rows)))
    items.value[id] = rows
  }
  async function update(id: string, t: Item, remove = false) {
    const list = items.value[id].filter((x) => x.id !== t.id)
    if (!remove) list.push({ ...t, title: t.title.trim(), changed: Date.now() })
    await put(id, list)
  }
  function ask(text = '') {
    request.value = text.trim()
    token.value++
    if (activeApp.value) {
      rightOpen.value = true
      modal.value = ''
    } else navigate('bot')
  }
  function keyboard(key: string) {
    if (page.value) return
    if (key === 'Escape') {
      if (modal.value) modal.value = ''
      else if (activeApp.value) rightOpen.value = false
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
        if (id === feedId && isFeed(find(id))) {
          if (action === 'feed-preview') feed.preview.value = data
          if (action === 'feed-alert') {
            feed.alerts.value = [data, ...feed.alerts.value.filter(a => a.id !== data.id)].slice(0, 20)
            toast(data.name + ' 发布了 ' + data.count + ' 条新推文')
          }
          if (active.value !== id) return
          if (action === 'feed-connect' || action === 'feed-ai') {
            feed.connection.value = action === 'feed-connect' ? data : undefined
            feed.prompt.value = action === 'feed-ai' ? data : undefined
            show('feed')
          }
          if (action === 'feed-panel') {
            rightOpen.value = true
            feed.panel.value = 'profile'
          }
          if (action === 'feed-close') rightOpen.value = false
          return
        }
        if (action === 'edit') edit(id, data)
        if (id === 'plan' && (action === 'newTodo' || action === 'timelineTask')) edit(id, data, action)
        if (action === 'assistant') ask('帮我安排今天的工作')
      }
    } catch (e) {
      fail(e)
    }
  })
  return {
    feed,
    openFeed,
    page,
    configAppId,
    planCategories,
    configureApp,
    profile,
    agent,
    share,
    habits,
    alerts,
    instructionsFor,
    ...device,
    usage,
    usageError,
    saveUsage,
    countVisit,
    saveSettings,
    apps,
    issues,
    root,
    active,
    tabs,
    modal,
    rightOpen,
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
    connections,
    model,
    request,
    token,
    loaded,
    favorites,
    setFavorite,
    activeApp,
    tasks,
    widgets,
    selectionLayout,
    selectionImages,
    toggleWidget,
    setWidgetImage,
    widgetBackgrounds,
    widgetError,
    saveWidgets,
    loadWidgets,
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
    manage,
    removeApp,
    toggleApp,
    edit,
    put,
    update,
    ask,
    keyboard,
  }
})
