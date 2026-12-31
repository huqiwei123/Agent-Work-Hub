import { newConnection, type Connection } from '../../packages/shared/agent'
import type { FeatureModels } from '../../packages/shared/featureModels'
import { assistantEnabled, type AssistantPolicy } from '../../packages/shared/assistantPolicy'
import { feedSession } from './feed'
import { feedId, isFeed } from '../../packages/shared/feed'
import { defineStore } from 'pinia'
import { systemFonts } from './systemFonts'
import { fontSizes, noteFontSize } from '../../apps/notebook/book'
import { covers } from '../../apps/notebook/art'
import type { CalloutStyle } from '../../apps/notebook/callouts'
import { validAvatar } from './avatars'
import { ref, computed, shallowRef, watch } from 'vue'
import { recordActivity, type Activity } from '../../packages/shared/activity'
import type { Placement, WidgetBackgrounds } from '../../packages/shared/widgets'
import type { Habit } from '../../packages/shared/routine'
import {
  profileDefaults,
  agentDefaults,
  habitsDefaults,
  alertDefaults,
  shareDefaults,
  devicePreferences,
  deviceDefaults,
  lookDefaults,
  values,
  loadUsage,
  type Page,
} from './preferences'
import { dayKey, type AppInfo, type Catalog, type Item, type PlanCategory, type UninstallOptions } from '../../packages/shared/model'
import type { SplitEdge } from '../../packages/ui/splitEdge'
import { restoreLayout, type SplitLayout } from './sessionLayout'
const pages = ['home', 'widgetBoard', 'market', 'bot', 'folder', 'agentManager']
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
  return useHub().find(id)?.iconImage ?? (id === 'plan' ? './plan.png' : id === 'codex' ? './codex.svg' : './code.svg')
}
export const useHub = defineStore('hub', () => {
  const connections = ref<Connection[]>([])
  const featureModels = ref<FeatureModels>({})
  const model = computed<Connection>(() => connections.value.find(c => c.primary) ?? newConnection())
  const apps = ref<AppInfo[]>([]),
    issues = ref<string[]>([]),
    root = ref('')
  const feed = feedSession(connections, model, computed(() => apps.value.find(a => a.id === feedId)?.policy?.model))
  const active = ref('home'),
    tabs = ref(['plan']),
    detached = ref(new Set<string>()),
    dockedTabs = computed(() => tabs.value.filter(id => !detached.value.has(id))),
    pinnedTabs = shallowRef<string[]>([]),
    modal = ref(''),
    diagramId = ref(''),
    planOpen = ref(false),
    readerOpen = ref(false),
    notebookOpen = ref(true),
    noteFileId = ref(''),
    otherOpen = ref(false),
    mini = ref(false)
  const split = ref<SplitLayout>()
  const sidebarTabs = ref<Record<string, string>>({})
  const pdfSession = ref('')
  let pendingPdf = ''
  async function restorePdf() {
    if (!pendingPdf) return
    const reference = pendingPdf
    pendingPdf = ''
    await call('tell', 'pdf', 'pdf-restore', reference)
  }
  watch(() => tabs.value.includes('pdf'), open => {
    if (!open) pendingPdf = pdfSession.value = ''
  })
  const pair = computed(() => split.value?.ids.includes(active.value) ? split.value : undefined)
  const companion = computed(() => pair.value?.ids.find(id => id !== active.value))
  // Native focus still belongs to the clicked pane. Only the sidebar follows the pin.
  const sidebarId = computed(() => pair.value?.pinnedAgent ?? active.value)
  function tabGroup(id: string) {
    return split.value?.ids.includes(id) ? split.value.ids : [id]
  }
  // Both panes share the same group, even while another tab is active.
  const tabGroups = computed(() => [...new Set(dockedTabs.value.map(tabGroup))])
  function endSplit() {
    split.value = undefined
  }
  function canSplitTab(id: string) {
    const ids = dockedTabs.value
    return id !== active.value && ids.includes(active.value) && ids.includes(id)
  }
  function splitTab(id: string, edge: SplitEdge) {
    if (!canSplitTab(id)) return
    const other = active.value
    const first = edge === 'left' || edge === 'top'
    const axis = edge === 'left' || edge === 'right' ? 'x' : 'y'
    const ratio = pair.value?.axis === axis ? pair.value.ratio : 0.5
    split.value = { ids: first ? [id, other] : [other, id], axis, ratio }
    navigate(id)
  }
  watch(dockedTabs, ids => {
    if (split.value?.ids.some(id => !ids.includes(id))) endSplit()
  })
  watch(() => active.value === feedId || companion.value === feedId, visible => {
    if (!visible && !detached.value.has(feedId) && isFeed(find(feedId))) void feed.tell('hidden')
  })
  function sidebarOpenFor(id: string) {
    return id === 'plan' ? planOpen : id === 'reader' ? readerOpen : id === 'notebook' ? notebookOpen : otherOpen
  }
  const rightOpen = computed({
    get: () => sidebarOpenFor(sidebarId.value).value,
    set(open: boolean) {
      sidebarOpenFor(sidebarId.value).value = open
      if (!open && pair.value?.pinnedAgent) {
        pair.value.pinnedAgent = undefined
        sidebarOpenFor(active.value).value = false
      }
    },
  })
  const status = ref(''),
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
  async function importAppData(ids: string[]) {
    try {
      const config = await call('importAppData', ids)
      if (config.planCategories) planCategories.value = config.planCategories
      if (ids.includes('notebook')) loadNotebookSettings(await call('settings'))
      if (ids.includes(feedId)) feed.reset()
    } finally {
      for (const id of ids) {
        if (id === feedId) void call('open', id, 'background').catch(fail)
        if (pinnedTimers.value.has(id))
          void call('open', id).then(() => call('tell', id, 'countdown', 'sync')).catch(fail)
      }
    }
  }
  const widgets = ref<Placement[]>([])
  const widgetBackgrounds = ref<WidgetBackgrounds>({})
  const widgetError = ref('')
  async function saveWidgets(layout: Placement[]) {
    widgets.value = await call('widgets', layout.map((item) => ({ ...item })))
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
    routines = shallowRef<Habit[]>([]),
    items = ref<Record<string, Item[]>>({ plan: [] })
  const date = ref(today.value),
    timelineFolded = ref({ home: false, plan: false }),
    notebookAutoComplete = ref(false),
    notebookSpellcheck = ref(false),
    notebookOutlineRuler = ref(false),
    notebookCover = ref<keyof typeof covers | ''>('ink'),
    notebookFont = ref(''),
    notebookFontSize = ref(fontSizes.base),
    notebookCallouts = shallowRef<CalloutStyle[]>([]),
    selection = ref<AppInfo>(),
    draft = ref<Item>(),
    editId = ref('plan')
  function setTimelineFolded(view: 'home' | 'plan', folded: boolean) {
    timelineFolded.value[view] = folded
    void saveSettings({ timelineFolded: timelineFolded.value }).catch(fail)
  }
  const query = ref(''),
    request = ref(''),
    token = ref(0)
  const loaded = computed(() => apps.value.filter((a) => a.enabled))
  const activeApp = computed(() => loaded.value.find((app) => app.id === active.value))
  const sidebarApp = computed(() => loaded.value.find(app => app.id === sidebarId.value))
  const floatingAssistant = computed(() => device.general.value.floatingAssistant && !rightOpen.value &&
    assistantEnabled(activeApp.value) && !page.value && !modal.value && !diagramId.value && !detached.value.has(active.value))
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
  const sidebarOrder = shallowRef<string[]>([])
  const sidebarApps = computed(() => {
    const order = new Map(sidebarOrder.value.map((id, index) => [id, index]))
    const rank = (app: AppInfo) => order.get(app.id) ?? order.size
    return loaded.value.toSorted((a, b) => rank(a) - rank(b))
  })
  async function saveSidebarOrder(apps: AppInfo[]) {
    const previous = sidebarOrder.value
    const next = apps.map(app => app.id)
    sidebarOrder.value = next
    try {
      await saveSettings({ sidebarOrder: next })
    } catch (error) {
      if (sidebarOrder.value === next) sidebarOrder.value = previous
      fail(error)
    }
  }
  const favoriteIds = ref<string[]>([])
  const favorites = computed(() =>
    favoriteIds.value.map(find).filter((app): app is AppInfo => !!app?.enabled)
  )
  async function saveFavorites(apps: AppInfo[]) {
    const next = apps.map(app => app.id)
    if (next.length === favoriteIds.value.length && next.every((id, i) => id === favoriteIds.value[i])) return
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
    if (id === 'routine') {
      routines.value = enabled(id) && find(id)?.builtin ? await call('get', id) : []
      return
    }
    if (!Object.hasOwn(items.value, id)) return
    items.value[id] = enabled(id) && find(id)?.builtin ? await call('get', id) : []
  }
  async function applyCatalog(c: Catalog) {
    const previousFeed = find(feedId)
    apps.value = c.apps
    issues.value = c.issues
    root.value = c.root
    tabs.value = tabs.value.filter(enabled)
    if (!pages.includes(active.value) && !enabled(active.value))
      navigate(companion.value && enabled(companion.value) ? companion.value : 'market')
    if (pinnedTabs.value.some(id => !enabled(id)))
      await savePinnedTabs(pinnedTabs.value.filter(enabled))
    await Promise.all([...Object.keys(items.value), 'routine'].map(refresh))
    const reader = find(feedId)
    if (!isFeed(reader)) {
      feed.reset()
      if (modal.value === 'feed') modal.value = ''
    } else if (!isFeed(previousFeed) || reader?.hash !== previousFeed?.hash) {
      await call('open', feedId, 'background').catch(fail)
    }
  }
  function syncPreferences(changed = false) {
    return call('syncPrefs', {
      appearance: localStorage.getItem('awh:appearance') || '',
      general: localStorage.getItem('awh:general') || '',
    }, changed)
  }
  window.addEventListener('online', () => void call('syncWake').catch(fail))
  function loadNotebookSettings(settings: Record<string, any>) {
    notebookAutoComplete.value = settings.notebookAutoComplete === true
    notebookSpellcheck.value = settings.notebookSpellcheck === true
    notebookOutlineRuler.value = settings.notebookOutlineRuler === true
    notebookCover.value = settings.notebookCover === '' || Object.hasOwn(covers, settings.notebookCover) ? settings.notebookCover : 'ink'
    notebookFont.value = typeof settings.notebookFont === 'string' ? settings.notebookFont : ''
    notebookFontSize.value = noteFontSize(settings.notebookFontSize)
    notebookCallouts.value = Array.isArray(settings.notebookCallouts) ? settings.notebookCallouts : []
  }
  async function init(syncOnly = false) {
    if (!syncOnly) await syncPreferences()
    const settings = await call('settings')
    const name = await call('name')
    profile.value = values(profileDefaults, settings)
    if (!profile.value.name.trim())
      profile.value.name = name.charAt(0).toUpperCase() + name.slice(1)
    if (!validAvatar(profile.value.avatar)) profile.value.avatar = ''
    agent.value = values(agentDefaults, settings.agent)
    habits.value = values(habitsDefaults, settings.habits)
    alerts.value = values(alertDefaults, settings.alerts)
    timelineFolded.value = values({ home: false, plan: false }, settings.timelineFolded)
    loadNotebookSettings(settings)
    if (syncOnly) {
      if (!settings.planCategories) planCategories.value = []
      if (!settings.pinnedTabs) pinnedTabs.value = []
      if (!settings.sidebarOrder) sidebarOrder.value = []
      if (!settings.favorites) favoriteIds.value = []
    }
    if (Array.isArray(settings.planCategories))
      planCategories.value = settings.planCategories.filter((c: PlanCategory) =>
        typeof c?.id === 'string' && typeof c.name === 'string' && c.name.trim())
    if (Array.isArray(settings.pinnedTabs))
      pinnedTabs.value = [...new Set<string>(settings.pinnedTabs)]
    if (!syncOnly) await applyCatalog(await call('scan'))
    tabs.value = [...new Set([...tabs.value, ...pinnedTabs.value.filter(enabled)])]
    if (Array.isArray(settings.sidebarOrder))
      sidebarOrder.value = [...new Set<string>(settings.sidebarOrder.filter(enabled))]
    if (Array.isArray(settings.favorites))
      favoriteIds.value = [...new Set<string>(settings.favorites.filter(enabled))]
    if (syncOnly) return
    connections.value = await call('connections')
    featureModels.value = await call('featureModels')
    await loadWidgets()
    try {
      usage.value = loadUsage(root.value)
      if (!localStorage.getItem('awh:usage:' + root.value)) saveUsage(usage.value)
    } catch {
      usageError.value = '使用记录读取失败，请在数据管理中重置。'
    }
    const prefs = device.general.value
    mini.value = prefs.collapsed
    readerOpen.value = otherOpen.value = prefs.assistant
    try {
      const saved = restoreLayout(localStorage.getItem('awh:layout:' + root.value), enabled,
        id => assistantEnabled(find(id)), pages, pinnedTabs.value)
      if (saved) {
        tabs.value = saved.tabs
        split.value = saved.split
        sidebarTabs.value = saved.sidebarTabs
        pendingPdf = pdfSession.value = saved.pdf
        for (const [id, open] of saved.right) sidebarOpenFor(id).value = open
        if (saved.split?.pinnedAgent) sidebarOpenFor(saved.split.pinnedAgent).value = true
      }
      if (prefs.startup === '上次打开的标签页') {
        const previous = saved?.active ?? localStorage.getItem('awh:last:' + root.value)
        if (previous && (pages.includes(previous) || enabled(previous))) navigate(previous)
        mini.value = saved?.mini ?? prefs.collapsed
      }
    } catch {
      toast('无法读取上次的标签页布局')
    }
    if (prefs.startup === '应用市场') navigate('market')
    ready.value = true
  }
  watch(() => ready.value && JSON.stringify({
    tabs: tabs.value, active: active.value, split: split.value, mini: mini.value,
    right: Object.fromEntries(tabs.value.map(id => [id, sidebarOpenFor(id).value])),
    sidebarTabs: sidebarTabs.value, pdf: pdfSession.value,
  }), layout => {
    if (!layout || !root.value) return
    try {
      localStorage.setItem('awh:layout:' + root.value, layout)
    } catch {
      toast('本机存储空间不足，无法记住标签页布局')
    }
  })
  function navigate(id: string) {
    if (!pages.includes(id)) {
      if (!enabled(id)) {
        navigate('market')
        return
      }
      if (!tabs.value.includes(id)) tabs.value.push(id)
    }
    modal.value = ''
    if (detached.value.has(id)) {
      void call('appWindow', id).catch(fail)
      return
    }
    active.value = id
    if (root.value) {
      try {
        localStorage.setItem('awh:last:' + root.value, id)
      } catch {
        toast('本机存储空间不足，无法记住上次打开的页面')
      }
    }
  }
  function reorderTab(id: string, index: number) {
    const groups = tabGroups.value.slice()
    const from = groups.findIndex(group => group.includes(id))
    if (from < 0 || from === index) return
    const [group] = groups.splice(from, 1)
    groups.splice(index, 0, group)
    const order = groups.flat()
    // Detached windows retain their slots when they return.
    let i = 0
    tabs.value = tabs.value.map(tab => detached.value.has(tab) ? tab : order[i++])
    const pinned = tabs.value.filter(tab => pinnedTabs.value.includes(tab))
    if (pinned.some((tab, i) => tab !== pinnedTabs.value[i])) void savePinnedTabs(pinned)
  }
  async function savePinnedTabs(next: string[]) {
    const previous = pinnedTabs.value
    pinnedTabs.value = next
    try {
      await saveSettings({ pinnedTabs: next })
    } catch (error) {
      if (pinnedTabs.value === next) pinnedTabs.value = previous.filter(enabled)
      fail(error)
    }
  }
  function showTabMenu(id: string) {
    const closable = dockedTabs.value.filter(tab => !pinnedTabs.value.includes(tab))
    const group = tabGroup(id)
    void call('tabMenu', id, {
      pinned: pinnedTabs.value.includes(id),
      others: closable.some(tab => !group.includes(tab)),
      all: closable.length > 0,
    }).catch(fail)
  }
  function neighbor(remaining: string[]) {
    if (companion.value && remaining.includes(companion.value)) return companion.value
    const before = tabs.value.slice(0, tabs.value.indexOf(active.value))
    return before.findLast(id => remaining.includes(id)) ?? remaining[0] ?? 'home'
  }
  function closeTabs(ids: string[], keep?: string) {
    const kept = keep ? tabGroup(keep) : []
    const closing = ids.filter(id =>
      !kept.includes(id) && dockedTabs.value.includes(id) && !pinnedTabs.value.includes(id)
    )
    if (!closing.length) return
    const remaining = tabs.value.filter(id => !closing.includes(id))
    if (closing.includes(active.value)) {
      navigate(keep ?? neighbor(remaining.filter(id => !detached.value.has(id))))
    }
    tabs.value = remaining
    if (closing.includes(feedId) && feed.inherited.value != null) feed.toggleBranch()
    for (const id of closing) {
      if (!isFeed(find(id)) && !pinnedTimers.value.has(id)) void call('close', id)
    }
  }
  function appFailed(id: string) {
    if (pinnedTabs.value.includes(id)) {
      if (active.value === id) navigate(companion.value ?? 'home')
      if (split.value?.ids.includes(id)) endSplit()
    }
    closeTabs([id])
  }
  async function openFeed(type: string, payload?: string) {
    if (!isFeed(find(feedId))) return
    page.value = undefined
    navigate(feedId)
    await call('open', feedId)
    await feed.tell(type, payload)
  }
  async function openRoutine(tab: string, id?: string, date = today.value, start = false) {
    if (!find('routine')?.builtin) return
    page.value = undefined
    navigate('routine')
    await call('open', 'routine')
    await call('tell', 'routine', 'routine-open', { tab, id, date, start })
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
    await saveFavorites(favorites.value).catch(fail)
    if (sidebarOrder.value.includes(app.id)) await saveSidebarOrder(sidebarApps.value)
  }
  async function saveAssistant(app: AppInfo, policy: AssistantPolicy) {
    const updated = await call('saveAssistant', app.id, app.hash, JSON.parse(JSON.stringify(policy)), app.policyRevision)
    const index = apps.value.findIndex(a => a.id === app.id && a.hash === app.hash)
    if (index >= 0) apps.value[index] = updated
  }
  function configureApp(id: string) {
    if (!enabled(id)) return
    status.value = ''
    configAppId.value = id
    page.value = 'apps'
  }
  async function toggleApp(a: AppInfo, options: UninstallOptions) {
    const catalog = await call('toggle', a.id, a.hash, !a.enabled, { ...options })
    await applyCatalog(catalog)
    if (!a.enabled) toast('已安装到我的应用')
    else if (catalog.failed.length) toast('已卸载，未能完整删除' + catalog.failed.join('和'))
    else if (options.removeFiles) toast(options.removeData ? '已卸载并删除应用文件和数据' : '已删除应用文件，数据已保留')
    else toast(options.removeData ? '已卸载并删除应用数据' : '已卸载，应用文件和数据已保留')
    if (a.enabled) await saveFavorites(favorites.value).catch(fail)
    if (sidebarOrder.value.length) await saveSidebarOrder(sidebarApps.value)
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
    if (activeApp.value && !assistantEnabled(activeApp.value)) return toast('该应用未接入 AWH 智能体。')
    if (pair.value?.pinnedAgent) pair.value.pinnedAgent = active.value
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
  // Hold the image order in the host. The application receives only the active file's one-use ID.
  let imageIds: string[] = []
  let imageIndex = 0
  const mediaReturn = ref<{
    query: string; filter: string; category: string; sort: 'created' | 'size' | 'type' | 'name'
    ascending: boolean; visible: number; top: number; id: string
  }>()
  async function showImage(index: number) {
    const id = imageIds[index]
    if (!id) return
    imageIndex = index
    await call('tell', 'image-editor', 'image-position', { index, count: imageIds.length })
    if (imageIndex === index && imageIds[index] === id) await call('tell', 'image-editor', 'image-editor-open', id)
  }
  function openImages(ids: string[], id: string) {
    imageIds = ids.includes(id) ? ids : [id]
    return showImage(imageIds.indexOf(id))
  }
  let syncNotice = ''
  window.desktop.listen(async ({ type, payload }) => {
    try {
      if (type === 'catalog') await applyCatalog(payload)
      if (type === 'pane-focus' && payload === companion.value && !modal.value && !page.value) navigate(payload)
      if (type === 'app-window') {
        const { id } = payload
        if (payload.detached) {
          detached.value.add(id)
          if (active.value === id) navigate(neighbor(dockedTabs.value))
        } else {
          detached.value.delete(id)
          if (!payload.closed && !page.value && !modal.value && tabs.value.includes(id)) navigate(id)
        }
      }
      if (type === 'sync-state' && !payload.busy) {
        const notice = payload.error || (payload.conflicts.length ? '有同步冲突需要选择版本' :
          payload.pending.length ? '已打开的应用有更新，保存并关闭后自动同步' : '')
        if (notice && notice !== syncNotice && page.value !== 'sync') toast(notice + '，请查看「设置 → 数据同步」')
        syncNotice = notice
      }
      if (type === 'sync-applied') {
        const keys: string[] = payload.keys
        for (const key of ['general', 'appearance'] as const) {
          if (!keys.includes('pref:' + key)) continue
          const defaults = key === 'general' ? deviceDefaults : lookDefaults
          const saved = values(defaults, JSON.parse(payload.prefs[key] || '{}'))
          if (payload.prefs[key]) localStorage.setItem('awh:' + key, JSON.stringify(saved))
          else localStorage.removeItem('awh:' + key)
          Object.assign(device[key].value, saved)
        }
        if (keys.some(k => k.startsWith('setting:'))) await init(true)
        if (keys.includes('layout:widgets')) await loadWidgets()
      }
      if (type === 'changed') await refresh(payload)
      if (type === 'error') toast(payload)
      if (type === 'tab-command' && tabs.value.includes(payload.id)) {
        const { id, command } = payload
        if (command === 'pin' || command === 'unpin') {
          const next = tabs.value.filter(tab => tab === id ? command === 'pin' : pinnedTabs.value.includes(tab))
          await savePinnedTabs(next)
        }
        if (command === 'others') closeTabs(tabs.value, id)
        if (command === 'all') closeTabs(tabs.value)
      }
      if (type === 'failure') {
        appFailed(payload)
        toast('应用停止响应，请重新打开')
      }
      if (type === 'shortcut') keyboard(payload)
      if (type === 'open-browser' && (active.value === payload || companion.value === payload || (!modal.value && detached.value.has(payload))) && !page.value && find('browser')?.builtin)
        navigate('browser')
      if (type === 'action') {
        const { id, type: action, data } = payload
        if (id === 'reader' && action === 'reader-settings-closed' && find(id)?.builtin &&
            !tabs.value.includes(id) && !(page.value === 'apps' && configAppId.value === id))
          await call('close', id)
        if (detached.value.has(id) && (modal.value || page.value) &&
            ['edit', 'newTodo', 'timelineTask', 'open-bookmarks', 'open-vault', 'open-whiteboard', 'open-note-file', 'video-library'].includes(action))
          return toast('请先完成主窗口中的操作')
        const visible = active.value === id || companion.value === id || detached.value.has(id)
        if (id === 'pdf' && action === 'pdf-session' && find(id)?.builtin && tabs.value.includes(id) && typeof data === 'string') {
          pendingPdf = ''
          pdfSession.value = data
        }
        if (id === 'video-player' && action === 'video-library' && visible && find(id)?.builtin && !modal.value && !page.value) {
          mediaReturn.value ??= { query: '', filter: '', category: '视频', sort: 'created', ascending: false, visible: 200, top: 0, id: '' }
          navigate('folder')
        }
        if (id === 'image-editor' && visible && find(id)?.builtin && !modal.value && !page.value) {
          if (action === 'image-library') navigate('folder')
          if (action === 'image-step' && (data === 1 || data === -1)) await showImage(imageIndex + data)
        }
        if (id === 'notebook' && action === 'open-note-file' && visible && find(id)?.builtin &&
            typeof data === 'string' && /^[a-f0-9-]{36}$/.test(data)) {
          noteFileId.value = data
          navigate('folder')
        }
        if (id === 'notebook' && action === 'notebook-fonts' && visible && find(id)?.builtin)
          await call('tell', id, 'notebook-fonts', await systemFonts())
        if (id === 'notebook' && action === 'notebook-sidebar-width' && visible && find(id)?.builtin && Number.isFinite(data))
          localStorage.setItem('awh:notebookSidebarWidth', String(data))
        if (id === 'notebook' && action === 'notebook-position' && find(id)?.builtin && typeof data?.id === 'string') {
          const key = 'awh:notebookPosition:' + JSON.stringify([root.value, data.id])
          if (data.position === null) localStorage.removeItem(key)
          else if (data.position === undefined) {
            const saved = localStorage.getItem(key)
            if (saved) await call('tell', id, action, { id: data.id, saved })
          } else localStorage.setItem(key, JSON.stringify(data.position))
        }
        if (id === 'browser' && action === 'open-vault' && visible && find('vault')?.builtin)
          navigate('vault')
        if (id === 'browser' && action === 'open-bookmarks' && visible && find('bookmarks')?.builtin)
          navigate('bookmarks')
        if (id === 'notebook' && action === 'open-whiteboard' && visible && find(id)?.builtin &&
            find('whiteboard')?.builtin && typeof data === 'string') {
          navigate('whiteboard')
          await call('open', 'whiteboard')
          if (active.value === 'whiteboard' || detached.value.has('whiteboard'))
            await call('tell', 'whiteboard', 'widget-open', { action: 'board', id: data })
        }
        if (id === feedId && isFeed(find(id))) {
          if (action === 'feed-preview') feed.preview.value = data
          if (action === 'feed-alert') {
            feed.alerts.value = [data, ...feed.alerts.value.filter(a => a.id !== data.id)].slice(0, 20)
            toast(data.name + ' 发布了 ' + data.count + ' 条新推文')
          }
          if (active.value !== id) return
          if (action === 'feed-ai' && data.task !== '翻译' && !assistantEnabled(activeApp.value)) return toast('该应用未接入 AWH 智能体。')
          if (action === 'feed-connect' || action === 'feed-ai') {
            feed.connection.value = action === 'feed-connect' ? data : undefined
            feed.prompt.value = action === 'feed-ai' ? data : undefined
            show('feed')
          }
          if (action === 'feed-panel') {
            if (pair.value) pair.value.pinnedAgent = undefined
            rightOpen.value = true
            feed.panel.value = 'profile'
          }
          if (action === 'feed-close') rightOpen.value = false
          return
        }
        if (action === 'edit') edit(id, data)
        if (id === 'plan' && action === 'plan-folded' && typeof data === 'boolean') setTimelineFolded('plan', data)
        if (id === 'plan' && (action === 'newTodo' || action === 'timelineTask')) edit(id, data, action)
        if (action === 'assistant' && active.value === id && activeApp.value && assistantEnabled(activeApp.value))
          ask(activeApp.value.builtin && id === 'plan' ? '帮我安排今天的工作' : '')
      }
    } catch (e) {
      fail(e)
    }
  })
  return {
    feed,
    openFeed,
    routines,
    openRoutine,
    page,
    configAppId,
    planCategories,
    configureApp,
    saveAssistant,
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
    syncPreferences,
    importAppData,
    apps,
    issues,
    root,
    active,
    tabs,
    dockedTabs,
    tabGroups,
    pair,
    companion,
    sidebarId,
    sidebarApp,
    sidebarTabs,
    restorePdf,
    canSplitTab,
    splitTab,
    endSplit,
    pinnedTabs,
    modal,
    diagramId,
    rightOpen,
    mini,
    user,
    status,
    ready,
    today,
    date,
    timelineFolded,
    notebookAutoComplete,
    notebookSpellcheck,
    notebookOutlineRuler,
    notebookCover,
    noteFileId,
    openImages,
    mediaReturn,
    notebookFont,
    notebookFontSize,
    notebookCallouts,
    setTimelineFolded,
    items,
    selection,
    draft,
    editId,
    query,
    connections,
    featureModels,
    model,
    request,
    token,
    loaded,
    sidebarApps,
    saveSidebarOrder,
    favorites,
    saveFavorites,
    activeApp,
    floatingAssistant,
    tasks,
    widgets,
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
    reorderTab,
    showTabMenu,
    closeTabs,
    appFailed,
    manage,
    removeApp,
    toggleApp,
    edit,
    put,
    update,
    keyboard,
  }
})
