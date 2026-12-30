import type { AppInfo, AssistantTool } from './model.ts'
import type { Effort } from './agent.ts'

export type ToolPolicy = { scope: 0 | 1 | 2; approval: boolean }
export type AssistantPolicy = {
  enabled: boolean
  invitations: boolean
  prompt?: string
  model?: { connection: string; model: string; effort?: Effort; fast?: boolean }
  tools: Record<string, ToolPolicy>
}
export function defaultPrompt(app: AppInfo) {
  return app.assistantPrompt?.trim() || '你是「' + app.name + '」的专属助手。围绕这个应用回答问题，仅使用本轮提供的工具。'
}
export function assistantEnabled(app?: AppInfo) {
  return !!app?.enabled && !!app.assistant && app.policy?.enabled !== false
}
export function canInvite(app: AppInfo) {
  return assistantEnabled(app) && app.policy?.invitations !== false
}
export const toolName = (tool: AssistantTool) => typeof tool === 'string' ? tool : tool.name

export function allowed(app: AppInfo, name: string, delegated: boolean) {
  return (delegated ? canInvite(app) : assistantEnabled(app)) &&
    (app.policy?.tools[name]?.scope ?? 2) >= (delegated ? 2 : 1)
}
export function requiresApproval(app: AppInfo, name: string, resolved = name) {
  const check = (tool: string) => app.policy?.tools[tool]?.approval ??
    !(app.builtin && app.id === 'plan' && tool === 'plan_find_tasks')
  return check(name) || check(resolved)
}
