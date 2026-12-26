import { computed, ref, watch, type Ref } from 'vue'
import type { ChatAttachment, Connection, Effort } from '../../packages/shared/agent'
import { finishSteps, type ChatStep } from '../../packages/shared/chatActivity'
import { feedId, type FeedAI, type FeedPreview, type FeedSource } from '../../packages/shared/feed'

export function feedSession(connections: Ref<Connection[]>, primary: Ref<Connection>) {
  const preview = ref<FeedPreview>()
  const alerts = ref<{ id: string; name: string; text: string; count: number }[]>([])
  const connection = ref<FeedSource | 'import'>()
  const prompt = ref<FeedAI>()
  const panel = ref<'profile' | 'assistant'>()
  const conversation = ref<{ question: string; reply: string; posts: FeedAI['posts']; steps?: ChatStep[] }[]>([])
  const working = ref(false)
  const choice = ref<{ id: string; model: string; effort?: Effort }>()
  const model = computed(() => {
    const selected = choice.value
    if (!selected) return primary.value
    const provider = connections.value.find(c => c.id === selected.id)
    return provider && { ...provider, ...selected }
  })
  function choose(id: string, model: string, effort?: Effort) {
    if (working.value || (conversation.value.length && choice.value?.id !== id)) return
    choice.value = { id, model, effort }
  }
  async function chat(input: string, files?: ChatAttachment[]) {
    const provider = model.value
    if (!provider?.id) throw Error('原连接已失效，请新建对话。')
    choice.value ??= { id: provider.id, model: provider.model }
    const id = crypto.randomUUID()
    const row = conversation.value.at(-1)!
    row.steps = []
    const unlisten = window.desktop.listen(({ type, payload }) => {
      if (type !== 'delta' || payload.id !== id) return
      if (payload.steps) row.steps = structuredClone(payload.steps)
      if (payload.chunk) row.reply += payload.chunk
    })
    try {
      const result = await window.desktop.call('feedChat', provider.id, { id, input, model: provider.model, effort: choice.value.effort }, files)
      row.steps = result.steps
      return result.text
    } finally {
      unlisten()
      if (row.steps) finishSteps(row.steps)
    }
  }
  watch(model, provider => {
    if (!provider) conversation.value = []
  }, { flush: 'sync' })
  watch(conversation, () => {
    choice.value = undefined
    working.value = false
  }, { flush: 'sync' })

  function tell(type: string, payload?: unknown) {
    return window.desktop.call('tell', feedId, type, payload)
  }
  function reset() {
    preview.value = undefined
    alerts.value = []
    prompt.value = undefined
    connection.value = undefined
    conversation.value = []
    panel.value = undefined
  }
  return { preview, alerts, connection, prompt, panel, conversation, working, model, choice, choose, chat, tell, reset }
}
