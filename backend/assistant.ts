import { contextLimit, type Effort, type HistoryPair } from '../packages/shared/agent.ts'
import { historyMessages } from './chatHistory.ts'
import { Ajv } from 'ajv'
import type { Report } from '../packages/shared/chatActivity.ts'
import { chatEndpoint } from '../packages/shared/chatEndpoint.ts'
import { ChatImages } from './chatImages.ts'
import { bindNotePictures } from '../apps/notebook/noteMarkdown.ts'
import { apiUsage, type Metered } from './tokenUsage.ts'
import { dayKey, planTools, taskOperations, type AppCall, type AssistantTool, type PlanTool } from '../packages/shared/model.ts'
import { acceptsNoteText, appInstructions, readCliProposal, toolArgsLimit, validateAppCall } from './appTools.ts'
import { batchFields, checkTarget, planToolRegistry as registry, toolDefinition, validDate, type AssistantReply, type PlanAction } from '../packages/shared/planActions.ts'

const ajv = new Ajv()
const validators = new Map(planTools.map(name => [name, ajv.compile(registry[name].parameters)]))

export function isPlanCreation(tool: AssistantTool) {
  return tool === 'plan_create_task' || tool === 'plan_create_tasks'
}

export function toolsForTurn(available: AssistantTool[], requested?: string) {
  if (requested === undefined) return available
  const selected = available.filter(tool => toolDefinition(tool).name === requested)
  if (selected.length !== 1) throw Error('所选工具不可用，请重新选择。')
  return selected
}

const taskIntake =
  '在工作规划侧栏，用户要求新增或直接列出活动和时间时，按顺序整理全部新事项。' +
  '去掉口头填充、重复和明显的语音误识别，以明确的自我纠正为准。保留事项、人名、日期、时段和时长，不补造信息。' +
  '单项返回 {"newTask":"整理后的句子"}。多项返回 {"newTask":["今天14:00到15:00开发","今天15:00到17:00准备述职","今天19:00到21:30开发"]}。' +
  '多行或一句话列出的多个时段都是要创建的计划，无需用户选择一项。每个时段独立成句，同名不合并，沿用前文明确的日期，遇到新日期再切换。' +
  '只返回完整 JSON，不加代码块，不调用其他工具或声称已创建。' +
  '没有指定时间的待办可保留原意。事项不明、时间冲突或有多种解释时直接用一句话追问，结合用户补充再整理。' +
  '对已有任务的操作、否定、查询和普通聊天均不生成 newTask。'

export function planInstructions(tools: AssistantTool[]) {
  const actions = tools.filter((name): name is PlanTool => typeof name === 'string' && !isPlanCreation(name))
  return (tools.some(isPlanCreation) ? taskIntake : '') +
    '结合对话和本地时间识别用户意图。对已有任务保留所有已知定位条件，未说明的字段省略。' +
    '删除、完成、撤销完成和取消按原完整标题、日期加开始时间或明确指代定位。有结束时间也要传 end。' +
    '“刚才那个”“它”用 reference=last，“正在进行的”用 current，“下一场”用 next。状态由本机核对，不能根据时间猜测。' +
    (tools.includes('plan_cancel_task')
      ? '针对日程本身的取消直接调用 plan_cancel_task。例如“今晚11点到11点半的会议取消”传今天的 date、title 为“会议”、time 为 23:00、end 为 23:30。明确取消完成则调用 plan_reopen_task。'
      : '') +
    '已有任务的修改、删除和状态操作每次只处理一项。只说“取消”且没有目标或撤回待确认操作时不要修改任务。缺少定位信息时只问缺少的条件。否定、询问和假设不能当作操作指令。禁止声称已执行。' +
    '按用户意图判断是否需要工具，普通问题用文字回答。没有原生工具时，已有任务的操作仅返回单键 JSON {"工具名":{参数}}，不加代码块。' +
    '日期用 YYYY-MM-DD，时间用 HH:mm。可用工具和参数：' +
    actions.map(name => name + '(' + Object.keys(registry[name].parameters.properties).join(',') + ') ' +
      registry[name].description).join(' ')
}

