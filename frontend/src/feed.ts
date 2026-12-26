import { ref, watch } from 'vue'
import type { ChatAttachment } from '../../packages/shared/agent'
import { feedId, type FeedAI, type FeedPreview, type FeedSource } from '../../packages/shared/feed'

export function feedSession() {
  const preview = ref<FeedPreview>()
  const alerts = ref<{ id: string; name: string; text: string; count: number }[]>([])
  const connection = ref<FeedSource | 'import'>()
  const prompt = ref<FeedAI>()
  const panel = ref<'profile' | 'assistant'>()
  const conversation = ref<{ question: string; reply: string; posts: FeedAI['posts'] }[]>([])
  const working = ref(false)
  const draft = ref('')
  const attachments = ref<ChatAttachment[]>([])
  watch(conversation, () => {
    draft.value = ''
    attachments.value = []
  })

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
    working.value = false
  }
  return { preview, alerts, connection, prompt, panel, conversation, working, draft, attachments, tell, reset }
}
