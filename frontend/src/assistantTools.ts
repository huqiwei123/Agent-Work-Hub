import { defaultPolicy, toolDefinition, toolsForApp } from '../../packages/shared/planActions'
import { toolName, type AssistantPolicy } from '../../packages/shared/assistantPolicy'
import type { AppInfo } from '../../packages/shared/model'
import { guides } from './toolGuides'
import { toolLabel } from './toolCommands'

export const scopes = ['停用工具', '仅应用内', '应用内及协作']

export function toolRows(app: AppInfo, policy = app.policy ?? defaultPolicy(app)) {
  const original = { ...app, policy: undefined }
  const maximum = defaultPolicy(app)
  const current = { ...app, policy }
  const direct = toolsForApp(current).map(toolName)
  const delegated = toolsForApp(current, true).map(toolName)
  return toolsForApp(original).map(tool => {
    const definition = toolDefinition(tool)
    const name = definition.name
    const effective = delegated.includes(name) ? 2 : direct.includes(name) ? 1 : 0
    return {
      name, definition, label: toolLabel(app, name) ?? name,
      guide: app.builtin ? guides[name] : undefined,
      max: maximum.tools[name].scope,
      ...policy.tools[name], effective,
    }
  })
}
export type ToolRow = ReturnType<typeof toolRows>[number]

// Restoring an assistant or accepting invitations can also widen the effective scope.
export function updateScope(app: AppInfo, before: AssistantPolicy, after: AssistantPolicy) {
  const previous = toolRows(app, before)
  for (const [i, row] of toolRows(app, after).entries()) {
    if (row.scope > previous[i].scope || row.effective > previous[i].effective)
      after.tools[row.name].approval = true
  }
  return after
}
