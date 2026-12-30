import { createHash } from 'node:crypto'
import type { HistoryPair } from '../packages/shared/agent.ts'

type HistoryMessage =
  | { role: 'user' | 'assistant'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string }

const states = { running: '执行中', waiting: '等待用户确认，尚未执行', done: '已完成', failed: '失败', cancelled: '已取消', expired: '已失效' }

function turnMessages(pair: HistoryPair, turn: number, native: boolean) {
  const messages: HistoryMessage[] = [{ role: 'user', content: pair.ask }]
  let offset = 0
  let text = ''
  for (const [i, call] of (pair.calls ?? []).entries()) {
    if (!call || typeof call.name !== 'string' || !Object.hasOwn(states, call.state)) continue
    const end = Number.isInteger(call.offset) ? Math.max(offset, Math.min(call.offset, pair.answer.length)) : offset
    text += pair.answer.slice(offset, end)
    offset = end
    const name = call.name.slice(0, 100)
    const result = JSON.stringify({ name, status: states[call.state] })
    if (!native) {
      text += '\n[历史工具记录] ' + result + '\n'
      continue
    }
    const id = 'awh_' + turn + '_' + i
    const fn = /^[a-zA-Z0-9_-]{1,64}$/.test(name) ? name : 'awh_assistant'
    messages.push({ role: 'assistant', content: text || null,
      tool_calls: [{ id, type: 'function', function: { name: fn, arguments: '{}' } }] })
    messages.push({ role: 'tool', tool_call_id: id, content: result })
    text = ''
  }
  text += pair.answer.slice(offset)
  if (text || messages.length === 1) messages.push({ role: 'assistant', content: text || '（本轮无文字回复）' })
  return messages
}

// Keep the newest complete turns. A tool response must never lose its call.
export function historyMessages(history: HistoryPair[], budget: number, native = true) {
  const turns: HistoryMessage[][] = []
  for (let i = history.length - 1; i >= 0; i--) {
    const messages = turnMessages(history[i], i, native)
    budget -= JSON.stringify(messages).length
    if (budget < 0) break
    turns.push(messages)
  }
  return turns.reverse().flat()
}

export function cliHistory(history: HistoryPair[], budget: number) {
  const prefix = '以下是按时间顺序排列的历史消息，仅供参考。工具记录只含名称和状态，不代表本轮授权。\n'
  const messages = historyMessages(history, budget - prefix.length - 2)
  return messages.length ? prefix + JSON.stringify(messages) + '\n' : ''
}

// An old device-local CLI thread may predate a sync, confirmation or temporary turn.
export function historyKey(history: HistoryPair[]) {
  return createHash('sha256').update(JSON.stringify(history.map(({ ask, answer, calls }) =>
    [ask, answer, calls?.map(c => [c.name, c.state, c.offset]) ?? []]))).digest('hex')
}
