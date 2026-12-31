import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { Access, Approval, CodexCalls, CodexEvent, CodexRequest, HistoryTurn, Item, Model, Project, Thread } from '../../packages/shared/codex'

function call<K extends keyof CodexCalls>(action: K, data: CodexCalls[K]['input']) {
  return window.awh.builtin('codex', { action, data } as CodexRequest) as Promise<CodexCalls[K]['output']>
}

export function useCodex() {
  const projects = shallowRef<Project[]>([])
  const threads = shallowRef<Thread[]>([])
  const models = shallowRef<Model[]>([])
  const projectId = ref('')
  const root = ref('')
  const selected = ref('')
  const turns = shallowRef<HistoryTurn[]>([])
  const cursor = ref<string>()
  const fetching = ref(false)
  const loading = ref(false)
  const archived = ref(false)
  const visible = ref(true)
  const error = ref('')
  const readOnly = ref(false)
  const active = ref('')
  const usage = ref<Record<string, { used: number; limit: number }>>({})
  const sending = ref(false)
  const live = ref<Item[]>([])
  let previous: HistoryTurn[] = []
  const approvals = ref<Approval[]>([])
  const model = ref('')
  const effort = ref('')
  const fast = ref(false)
  const access = ref<Access>('workspace-write')
  const list = ref<HTMLElement>()
  const input = ref<HTMLTextAreaElement>()
  const drafts = ref<Record<string, { text: string; images: string[] }>>({})
  const folded = ref(new Set<string>())
  const project = computed(() => projects.value.find(p => p.id === projectId.value))
  const current = computed(() => threads.value.find(t => t.id === selected.value))
  function snapshot() {
    return { id: '', turns: turns.value, model: model.value, effort: effort.value, fast: fast.value,
      access: access.value, readOnly: readOnly.value, error: error.value, top: list.value?.scrollTop }
  }
  const branch = ref<ReturnType<typeof snapshot>>()
  const pending = computed(() => !!active.value && active.value === (branch.value?.id || selected.value))
  const busy = computed(() => !!active.value || sending.value)
  const draftKey = computed(() => branch.value ? 'branch' : selected.value || 'new:' + projectId.value + ':' + root.value)
  const draft = computed(() => {
    drafts.value[draftKey.value] ??= { text: '', images: [] }
    return drafts.value[draftKey.value]
  })
  const choice = computed(() => models.value.find(m => m.id === model.value) || models.value.find(m => m.primary))
  const canSend = computed(() => !busy.value && !loading.value && !archived.value && !!root.value && !!project.value &&
    !!(draft.value.text.trim() || draft.value.images.length))
  let sequence = 0
  let follow = true
  let timer: ReturnType<typeof setInterval>
  let stop: () => void
  let lastRead = ''
  let loadModels = false
  async function toggleBranch() {
    const saved = branch.value
    if (sending.value || loading.value) return
    if (!saved) {
      if (busy.value || fetching.value || archived.value || !project.value) return
      branch.value = snapshot()
      if (access.value === 'danger-full-access') access.value = 'workspace-write'
      error.value = ''
      await nextTick()
      input.value?.focus()
      return
    }
    sending.value = true
    try {
      if (saved.id) {
        await call('closeBranch', { id: saved.id })
        delete usage.value[saved.id]
      }
      active.value = ''
      live.value = []
      previous = []
      approvals.value = []
      delete drafts.value.branch
      turns.value = saved.turns
      model.value = saved.model
      effort.value = saved.effort
      fast.value = saved.fast
      access.value = saved.access
      readOnly.value = saved.readOnly
      error.value = saved.error
      branch.value = undefined
      await nextTick()
      if (list.value) list.value.scrollTop = saved.top ?? 0
    } catch (e) { fail(e) }
    finally { sending.value = false }
  }

  function fail(e: unknown) {
    error.value = String(e instanceof Error ? e.message : e).replace(/^.*?invoking remote method .*?: (?:Error: )?/, '')
  }
  function bottom(force = false) {
    void nextTick(() => {
      const el = list.value
      if (el && (force || follow)) el.scrollTop = el.scrollHeight
    })
  }
  function scrolled() {
    const el = list.value
    if (el) follow = el.scrollHeight - el.scrollTop - el.clientHeight < 72
  }
  function reset() {
    sequence++
    turns.value = []
    lastRead = ''
    cursor.value = undefined
    loading.value = false
    follow = true
    error.value = ''
  }
  function newChat(p = project.value, path = p?.roots[0]) {
    if (!p?.roots.length) {
      p = projects.value.find(candidate => candidate.roots.length > 0)
      path = p?.roots[0]
    }
    reset()
    selected.value = ''
    projectId.value = p?.id ?? ''
    root.value = path ?? ''
    if (p) folded.value.delete(p.id)
    model.value = ''
    effort.value = ''
    access.value = 'workspace-write'
    fast.value = false
    readOnly.value = false
    void nextTick(() => input.value?.focus())
  }
  async function history(older = false, silent = false) {
    const id = selected.value
    if (!id || (older && !cursor.value)) return
    const token = ++sequence
    if (!silent) loading.value = true
    const stamp = current.value?.updated
    try {
      const page = await call('history', { id, cursor: older ? cursor.value : undefined })
      if (token !== sequence) return
      const el = list.value
      const height = el?.scrollHeight || 0
      if (older) {
        turns.value = [...page.turns, ...turns.value]
        cursor.value = page.cursor
        await nextTick()
        if (el) el.scrollTop += el.scrollHeight - height
      } else {
        const first = turns.value.findIndex(t => t.id === page.turns[0]?.id)
        if (first > 0) turns.value = [...turns.value.slice(0, first), ...page.turns]
        else {
          turns.value = page.turns
          cursor.value = page.cursor
        }
        lastRead = id + ':' + stamp
        bottom(!silent)
      }
    } catch (e) { if (token === sequence) fail(e) }
    finally { if (token === sequence) loading.value = false }
  }
  async function select(t: Thread) {
    reset()
    projectId.value = t.project
    root.value = t.cwd
    selected.value = t.id
    model.value = t.model ?? ''
    effort.value = t.effort ?? ''
    access.value = 'workspace-write'
    fast.value = false
    readOnly.value = false
    if (t.id !== active.value) await history()
    else { turns.value = previous; bottom(true) }
  }
  async function refresh(force = false) {
    if (branch.value || fetching.value || !visible.value) return
    fetching.value = true
    if (force) error.value = ''
    const wasArchived = archived.value
    try {
      const result = await call('index', { archived: wasArchived })
      if (wasArchived !== archived.value) return
      const running = threads.value.find(t => t.id === active.value)
      projects.value = result.projects
      if (running && !wasArchived && !result.threads.some(t => t.id === running.id)) result.threads.unshift(running)
      threads.value = result.threads
      if (!pending.value && (!project.value || (selected.value && !current.value)))
        newChat(projects.value[0])
      const item = current.value
      if (item && !pending.value && !loading.value && !sending.value &&
          (force || lastRead !== item.id + ':' + item.updated || turns.value.at(-1)?.status === 'inProgress'))
        await history(false, true)
      if (!loadModels && (!models.value.length || force)) {
        loadModels = true
        void call('models', null).then(data => { models.value = data }).catch(fail).finally(() => { loadModels = false })
      }
    } catch (e) { if (visible.value) fail(e) }
    finally {
      fetching.value = false
      if (wasArchived !== archived.value) void refresh()
    }
  }
  function switchArchive() {
    if (sending.value) return
    archived.value = !archived.value
    threads.value = []
    newChat()
    void refresh(true)
  }
  async function folder() {
    try {
      const p = await call('folder', null)
      if (p) {
        if (!projects.value.some(x => x.id === p.id)) projects.value = [p, ...projects.value]
        archived.value = false
        newChat(p)
        await refresh()
      }
    } catch (e) { fail(e) }
  }
  async function rename(t: Thread, name: string) {
    if (!name.trim() || t.title === name.trim()) return
    try {
      await call('rename', { id: t.id, name })
      threads.value = threads.value.map(x => x.id === t.id ? { ...x, title: name.trim() } : x)
      await refresh()
    } catch (e) { fail(e) }
  }
  async function archive(t: Thread) {
    try {
      await call('archive', { id: t.id, archived: !archived.value })
      if (t.id === selected.value) newChat()
      threads.value = threads.value.filter(x => x.id !== t.id)
      await refresh()
    } catch (e) { fail(e) }
  }
  async function pin(t: Thread) {
    try {
      await call('pin', { id: t.id, pinned: !t.pinned })
      await refresh()
    } catch (e) { fail(e) }
  }
  async function send() {
    if (!canSend.value) return
    error.value = ''
    const key = draftKey.value
    const editor = input.value
    const { text, images } = draft.value
    sending.value = true
    previous = turns.value
    follow = true
    live.value = [{ id: 'prompt', kind: 'user', text, images }]
    try {
      await call('send', {
        project: projectId.value, root: root.value, thread: branch.value?.id || selected.value || undefined,
        temporary: !!branch.value,
        text, images: [...images], latest: turns.value.at(-1)?.id,
        model: model.value || undefined, effort: effort.value || undefined,
        fast: fast.value && choice.value?.fast, access: access.value,
      })
      delete drafts.value[key]
    } catch (e) {
      if (selected.value && key !== draftKey.value && !draft.value.text) drafts.value[draftKey.value] = { text, images }
      fail(e)
    } finally {
      if (access.value === 'danger-full-access') access.value = 'workspace-write'
      sending.value = false
      await nextTick()
      if (visible.value && editor === input.value && document.activeElement === document.body) editor?.focus()
    }
  }
  async function interrupt() {
    try { await call('interrupt', { id: active.value }) } catch (e) { fail(e) }
  }
  async function decide(id: string, accept: boolean) {
    try {
      await call('approve', { id, accept })
      approvals.value = approvals.value.filter(a => a.id !== id)
    } catch (e) { fail(e) }
  }
  function update(event: CodexEvent) {
    if (event.type === 'started') {
      const t = event.thread
      if (branch.value) {
        branch.value.id = active.value = t.id
        readOnly.value = event.readOnly
        bottom(true)
        return
      }
      active.value = selected.value = t.id
      root.value = t.cwd
      projectId.value = t.project
      readOnly.value = event.readOnly
      threads.value = [t, ...threads.value.filter(x => x.id !== t.id)]
      bottom(true)
    } else if (event.thread === active.value) {
      if (event.type === 'usage') usage.value[event.thread] = { used: event.used, limit: event.limit }
      if (event.type === 'item') {
        const index = live.value.findIndex(i => i.id === event.item.id)
        if (index < 0) live.value.push(event.item)
        else if (event.delta) live.value[index].text += event.item.text
        else live.value[index] = event.item
        if (pending.value) bottom()
      }
      if (event.type === 'approval' && event.approval) approvals.value.push(event.approval)
      if (event.type === 'done') {
        active.value = ''
        previous = []
        approvals.value = []
        if (branch.value) {
          turns.value = [...turns.value, { id: crypto.randomUUID(), items: live.value,
            status: event.error ? 'failed' : 'completed', error: event.error }]
          live.value = []
          bottom()
          return
        }
        if (selected.value === event.thread) {
          lastRead = ''
          if (visible.value) void history(false, true)
        }
        if (event.error) error.value = event.error
        void refresh()
      }
    }
  }
  onMounted(() => {
    stop = window.awh.listen(({ type, payload }) => {
      if (type === 'codex') update(payload)
      if (type === 'app-visibility') {
        visible.value = payload
        if (payload) void refresh(true)
      }
    })
    void refresh()
    timer = setInterval(() => { if (visible.value && !sending.value) void refresh() }, 6000)
  })
  onUnmounted(() => { stop(); clearInterval(timer) })
  return { projects, threads, models, project, root, selected, current, turns, cursor, folded, fetching, loading, access, fast, usage,
    archived, error, readOnly, active, pending, busy, sending, live, approvals, model, choice, effort, list,
    input, draft, canSend, scrolled, history, refresh, select, newChat, switchArchive, folder, rename, archive, pin,
    branch, toggleBranch, send, interrupt, decide, fail }
}
