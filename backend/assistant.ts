import { contextLimit, type HistoryPair } from '../packages/shared/agent.ts'
import { Ajv } from 'ajv'
import { chatEndpoint } from '../packages/shared/chatEndpoint.ts'
import { dayKey, planTools, type AppCall, type AssistantTool, type PlanTool } from '../packages/shared/model.ts'
import { validateAppCall } from './appTools.ts'
import { validDate, type AssistantReply, type PlanAction } from '../packages/shared/planActions.ts'

const title = { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' }
const date = { type: 'string', description: '本地日期 YYYY-MM-DD', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
const time = { type: 'string', description: '24 小时制 HH:mm', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }
const fields = { title, date, time, end: { ...time, description: '同日结束时间 HH:mm，按时长计算' } }
function define(description: string, properties: object, required: string[] = []) {
  return { description, parameters: { type: 'object', properties, required, additionalProperties: false } }
}

const registry = {
  plan_find_tasks: define('在本机查询工作规划中的任务，可按日期和标题关键词筛选。', { date, keyword: title }),
  plan_create_task: define(
    '为新待办、日程或会议生成一项草稿。未说明日期默认今天，未指定时间则省略时间。', fields, ['title', 'date']
  ),
  plan_update_task: define(
    '修改已有任务。按原完整标题和可选的原日期定位，其他字段只填写变化的值。',
    { originalTitle: title, originalDate: date, ...fields }, ['originalTitle']
  ),
  plan_schedule_today: define('按工作习惯重新安排今天已有的待办，不用于新建任务。', {}),
} satisfies Record<PlanTool, ReturnType<typeof define>>

const ajv = new Ajv()
const validators = new Map(planTools.map(name => [name, ajv.compile(registry[name].parameters)]))

export function readToolCall(calls: unknown, allowed: AssistantTool[]): PlanAction | AppCall {
  if (!Array.isArray(calls) || calls.length !== 1) throw Error('请一次只操作一项任务。')
  const call = calls[0]
  const name = call?.function?.name
  const raw = call?.function?.arguments
  if (call?.type !== 'function' || !allowed.some(t => (typeof t === 'string' ? t : t.name) === name))
    throw Error('助手请求的工具不可用。')
  const invalid = '无法识别工具参数，请检查任务标题、日期和时间。'
  if (typeof raw !== 'string' || raw.length > 4096) throw Error(invalid)
  let args
  try {
    args = JSON.parse(raw)
  } catch {
    throw Error(invalid)
  }
  if (!validators.has(name)) return validateAppCall(allowed, name, args)
  if (!allowed.includes(name) || !validators.get(name)!(args)) throw Error(invalid)
  if ((args.date && !validDate(args.date)) || (args.originalDate && !validDate(args.originalDate)))
    throw Error(invalid)
  if (name === 'plan_update_task' && !Object.keys(fields).some(key => Object.hasOwn(args, key)))
    throw Error('请说明要修改的内容。')
  return { name, args } as PlanAction
}

type Config = { url: string; model: string; key: string }
type Context = {
  workshop?: boolean
  active: string
  tools: AssistantTool[]
  history?: HistoryPair[]
  images?: string[]
  signal?: AbortSignal
  delta?: (text: string) => void
}

async function streamed(response: Response, emit: (text: string) => void) {
  let content = '', buffer = '', finished = false
  const tool_calls: { type: string; function: { name: string; arguments: string } }[] = []
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  while (true) {
    const { value: chunk, done } = await reader.read()
    if (done) break
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return { content, tool_calls }
      if (!data) continue
      const choice = JSON.parse(data).choices?.[0]
      if (choice?.finish_reason) finished = true
      const delta = choice?.delta
      if (typeof delta?.content === 'string') {
        content += delta.content
        emit(delta.content)
      }
      for (const part of delta?.tool_calls ?? []) {
        if (part.index !== 0) throw Error('请一次只操作一项任务。')
        const call = tool_calls[0] ??= { type: '', function: { name: '', arguments: '' } }
        call.type ||= part.type
        call.function.name += part.function?.name ?? ''
        call.function.arguments += part.function?.arguments ?? ''
      }
    }
  }
  if (!finished) throw Error('回复中断，请重试。')
  return { content, tool_calls }
}

export async function chat(config: Config, text: string, instructions?: string, context?: Context): Promise<AssistantReply> {
  const plan = context?.active === 'plan'
  const tools = !context || context.active === 'bot' ? [] :
    context.tools.filter(tool => plan ? typeof tool === 'string' : typeof tool !== 'string')
  const surface = plan ? '工作规划' : context?.active === 'bot' ? '智能体' : '应用侧栏'
  const system = [
    instructions,
    context && !context.workshop && '当前页面为' + surface + '，本地日期为' + dayKey() + '。' +
      (tools.length ? '只能调用本轮提供的工具，一次一项。写入须由用户确认，禁止声称已执行。' : '本轮仅可对话，不能操作应用。') +
      (plan && tools.length ? '用户陈述时间和活动时请创建草稿，按时长计算结束时间。工作场景中未注明上下午的1至6点默认下午，明确时间以用户为准。' +
        '查询和修改须按用户给出的标题和日期定位。缺少必要信息时询问用户。' : ''),
  ].filter(Boolean).join('\n')
  const history = []
  let remaining = (context?.workshop ? 1200000 : contextLimit) - text.length - system.length
  if (remaining < 0) throw Error('上下文过长，请缩短消息或选择文件片段。')
  for (const pair of (context?.history ?? []).slice(-12).reverse()) {
    remaining -= pair.ask.length + pair.answer.length
    if (remaining < 0) break
    history.unshift({ role: 'user', content: pair.ask }, { role: 'assistant', content: pair.answer })
  }
  const content = context?.images?.length ? [
    { type: 'text', text },
    ...context.images.map(url => ({ type: 'image_url', image_url: { url } })),
  ] : text
  const messages = [
    ...(system ? [{ role: 'system', content: system }] : []),
    ...history, { role: 'user', content },
  ]
  const timeout = AbortSignal.timeout(context?.workshop ? 240000 : 90000)
  const signal = context?.signal ? AbortSignal.any([context.signal, timeout]) : timeout
  async function send(withTools: boolean, stream = !!context?.delta) {
    return fetch(chatEndpoint(config.url), {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}),
      },
      body: JSON.stringify({
        model: config.model, messages, stream,
        ...(withTools && {
          tools: tools.map(tool => ({
            type: 'function', function: typeof tool === 'string' ? { name: tool, ...registry[tool] } : tool,
          })),
          tool_choice: 'auto',
        }),
      }),
    })
  }
  let response = await send(tools.length > 0)
  // Retry only explicit capability rejections, before consuming any model output.
  if (context?.delta && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    response = await send(tools.length > 0, false)
  }
  if (tools.length && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    tools.length = 0
    response = await send(false, false)
  }
  if (response.status === 401 || response.status === 403) throw Error('认证失败，请检查 API Key 和模型权限。')
  if (response.status === 404) throw Error('未找到模型接口（404），请检查请求地址和模型名称。')
  if (context?.images?.length && [400, 422].includes(response.status))
    throw Error('模型拒绝了图片请求，请确认模型支持图片输入。')
  if (!response.ok) throw Error('模型请求失败 ' + response.status)
  const message = response.headers.get('content-type')?.includes('text/event-stream')
    ? await streamed(response, chunk => context?.delta?.(chunk))
    : ((await response.json()) as any).choices?.[0]?.message
  if (message?.tool_calls != null && !(Array.isArray(message.tool_calls) && !message.tool_calls.length))
    return { action: readToolCall(message.tool_calls, tools) }
  if (typeof message?.content !== 'string' || !message.content.trim()) throw Error('模型返回的内容格式不正确')
  return { text: message.content }
}
