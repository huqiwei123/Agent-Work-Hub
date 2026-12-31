export type ToolState = 'running' | 'waiting' | 'done' | 'failed' | 'cancelled' | 'expired'
type ToolEvent = { type: 'tool'; id: string; name: string; detail?: string; state: ToolState; offset?: number }
export type ChatEvent =
  | { type: 'thinking' | 'end' }
  | { type: 'summary'; text: string; replace?: boolean }
  | ToolEvent
export type Report = (event: ChatEvent) => void
export type ChatStep = { offset: number } & (
  | { type: 'thought'; start: number; seconds?: number; summary?: string }
  | ToolEvent
)

export function recordStep(steps: ChatStep[], event: ChatEvent, offset = 0) {
  const last = steps.at(-1)
  const active = last?.type === 'thought' && last.seconds === undefined ? last : undefined
  if (event.type === 'thinking' || event.type === 'summary') {
    const thought = active ?? { type: 'thought' as const, offset, start: Date.now(), summary: '' }
    if (!active) steps.push(thought)
    if (event.type === 'summary' && typeof event.text === 'string')
      thought.summary = ((event.replace ? '' : thought.summary || '') + event.text).slice(0, 12000)
    return
  }
  if (active) active.seconds = Math.max(0, Math.floor((Date.now() - active.start) / 1000))
  if (event.type === 'tool') {
    const prior = steps.find(step => step.type === 'tool' && step.id === event.id)
    if (prior?.type === 'tool') prior.state = event.state
    else steps.push({ ...event, offset: event.offset ?? offset })
  }
}

export function finishSteps(steps: ChatStep[], state: 'cancelled' | 'failed' = 'cancelled') {
  recordStep(steps, { type: 'end' })
  for (const step of steps)
    if (step.type === 'tool' && (step.state === 'running' || (step.state === 'waiting' && state === 'failed')))
      step.state = state
}

// Public summaries may refer to temporary attachments. Keep only timings and tool metadata on disk.
export function savedSteps(steps?: ChatStep[]) {
  return steps?.map(step => step.type === 'thought' ? { ...step, summary: undefined }
    : step.state === 'waiting' || step.state === 'running' ? { ...step, state: 'expired' as const } : step)
}

export function proposalState(steps: ChatStep[] | undefined, index: number, state: ToolState) {
  const step = steps?.find(s => s.type === 'tool' && s.id === 'proposal-' + index)
  if (step?.type === 'tool') step.state = state
}
