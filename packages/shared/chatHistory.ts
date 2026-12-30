import type { HistoryCall, HistoryPair, SavedMessage } from './agent.ts'
import type { ChatStep } from './chatActivity.ts'

// Only carry public tool names and outcomes. Details can contain local paths,
// task titles, arbitrary app output or private attachment data.
export function activityCalls(steps?: ChatStep[]): HistoryCall[] {
  return (steps ?? []).flatMap(step => step.type === 'tool'
    ? [{ name: step.name, state: step.state, offset: step.offset }] : [])
}

export function historyPair(message: Pick<SavedMessage, 'ask' | 'answer' | 'status' | 'steps' | 'tool' | 'toolState' | 'toolText'>): HistoryPair {
  const { ask, status, tool, toolState } = message
  const calls = activityCalls(message.steps)
  // A local answer is UI feedback, not assistant output. In particular, it
  // can be a list of private tasks or the result returned by a third-party app.
  const answer = status === 'chat' ? message.answer : message.toolText ? message.toolText : status === 'stopped' ? '（上轮已停止）'
    : status === 'error' ? '（上轮未完成）' : ''
  const events = tool ? [...calls, { name: tool, state: toolState ?? 'expired', offset: answer.length }] : calls
  return { ask, answer, ...(events.length && { calls: events }) }
}
