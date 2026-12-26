import { contextLimit, type Effort, type HistoryPair } from '../packages/shared/agent.ts'
import { Ajv } from 'ajv'
import type { Report } from '../packages/shared/chatActivity.ts'
import { chatEndpoint } from '../packages/shared/chatEndpoint.ts'
import { dayKey, planTools, taskOperations, type AppCall, type AssistantTool, type PlanTool } from '../packages/shared/model.ts'
import { appInstructions, readCliProposal, validateAppCall } from './appTools.ts'
import { batchFields, checkTarget, validDate, type AssistantReply, type PlanAction } from '../packages/shared/planActions.ts'

const title = { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' }
const date = { type: 'string', description: '本地日期 YYYY-MM-DD', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
const time = { type: 'string', description: '24 小时制 HH:mm', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }
const fields = { title, date, time, end: { ...time, description: '同日结束时间 HH:mm，按时长计算' } }
const target = {
  title: { ...title, description: '用户说出的原任务标题，去掉指代词和操作用语。仅按时间或指代定位时可省略。' },
  date: { ...date, description: '原任务的本地日期 YYYY-MM-DD，按当前日期换算今天、明天等相对日期。' },
  time: { ...time, description: '原任务开始时间 HH:mm，今晚十一点为 23:00。' },
  end: { ...time, description: '用户明确给出的同日结束时间 HH:mm，与 time 一起传入，不能假设默认时长。' },
  reference: {
    type: 'string', enum: ['last', 'current', 'next'],
    description: 'last 指本次对话上一次唯一查到或确认的任务，current 指正在进行的一项，next 指接下来最早的未完成日程。仅在有相应指代时填写。',
  },
}
function define(description: string, properties: object, required: string[] = []) {
  return { description, parameters: { type: 'object', properties, required, additionalProperties: false } }
}

const createTask = define(
  '根据整理后的新事项生成一张待确认卡片。未说明日期默认今天，未指定时间则省略时间。不能用于取消或修改已有任务。', fields, ['title', 'date']
)
const registry = {
  plan_find_tasks: define('用户要查看日程、搜索标题或了解完成状态时，按日期和标题关键词查询。结果仅在本机显示。执行操作时直接调用对应工具，无需先查。', { date, keyword: title }),
  plan_create_task: createTask,
  plan_create_tasks: define(
    '一次新建多个时段的计划。按原顺序把每个时段分别放入 tasks，同名活动也不合并。每项填写标题、本地日期和用户给出的起止时间。仅用于新建，整组由用户确认。',
    { tasks: { type: 'array', minItems: 2, items: createTask.parameters } }, ['tasks']
  ),
  plan_update_task: define(
    '用户要改名、改期或调整时间时，按原完整标题和可选的原日期定位。只填写变化的字段。仅改开始时间会保留时长。完成状态使用专用工具。',
    { originalTitle: title, originalDate: date, ...fields }, ['originalTitle']
  ),
  plan_schedule_today: define('用户要安排今天的工作时，按工作习惯为已有待办预排时间，避开固定日程。不能用于单项新建、改期或取消。', {}),
  plan_cancel_task: define(
    '用户说“取消会议”“会议取消”“这场会不开了”等，未明确要求删除或撤销完成标记时使用。本机读取唯一匹配任务的实际状态，未完成则提议删除，已完成则只撤销完成标记并保留日程。不要追问两者选哪一个。', target
  ),
  plan_delete_task: define('仅用于明确要求“删除”“删掉”“移除”一项任务，即使已完成也删除。普通的“取消会议”交给 plan_cancel_task。', target),
  plan_complete_task: define('用户明确表示任务已做完或要求打勾时，保留原日程并标记完成。不能因时间已过就推断已完成。', target),
  plan_reopen_task: define('仅在用户明确要取消完成标记、撤销勾选、恢复未完成时使用。始终保留日程，若原本未完成则无需操作。', target),
} satisfies Record<PlanTool, ReturnType<typeof define>>

const ajv = new Ajv()
const validators = new Map(planTools.map(name => [name, ajv.compile(registry[name].parameters)]))

export function isPlanCreation(tool: AssistantTool) {
  return tool === 'plan_create_task' || tool === 'plan_create_tasks'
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
  return (tools.includes('plan_create_task') ? taskIntake : '') +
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
  if (name === 'plan_create_tasks') return { name, args: { tasks: batchFields(args.tasks) } }
  if (name === 'plan_cancel_task' || taskOperations.includes(name)) checkTarget(args)
  if ((args.date && !validDate(args.date)) || (args.originalDate && !validDate(args.originalDate)))
    throw Error(invalid)
  if (name === 'plan_update_task' && !Object.keys(fields).some(key => Object.hasOwn(args, key)))
    throw Error('请说明要修改的内容。')
  return { name, args } as PlanAction
}

type Config = { url: string; model: string; effort?: Effort; key: string; fullArticle?: boolean }
type Context = {
  workshop?: boolean
  active: string
  tools: AssistantTool[]
  planMode?: string
  today?: string
  history?: HistoryPair[]
  images?: string[]
  signal?: AbortSignal
  delta?: (text: string) => void
  report?: Report
}

async function streamed(response: Response, context?: Context) {
  let content = '', buffer = '', finish_reason = ''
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
      if (data === '[DONE]') return { message: { content, tool_calls }, finish_reason }
      if (!data) continue
      const choice = JSON.parse(data).choices?.[0]
      if (choice?.finish_reason) finish_reason = choice.finish_reason
      const delta = choice?.delta
      if (typeof delta?.reasoning_summary === 'string')
        context?.report?.({ type: 'summary', text: delta.reasoning_summary })
      if (typeof delta?.content === 'string') {
        content += delta.content
        context?.delta?.(delta.content)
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
      (tools.length ? '判断是否需要工具，按用户意图选择本轮工具和参数，每轮最多调用一个工具。写入须由用户确认，禁止声称已执行。' : '本轮仅可对话，不能操作应用。') +
      (intake || '') +
      (plan && tools.length ? '工作场景中未注明上下午的1至6点默认下午，明确时间以用户为准。' +
        '查询和修改须按用户给出的标题和日期定位。缺少必要信息时询问用户。' : ''),
  ].filter(Boolean).join('\n')
  const history = []
  let remaining = (context?.workshop ? 1200000 : contextLimit) - text.length - system.length
  // The reader bounds the article separately from the conversation.
  if (config.fullArticle) remaining = contextLimit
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
  const timeout = AbortSignal.timeout(config.fullArticle ? 600000 : context?.workshop ? 240000 : 90000)
  const signal = abort ? AbortSignal.any([abort, timeout]) : timeout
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
        model: config.model, reasoning_effort: config.effort, messages, stream,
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
  const choice = response.headers.get('content-type')?.includes('text/event-stream')
    ? await streamed(response, context)
    : ((await response.json()) as any).choices?.[0]
  if (config.fullArticle && choice?.finish_reason === 'length') throw Error('回复超出模型输出上限，请切换支持更长输出的模型。')
  const message = choice?.message
  if (typeof message?.reasoning_summary === 'string')
    context?.report?.({ type: 'summary', text: message.reasoning_summary })
  if (message?.tool_calls != null && !(Array.isArray(message.tool_calls) && !message.tool_calls.length))
    return { action: readToolCall(message.tool_calls, textOnly ? [] : tools) }
  if (typeof message?.content !== 'string' || !message.content.trim()) throw Error('模型返回的内容格式不正确')
  if (textOnly && !plan) {
    const action = readCliProposal(message.content, tools)
    if (action) return { action }
  }
  return { text: message.content }
}
