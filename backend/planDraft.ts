import { endpoint, type Connection } from '../packages/shared/agent.ts'
import type { AssistantTool } from '../packages/shared/model.ts'
import type { Report } from '../packages/shared/chatActivity.ts'
import { taskFields, type AssistantReply } from '../packages/shared/planActions.ts'
import { cliChat } from './agentCli.ts'
import { readEnvelope } from './appTools.ts'
import { chat, isPlanCreation, readToolCall } from './assistant.ts'

function readAction(call: { name: string; args: unknown }, tools: AssistantTool[]) {
  const tool = { name: call.name, arguments: JSON.stringify(call.args) }
  return readToolCall([{ type: 'function', function: tool }], tools)
}

export async function planReply(
  text: string, tools: AssistantTool[], today: string, connection: Connection, cwd: string, signal: AbortSignal, report?: Report
): Promise<AssistantReply> {
  signal.throwIfAborted()
  const call = readEnvelope(text)
  if (call?.name.startsWith('plan_'))
    return { action: readAction(call, tools.filter(t => !isPlanCreation(t))) }
  if (call?.name !== 'newTask' || !tools.some(isPlanCreation)) return { text }
  // Only creation needs a second request, isolated from the original CLI session and files.
  const sentences = Array.isArray(call.args) ? call.args : [call.args]
  if (!sentences.length || sentences.some(s => typeof s !== 'string' || !s.trim()) || sentences.join('\n').length > 1000)
    throw Error('未能整理任务，请说明要做的事和时间。')
  const normalized = sentences.map(s => s.trim()).join('\n')
  const batch = sentences.length > 1
  const tool = batch ? 'plan_create_tasks' : 'plan_create_task'
  if (!tools.includes(tool)) throw Error('助手请求的工具不可用。')
  const example = { title: '事项', date: 'YYYY-MM-DD', time: 'HH:mm', end: 'HH:mm' }
  const instructions =
    '仅根据整理好的内容生成工作规划草稿，不能执行操作。本地日期为' + today + '。' +
    (batch ? '按每行一项的原顺序生成全部 ' + sentences.length + ' 项。每个时段单独成项，同名也要保留。' : '只生成一项。') +
    '未指定日期用今天，未指定时间省略时间。按时长计算同日结束时间，明确的上下午优先，未注明的1至6点按下午。' +
    '有歧义时只返回 {"question":"需要用户澄清的问题"}。有工具时调用一次 ' + tool + '，没有工具时只返回完整 JSON，' +
    '格式为 ' + JSON.stringify({ [tool]: batch ? { tasks: sentences.map(() => example) } : example }) + '，不加代码块。'
  report?.({ type: 'end' })
  report?.({ type: 'thinking' })
  const reply = connection.kind === 'api'
    ? await chat({ ...connection, url: endpoint(connection) }, normalized, instructions, {
        active: 'plan', tools: [tool], signal, today, report,
      })
    : await cliChat({ ...connection, report }, instructions + '\n' + normalized, cwd, undefined,
        AbortSignal.any([signal, AbortSignal.timeout(120000)]), () => {})
  signal.throwIfAborted()
  let action
  if ('action' in reply) action = reply.action
  else {
    const card = readEnvelope(reply.text)
    if (card?.name === 'question' && typeof card.args === 'string' && card.args.trim())
      return { text: card.args.trim() }
    if (card?.name !== tool) throw Error('未生成有效的任务卡片，请重新说明事项和时间。')
    action = readAction(card, [tool])
  }
  if ('name' in action && action.name === 'plan_create_tasks') {
    if (action.args.tasks.length !== sentences.length) throw Error('生成的计划数量与整理结果不一致，请重新生成。')
    return { action, normalized }
  }
  if (!('name' in action) || action.name !== 'plan_create_task') throw Error('只能生成新建任务卡片。')
  return { action: { name: action.name, args: taskFields(action.args) }, normalized }
}