export function readToolCall(calls: unknown, allowed: AssistantTool[]): PlanAction | AppCall {
  if (!Array.isArray(calls) || calls.length !== 1) throw Error('每次只能调用一个工具。')
  const call = calls[0]
  const name = call?.function?.name
  const raw = call?.function?.arguments
  const tool = allowed.find(t => (typeof t === 'string' ? t : t.name) === name)
  if (call?.type !== 'function' || !tool)
    throw Error('助手请求的工具不可用。')
  const invalid = '无法识别工具参数，请检查任务标题、日期和时间。'
  if (typeof raw !== 'string' || (raw.length > toolArgsLimit && !acceptsNoteText(tool))) throw Error(invalid)
  let args
  try {
    args = JSON.parse(raw)
  } catch {
    throw Error(invalid)
  }
  if (!validators.has(name)) return validateAppCall(allowed, name, args)
  if (!allowed.includes(name) || !validators.get(name)!(args)) throw Error(invalid)
  if (name === 'plan_create_tasks') return { name, args: { tasks: batchFields(args.tasks) } }
  if (name === 'plan_cancel_task' || taskOperations.includes(name)) checkTarget(args)
  if ((args.date && !validDate(args.date)) || (args.originalDate && !validDate(args.originalDate)))
    throw Error(invalid)
  if (name === 'plan_update_task' && !Object.keys(registry.plan_create_task.parameters.properties).some(key => Object.hasOwn(args, key)))
    throw Error('请说明要修改的内容。')
  return { name, args } as PlanAction
}

type Config = Metered & { url: string; model: string; effort?: Effort; fast?: boolean; key: string; fullArticle?: boolean }
type Context = {
  workshop?: boolean
  active: string
  tools: AssistantTool[]
  requestedTool?: string
  planMode?: string
  today?: string
  history?: HistoryPair[]
  images?: string[]
  signal?: AbortSignal
  delta?: (text: string) => void
  report?: Report
}

async function streamed(response: Response, images: ChatImages, onUsage: (data: unknown) => void, context?: Context) {
  let content = '', buffer = '', finish_reason = ''
  let inline = false
  const tool_calls: { type: string; function: { name: string; arguments: string } }[] = []
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  while (true) {
    const { value: chunk, done } = await reader.read()
    if (done && !buffer.trim()) break
    buffer += done ? '\n' : chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return { message: { content, tool_calls }, finish_reason }
      if (!data) continue
      const event = JSON.parse(data)
      if (event.usage) onUsage(event.usage)
      const choice = event.choices?.[0]
      if (choice?.finish_reason) finish_reason = choice.finish_reason
      const delta = choice?.delta
      if (typeof delta?.reasoning_summary === 'string')
        context?.report?.({ type: 'summary', text: delta.reasoning_summary })
      const chunkText = images.read(delta ?? choice?.message, context && !context.workshop ? context.images?.length ?? 0 : undefined)
      if (chunkText) {
        // A Markdown image may span chunks. Hold the payload until it can be parsed.
        inline ||= /data:image\//i.test(content.slice(-10) + chunkText)
        content += chunkText
        if (!inline) context?.delta?.(chunkText)
      }
      for (const part of delta?.tool_calls ?? []) {
        if (part.index !== 0) throw Error('每次只能调用一个工具。')
        const call = tool_calls[0] ??= { type: '', function: { name: '', arguments: '' } }
        call.type ||= part.type
        call.function.name += part.function?.name ?? ''
        call.function.arguments += part.function?.arguments ?? ''
      }
    }
  }
  if (!finish_reason) throw Error('回复中断，请重试。')
  return { message: { content, tool_calls }, finish_reason }
}

