import type { AppInfo } from '../packages/shared/model.ts'
import { defaultPolicy } from '../packages/shared/planActions.ts'
import { defaultPrompt, type AssistantPolicy } from '../packages/shared/assistantPolicy.ts'
import { effortLabels } from '../packages/shared/agent.ts'

export type SavedPolicy = { revision: string; hash: string; original: string; policy: AssistantPolicy }
export const policyKey = (app: AppInfo) => (app.builtin ? 'builtin:' : 'local:') + app.id

// Rebuild from the current manifest. A replacement package cannot inherit unattended writes.
export function policyFor(app: AppInfo, value: AssistantPolicy, upgraded = false) {
  const policy = defaultPolicy(app)
  if (typeof value?.enabled !== 'boolean' || typeof value.invitations !== 'boolean' || !value.tools)
    throw Error('智能体设置无效。')
  policy.enabled = value.enabled
  policy.invitations = value.invitations
  const { prompt, model } = value
  if (prompt !== undefined) {
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) throw Error('系统提示词须为 1 至 2,000 个字符。')
    if (prompt.trim() !== defaultPrompt(app)) policy.prompt = prompt.trim()
  }
  if (model) {
    const { connection, model: name, effort, fast } = model
    if (typeof connection !== 'string' || !connection || typeof name !== 'string' || name.length > 500 ||
        (effort !== undefined && !Object.hasOwn(effortLabels, effort)) || (fast !== undefined && typeof fast !== 'boolean'))
      throw Error('请选择有效的模型。')
    policy.model = { connection, model: name, effort, fast }
  }
  for (const [name, tool] of Object.entries(policy.tools)) {
    const input = value.tools[name]
    if (!input && upgraded) continue
    if (!input || ![0, 1, 2].includes(input.scope) || typeof input.approval !== 'boolean' ||
        (!upgraded && input.scope > tool.scope)) throw Error('工具配置无效，请刷新后重试。')
    if (input.scope < tool.scope) tool.scope = input.scope
    if (!upgraded) tool.approval = input.approval
  }
  return policy
}
