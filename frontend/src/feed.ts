import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import type { ChatAttachment, Connection, Effort, Source } from '../../packages/shared/agent'
import type { AssistantPolicy } from '../../packages/shared/assistantPolicy'
import { prepareProposals, type CollaborationPreview } from './collaborationActions'
import { finishSteps, type ChatStep } from '../../packages/shared/chatActivity'
import { historyPair } from '../../packages/shared/chatHistory'
import { feedId, type FeedAI, type FeedPreview, type FeedSource } from '../../packages/shared/feed'

export function feedSession(connections: Ref<Connection[]>, primary: Ref<Connection>, preset: Ref<AssistantPolicy['model']>) {
  const preview = ref<FeedPreview>()
  const alerts = ref<{ id: string; name: string; text: string; count: number }[]>([])
  const connection = ref<FeedSource | 'import'>()
  const prompt = ref<FeedAI>()
  const panel = ref<'profile' | 'assistant'>()
  const conversation = ref<{ question: string; reply: string; failed?: boolean; stopped?: 'redirected' | 'stopped'; files?: Source[]; images?: string[]; liveImages?: Record<number, string>; posts: FeedAI['posts']; steps?: ChatStep[]; pendingSince?: number; proposals?: CollaborationPreview[] }[]>([])
  let active: { id: string; row: typeof conversation.value[number] } | undefined
  const working = ref(false)
  function interrupt(reason: 'redirected' | 'stopped') {
    if (!active) return
    const { id, row } = active
    active = undefined
    row.stopped = reason
    row.pendingSince = undefined
    if (row.steps) finishSteps(row.steps)
    return id
  }
  function stop() {
    const id = interrupt('stopped')
    working.value = false
    if (id) return window.desktop.call('stopChat', id)
  }
  const draft = ref('')
  const attachments = ref<ChatAttachment[]>([])
  const files = ref<Source[]>([])
  const choice = ref<{ id: string; model: string; effort?: Effort; fast?: boolean }>()
  function context(rows: typeof conversation.value) {
    return rows.map(m => historyPair({
      ask: m.question, answer: m.reply, status: m.stopped ? 'stopped' : m.failed ? 'error' : 'chat',
      redirected: m.stopped === 'redirected', steps: m.steps,
    }))
  }
  function snapshot() {
    return { rows: conversation.value, history: context(conversation.value), choice: choice.value,
      draft: draft.value, attachments: attachments.value, files: files.value }
  }
  const parent = shallowRef<ReturnType<typeof snapshot>>()
  const inherited = computed(() => parent.value?.history.length)
  function toggleBranch() {
    const original = parent.value
    if (!original) {
      if (working.value) return
      parent.value = snapshot()
      conversation.value = []
      choice.value = parent.value.choice
      return
    }
    parent.value = undefined
    conversation.value = original.rows
    choice.value = original.choice
    draft.value = original.draft
    attachments.value = original.attachments
    files.value = original.files
  }
  const model = computed(() => {
    const saved = preset.value
    const selected = choice.value ?? (saved && { id: saved.connection, model: saved.model, effort: saved.effort, fast: saved.fast })
    if (!selected) return primary.value
    const provider = connections.value.find(c => c.id === selected.id)
    return provider && { ...provider, ...selected }
  })
  function choose(id: string, model: string, effort?: Effort, fast?: boolean) {
    if (working.value || ((conversation.value.length || inherited.value) && choice.value?.id !== id)) return
    choice.value = { id, model, effort, fast }
  }
  async function chat(input: string, attachments?: ChatAttachment[], question?: string) {
    const provider = model.value
    if (!provider?.id) throw Error('原连接已失效，请新建对话。')
    choice.value ??= { id: provider.id, model: provider.model, effort: preset.value?.effort, fast: preset.value ? preset.value.fast : provider.defaultFast }
    const id = crypto.randomUUID()
    const row = conversation.value.at(-1)!
    const replaces = interrupt('redirected')
    active = { id, row }
    working.value = true
    row.pendingSince = Date.now()
    row.steps = []
    const unlisten = window.desktop.listen(({ type, payload }) => {
      if (type !== 'delta' || payload.id !== id || active?.id !== id) return
      if (payload.steps) row.steps = structuredClone(payload.steps)
      if (payload.chunk) row.reply += payload.chunk
    })
    try {
      const result = await window.desktop.call('feedChat', provider.id, {
        id, replaces, input, question, model: provider.model, effort: choice.value.effort, fast: choice.value.fast,
        files: row.files?.map(file => ({ ...file })),
        history: [...(parent.value?.history ?? []), ...context(conversation.value.slice(0, -1))],
      }, attachments)
      if (active?.id !== id) return
      row.steps = result.steps
      row.images = result.images
      row.liveImages = result.liveImages
      if (result.proposals) await prepareProposals(feedId, result.proposals, row.steps, () => active?.id === id)
      if (active?.id !== id) return
      row.proposals = result.proposals
      row.reply = result.text
    } catch (error) {
      if (active?.id !== id) return
      row.failed = true
      throw error
    } finally {
      unlisten()
      if (active?.id === id) {
        active = undefined
        working.value = false
      }
      row.pendingSince = undefined
      if (row.steps) finishSteps(row.steps, row.failed ? 'failed' : 'cancelled')
    }
  }
  watch(model, provider => {
    if (!provider) conversation.value = []
  }, { flush: 'sync' })
  watch(conversation, () => {
    choice.value = undefined
    void stop()?.catch(console.error)
    draft.value = ''
    attachments.value = []
    files.value = []
  }, { flush: 'sync' })

  function tell(type: string, payload?: unknown) {
    return window.desktop.call('tell', feedId, type, payload)
  }
  function reset() {
    parent.value = undefined
    preview.value = undefined
    alerts.value = []
    prompt.value = undefined
    connection.value = undefined
    conversation.value = []
    panel.value = undefined
  }
  return { preview, alerts, connection, prompt, panel, conversation, working, draft, attachments, files,
    inherited, toggleBranch, model, choice, choose, chat, stop, tell, reset }
}
