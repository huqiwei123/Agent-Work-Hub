import type { AppCall, AppTool, AssistantTool } from '../packages/shared/model.ts'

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
  if (!args || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 4096 ||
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
export function readCliProposal(text: string, tool: AppTool) {
  if (!text.trimStart().startsWith('{')) return
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  if (Object.keys(value).length === 1 && Object.hasOwn(value, tool.name))
    return validateAppCall([tool], tool.name, value[tool.name])
}
