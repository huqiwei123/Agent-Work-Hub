import { offset } from './model.ts'
import { clock, taskFields, type PlanAction, type TaskFields, type TaskTarget } from './planActions.ts'

function number(value: string) {
  if (/^\d+$/.test(value)) return Number(value)
  const digit = (s: string) => '零一二三四五六七八九'.indexOf(s.replace('两', '二'))
  const [tens, units] = value.split('十')
  return units === undefined ? digit(tens) : (tens ? digit(tens) : 1) * 10 + digit(units)
}

const timePattern = /^(凌晨|早上|上午|中午|下午|傍晚|晚上)?(\d{1,2}|[一二两三四五六七八九十]{1,3})(?:[:：](\d{2})|[点时](半|\d{1,2}|[一二三四五六七八九十]{1,3})?分?)/
function parseTime(text: string, afterNoon = false) {
  const match = text.match(timePattern)
  if (!match) return
  const [raw, period, hour, colon, part] = match
  let h = number(hour)
  const m = part === '半' ? 30 : number(colon || part || '0')
  if (h < 0 || h > 23 || m < 0 || m > 59 || (period && h > 12)) throw Error('请检查时间，或用 24 小时制输入。')
  if (period === '凌晨' && h === 12) h = 0
  else if (h < 12 && (period ? /下午|傍晚|晚上/.test(period) || (period === '中午' && h < 6)
    : !hour.startsWith('0') && (afterNoon || (!colon && h >= 1 && h <= 6)))) h += 12
  return { value: h * 60 + m, rest: text.slice(raw.length).trim() }
}

const durationPattern = /(半|[一二两三四五六七八九十]{1,3}|\d{1,3})个?(半)?(小时|分钟)(?:的)?/
const actionPrefix = /^(?:请)?(?:帮我|给我|替我)?(?:安排|添加|新建|新增|创建|记下|约个)(?:一个|一项|个)?(?:待办|任务|日程)?[：:\s]*/

// Local assistant only. Connected conversations let the model select the tool.
export function localPlan(input: string, today: string, offline = true): PlanAction | undefined {
  const lines = input.split(/[\n；;]|[，,](?=\s*(?:今天|明天|后天|今晚|明晚|上午|下午|晚上|\d{1,2}[点时:：]))/).map(s => s.trim()).filter(Boolean)
  if (!offline || lines.length < 2) return singlePlan(input, today, offline, today)
  const tasks: TaskFields[] = []
  for (const line of lines) {
    const action = singlePlan(line, today, true, tasks.at(-1)?.date ?? today)
    if (action?.name !== 'plan_create_task') return
    tasks.push(action.args)
  }
  return { name: 'plan_create_tasks', args: { tasks } }
}

