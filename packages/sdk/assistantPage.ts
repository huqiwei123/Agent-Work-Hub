import { onBeforeUnmount } from 'vue'
import type { AssistantPage } from '../shared/collaboration'

// The host requests a snapshot only for a visible participant in the current turn.
export function useAssistantPage(read: (id: string, request: string) => AssistantPage | undefined) {
  const stop = window.awh.listen(({ type, payload }) => {
    if (type !== 'assistant-page') return
    const { id, request } = payload
    window.awh.request('assistant-page', { id, page: read(id, request) })
  })
  window.awh.request('assistant-page-ready', true)
  onBeforeUnmount(() => {
    stop()
    window.awh.request('assistant-page-ready', false)
  })
}