export async function chat(config: Config, text: string, instructions?: string, context?: Context, abort = context?.signal): Promise<AssistantReply> {
  const plan = context?.active === 'plan'
  const intake = plan && context.planMode
  const tools = !context || context.active === 'bot' ? [] :
    context.tools.filter(tool => plan
      ? typeof tool === 'string' && !(intake && isPlanCreation(tool))
      : typeof tool !== 'string')
  const surface = plan ? '工作规划' : context?.active === 'bot' ? '智能体' : '应用侧栏'
  const system = [
    instructions,
    context && !context.workshop && '当前页面为' + surface + '，本地日期为' + (context.today ?? dayKey()) + '。' +
      (tools.length ? '判断是否需要工具，按用户意图选择本轮工具和参数，每轮最多调用一个工具。由宿主按工具审批设置处理，禁止声称已执行。' : '本轮仅可对话，不能操作应用。') +
      (intake || '') +
      (plan && tools.length ? '工作场景中未注明上下午的1至6点默认下午，明确时间以用户为准。' +
        '查询和修改须按用户给出的标题和日期定位。缺少必要信息时询问用户。' : ''),
  ].filter(Boolean).join('\n')
  let remaining = (context?.workshop ? 1200000 : contextLimit) - text.length - system.length
  // The reader bounds the article separately from the conversation.
  if (config.fullArticle) remaining = contextLimit
  if (remaining < 0) throw Error('上下文过长，请缩短消息或选择文件片段。')
  const history = historyMessages(context?.history ?? [], remaining)
  const content = context?.images?.length ? [
    { type: 'text', text },
    ...context.images.map(url => ({ type: 'image_url', image_url: { url } })),
  ] : text
  const messages = [
    ...(system ? [{ role: 'system', content: system }] : []),
    ...history, { role: 'user', content },
  ]
  const timeout = AbortSignal.timeout(config.fullArticle ? 600000 : context?.workshop ? 240000 : 90000)
  const signal = abort ? AbortSignal.any([abort, timeout]) : timeout
  const requested = context?.requestedTool
  let named = !!requested && tools.length === 1 && toolDefinition(tools[0]).name === requested
  // Collaboration buffers the answer until validation but can still stream public summaries.
  const wantsStream = !!(context?.delta || context?.report)
  async function send(withTools: boolean, stream = wantsStream, includeUsage = false) {
    return fetch(chatEndpoint(config.url), {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(config.key ? { Authorization: 'Bearer ' + config.key } : {}),
      },
      body: JSON.stringify({
        model: config.model, reasoning_effort: config.effort, messages, stream,
        stream_options: includeUsage ? { include_usage: true } : undefined,
        service_tier: config.fast ? 'priority' : undefined,
        ...(withTools && {
          tools: tools.map(tool => ({
            type: 'function', function: toolDefinition(tool),
          })),
          tool_choice: named ? { type: 'function', function: { name: requested } } : 'auto',
        }),
      }),
    })
  }
  const requestUsage = !!(config.recordUsage && wantsStream)
  let response = await send(tools.length > 0, wantsStream, requestUsage)
  // A streaming provider may reject just the optional usage flag.
  if (requestUsage && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    response = await send(tools.length > 0)
  }
  if (history.some(m => m.role === 'tool') && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    messages.splice(system ? 1 : 0, history.length, ...historyMessages(context?.history ?? [], remaining, false))
    response = await send(tools.length > 0)
  }
  // Some providers only support auto. The tool list is still restricted to the user's choice.
  if (named && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    named = false
    response = await send(true)
  }
  // Retry only explicit capability rejections, before consuming any model output.
  if (wantsStream && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    response = await send(tools.length > 0, false)
  }
  const textOnly = tools.length > 0 && [400, 422].includes(response.status)
  if (textOnly) {
    await response.body?.cancel()
    if (!plan) messages[0].content += '\n' + appInstructions(tools)
    response = await send(false, false)
  }
  if (response.status === 401 || response.status === 403) throw Error('认证失败，请检查 API Key 和模型权限。')
  if (response.status === 404) throw Error('未找到模型接口（404），请检查请求地址和模型名称。')
  if (context?.images?.length && [400, 422].includes(response.status))
    throw Error('模型拒绝了图片请求，请确认模型支持图片输入。')
  if (!response.ok) throw Error('模型请求失败 ' + response.status)
  const images = new ChatImages()
  const streaming = response.headers.get('content-type')?.includes('text/event-stream')
  let usage: ReturnType<typeof apiUsage>
  let choice, body
  try {
    if (streaming) {
      choice = await streamed(response, images, data => { usage = apiUsage(data) ?? usage }, context)
    } else {
      body = await response.json() as any
      usage = apiUsage(body?.usage)
      choice = body?.choices?.[0]
    }
  } finally {
    config.recordUsage?.(usage)
  }
  if (config.fullArticle && choice?.finish_reason === 'length') throw Error('回复超出模型输出上限，请切换支持更长输出的模型。')
  const message = choice?.message
  if (typeof message?.reasoning_summary === 'string')
    context?.report?.({ type: 'summary', text: message.reasoning_summary })
  if (message?.tool_calls != null && !(Array.isArray(message.tool_calls) && !message.tool_calls.length)) {
    const action = readToolCall(message.tool_calls, textOnly ? [] : tools)
    if ('tool' in action && tools.some(acceptsNoteText)) {
      images.read(message)
      bindNotePictures(action, context?.images ?? [], images.images)
    }
    // Providers may include a public reply alongside the function call.
    const toolText = typeof message.content === 'string' && !/data:image\//i.test(message.content) ? message.content.trim() : ''
    return { action, ...(toolText && { toolText }) }
  }
  const inputCount = context && !context.workshop ? context.images?.length ?? 0 : undefined
  const responseText = images.read(message ?? { images: body?.data }, inputCount)
  if (textOnly && tools.some(acceptsNoteText)) {
    const action = readCliProposal(responseText, tools)
    if (action) {
      bindNotePictures(action, context?.images ?? [], images.images)
      return { action }
    }
  }
  const reply = images.reply(responseText, inputCount)
  if ('images' in reply) return reply
  if (textOnly && !plan) {
    const action = readCliProposal(reply.text, tools)
    if (action) return { action }
  }
  return reply
}