function singlePlan(input: string, today: string, offline: boolean, defaultDate: string): PlanAction | undefined {
  let text = input.trim().replace(/[。！!]+$/, '')
  const query = text.match(/^(?:查看|查查|查询|看看)?(今天|明天|后天)(?:的|有|有哪些|有什么)?(?:任务|待办|日程|安排)[？?]?$/)
  if (query) {
    const date = offset(today, ['今天', '明天', '后天'].indexOf(query[1]))
    return { name: 'plan_find_tasks', args: { date } }
  }
  if (/^(?:请)?(?:帮我)?(?:查找|搜索)/.test(text)) {
    const keyword = text.replace(/^(?:请)?(?:帮我)?(?:查找|搜索)(?:待办|任务)?/, '').trim()
    return { name: 'plan_find_tasks', args: { keyword } }
  }
  if (/^(?:请)?(?:帮我)?(?:安排|规划|重新安排)(?:一下)?今天的?(?:工作|任务|待办|日程)$/.test(text))
    return { name: 'plan_schedule_today', args: {} }
  if (/不要|不用|别删|别标|别取消|不取消|如果|假如|是否|能否|怎么|如何|吗|[？?]/.test(text)) return
  const command = text.replace(/^(?:请)?(?:帮我|给我|替我)?(?:把|将)?/, '')
    .replace(/^(?:取消|撤销)(.+?)的(?:已)?完成(?:标记|状态)$/, '$1恢复为未完成')
    .replace(/取消(?:掉|了|吧)$/, '取消')
  if (/^取消(?:完成|操作|删除|标记)?$/.test(command)) return
  const prefix = command.match(/^(删除|删掉|取消完成|取消|标记(?:为)?已?完成)\s*(.+)$/)
  const suffix = command.match(/^(.+?)(?:的)?(删除|删掉|取消完成(?:标记|状态)?|取消|标记?为?已?完成|(?:恢复|改|标记)为未完成)$/)
  const verb = prefix?.[1] ?? suffix?.[2]
  if (!offline && verb !== '取消') return
  if (prefix) text = prefix[2].trim()
  else if (suffix) text = suffix[1].trim()
  else if (/取消|删除|删掉|标记|改到|改成|改为|推迟|提前/.test(text)) return
  const explicit = actionPrefix.test(text)
  if (!verb) text = text.replace(actionPrefix, '')
  const ref = verb && text.match(/^(刚才(?:那[个场项条])?|刚刚(?:那[个场项条])?|这[个场项条]|它|当前|正在进行|下一[个场项条])的?\s*/)
  const reference = !ref ? undefined : ref[1].startsWith('下') ? 'next' :
    /当前|正在进行/.test(ref[1]) ? 'current' : 'last'
  if (ref) text = text.slice(ref[0].length)
  const day = text.match(/^(今天|明天|后天|今晚|明晚|\d{4}-\d{2}-\d{2})/)
  const date = !day ? defaultDate : day[1].includes('-') ? day[1] :
    offset(today, day[1].startsWith('明') ? 1 : day[1] === '后天' ? 2 : 0)
  if (day) {
    text = text.slice(day[0].length).trim()
    text = verb ? text.replace(/^的\s*/, '') : text.replace(actionPrefix, '')
  }
  const start = parseTime(text, day?.[1].endsWith('晚'))
  let end: string | undefined
  if (start) {
    text = start.rest.replace(/^[，,]\s*/, '')
    if (/^(?:到|至|[-~–—])/.test(text)) {
      const until = parseTime(text.slice(1).trim(), start.value >= 12 * 60)
      if (!until) return
      end = clock(until.value)
      text = until.rest
    }
  }
  if (verb) {
    const name = verb === '取消' ? 'plan_cancel_task' : verb.startsWith('删') ? 'plan_delete_task' :
      verb.startsWith('标') && !verb.endsWith('未完成') ? 'plan_complete_task' : 'plan_reopen_task'
    const title = text.replace(/^的\s*/, '').replace(/^「(.+)」$/, '$1')
    if (/全部|所有|批量/.test(title) || (!offline && !reference && !(day && start))) return
    const args: TaskTarget = {
      title: /^(日程|任务|待办)$/.test(title) ? undefined : title || undefined,
      date: day ? date : undefined, time: start ? clock(start.value) : undefined,
      ...(end && { end }), ...(reference && { reference }),
    }
    return args.title || (args.date && args.time) || reference ? { name, args } : undefined
  }
  if (!start) {
    if (!explicit || !text || /[点时]|[:：]|周|星期|下月|明年|月\d+日/.test(text)) return
    if (!/待办|任务|日程/.test(input) && !day) return
    return { name: 'plan_create_task', args: taskFields({ title: text, date }) }
  }
  if (!end) {
    const duration = text.match(durationPattern)
    if (duration) {
      const n = duration[1] === '半' ? 0.5 : number(duration[1]) + (duration[2] ? 0.5 : 0)
      end = clock(start.value + n * (duration[3] === '小时' ? 60 : 1))
      text = text.replace(duration[0], '')
    }
  }
  const title = text.replace(actionPrefix, '').replace(/[，,、\s]+$/, '')
    .replace(/^(?:召开|开)(?=.+会(?:议)?$)/, '')
    .replace(/^(?:开|召开|参加)?(?:一?个|一场)?会(议)?$/, '会议')
  if (!title || /[？?]|几点|(?:\d+点|\d+[:：]\d+)|小时|分钟/.test(title)) return
  return { name: 'plan_create_task', args: taskFields({ title, date, time: clock(start.value), end }) }
}
