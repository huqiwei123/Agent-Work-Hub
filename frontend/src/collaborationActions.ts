import type { CollaborationDraft } from '../../packages/shared/collaboration'
import { requiresApproval, toolName } from '../../packages/shared/assistantPolicy'
import type { Item } from '../../packages/shared/model'
import { findTasks, proposeChange, toolsForApp, type TaskChange } from '../../packages/shared/planActions'
import { proposalState, type ChatStep } from '../../packages/shared/chatActivity'
import { schedule } from '../../packages/shared/schedule'
import { habitArgs, habitFromArgs } from '../../packages/shared/routineDraft'
import { boardFromArgs } from '../../apps/whiteboard/draft'
import { call, useHub } from './store'
import { errorText } from './agent'

export type CollaborationPreview = CollaborationDraft & {
  change?: TaskChange
  schedule?: { hash: string; day: string; before: Item[]; draft: Item[] }
  busy?: boolean
  result?: string
}

function check(p: CollaborationPreview) {
  const app = useHub().find(p.id)
  const name = 'tool' in p.action ? p.action.tool : p.action.name
  if (!app || app.hash !== p.hash || app.policyRevision !== p.revision ||
      !toolsForApp(app, true).some(t => toolName(t) === name)) throw Error('目标应用或工具已变化，请重新提问。')
  return { app, name }
}

export async function executeProposal(p: CollaborationPreview, automatic = false) {
  const s = useHub()
  check(p)
  if (!('tool' in p.action) && p.action.name === 'plan_find_tasks') {
    p.result = findTasks(s.items.plan, p.action.args).text
    return
  }
  const data = JSON.parse(JSON.stringify(p.change ?? p.schedule ?? p.action))
  const result = await call('confirmCollaboration', s.sidebarId, p.ticket, data, automatic ? { revision: p.revision } : undefined)
  if (p.change || p.schedule) {
    s.items.plan = result
    p.result = '已更新工作规划。'
  } else p.result = result
}

// Process exactly once at receipt, never when mounting a card or revisiting a conversation.
export async function prepareProposals(source: string, proposals: CollaborationPreview[], steps?: ChatStep[], current = () => true) {
  const s = useHub()
  for (const [index, p] of proposals.entries()) {
    if (!current()) return
    try {
      if (!p.ticket) throw Error('未收到协作确认凭据，请重新提问。')
      const { app, name } = check(p)
      const { action } = p
      if ('tool' in action) {
        if (app.builtin && p.id === 'whiteboard') boardFromArgs(action.args)
        if (app.builtin && p.id === 'routine') action.args = habitArgs(habitFromArgs(action.args))
      } else if (action.name === 'plan_schedule_today') {
        const draft = schedule(s.tasks, s.today, new Date(), s.habits)
        if (!draft.length) p.result = '今天没有可安排的任务或空闲时间。'
        else p.schedule = { hash: p.hash, day: s.today, before: JSON.parse(JSON.stringify(s.items.plan)), draft }
      } else if (action.name !== 'plan_find_tasks') p.change = proposeChange(s.items.plan, action, p.hash)
      const resolved = p.namedAppend?.createIfMissing ? 'notebook_create' : p.change?.operation?.name
      if (!p.result && s.sidebarId === source && !s.page && !requiresApproval(app, name, resolved)) {
        proposalState(steps, index, 'running')
        await executeProposal(p, true)
      }
      proposalState(steps, index, p.result ? 'done' : 'waiting')
    } catch (e) {
      p.result = errorText(e)
      proposalState(steps, index, 'failed')
    }
  }
}
