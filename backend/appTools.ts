import type { AppCall, AppInfo, AppTool, AssistantTool } from '../packages/shared/model.ts'

// Only the host can mark a built-in definition. A local app may reuse the same tool name.
const noteText = Symbol('notebook text')
export const toolArgsLimit = 4096

export function modelAppTool(app: AppInfo, { name, description, parameters }: AppTool): AppTool {
  const writing = app.builtin && app.id === 'notebook' && (name === 'notebook_create' || name === 'notebook_edit')
  return { name, description, parameters, ...(writing && { [noteText]: true }) }
}

export function acceptsNoteText(tool: AssistantTool) {
  return typeof tool !== 'string' && noteText in tool
}

function argumentSize(tool: AppTool, args: object) {
  if (!acceptsNoteText(tool)) return JSON.stringify(args).length
  // Size only the control fields. The full body and original still undergo schema validation.
  const { body, original, ...metadata } = args as Record<string, unknown>
  return JSON.stringify(metadata).length
}

const identifier = {
  type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,63}$',
  not: { enum: ['constructor', 'prototype'] },
}
const description = { type: 'string', minLength: 1, maxLength: 300, pattern: '\\S' }

// Only flat, typed parameters are accepted. Never compile a schema supplied by an app.
export const appToolSchema = {
  type: 'object',
  required: ['name', 'description', 'parameters'],
  additionalProperties: false,
  properties: {
    name: identifier,
    preview: { const: 'mindmap' },
    description,
    parameters: {
      type: 'object',
      required: ['type', 'properties', 'additionalProperties'],
      additionalProperties: false,
      properties: {
        type: { const: 'object' },
        properties: {
          type: 'object', maxProperties: 16, propertyNames: identifier,
          additionalProperties: {
            type: 'object', required: ['type'], additionalProperties: false,
            properties: {
              type: { enum: ['string', 'number', 'integer', 'boolean'] },
              description,
            },
          },
        },
        required: { type: 'array', maxItems: 16, uniqueItems: true, items: identifier },
        additionalProperties: { const: false },
      },
    },
  },
}

export function validateAppCall(tools: AssistantTool[], name: string, args: unknown): AppCall {
  const tool = tools.find((t): t is AppTool => typeof t !== 'string' && t.name === name)
  if (!tool) throw Error('助手请求的工具不可用。')
  const { properties, required } = tool.parameters
  if (!args || typeof args !== 'object' || Array.isArray(args) || argumentSize(tool, args) > toolArgsLimit ||
      required?.some(key => !Object.hasOwn(args, key)) ||
      Object.entries(args).some(([key, value]) => {
        if (!Object.hasOwn(properties, key)) return true
        const type = properties[key].type
        if (type === 'integer') return !Number.isSafeInteger(value)
        if (type === 'number') return !Number.isFinite(value)
        return typeof value !== type
      })) throw Error('应用工具参数无效。')
  return { tool: name, args: args as AppCall['args'] }
}

// Only a complete, single-key envelope can become a proposal. Never interpret prose or code blocks.
export function readEnvelope(text: string): { name: string; args: unknown } | undefined {
  if (!text.trimStart().startsWith('{')) return
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  const keys = Object.keys(value)
  if (keys.length === 1) return { name: keys[0], args: value[keys[0]] }
}

export function appInstructions(tools: readonly (string | { name: string; description: string; parameters: object })[]) {
  return '根据用户的问题判断是否需要当前应用的工具。普通问题用文字回答，缺少参数时先追问。' +
    '需要操作时选择一个工具，仅返回单键 JSON {"工具名":{参数}}，不加代码块，由宿主按工具审批设置处理，不得声称已执行。' +
    '本轮可用工具及参数：' + JSON.stringify(tools)
}

export function readCliProposal(text: string, tools: AssistantTool[]) {
  const call = readEnvelope(text)
  if (call && tools.some(t => typeof t !== 'string' && t.name === call.name))
    return validateAppCall(tools, call.name, call.args)
}
