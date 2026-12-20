import { offset } from './model.ts'
import { clock, taskFields, type PlanAction } from './planActions.ts'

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
    : !colon && !hour.startsWith('0') && (afterNoon || (h >= 1 && h <= 6)))) h += 12
  return { value: h * 60 + m, rest: text.slice(raw.length).trim() }
}

const durationPattern = /(半|[一二两三四五六七八九十]{1,3}|\d{1,3})个?(半)?(小时|分钟)(?:的)?/
const actionPrefix = /^(?:请)?(?:帮我|给我|替我)?(?:安排|添加|新建|新增|创建|记下|约个)(?:一个|一项|个)?(?:待办|任务|日程)?[：:\s]*/

// A small offline grammar for explicit commands. Questions and unrelated text stay in chat.
export function localPlan(input: string, today: string): PlanAction | undefined {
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
  if (/不要|不用|取消|删除|改到|改成|改为|推迟|提前|是否|能否|怎么|如何|吗|[？?]/.test(text)) return
  const explicit = actionPrefix.test(text)
  text = text.replace(actionPrefix, '')
  const day = text.match(/^(今天|明天|后天|今晚|明晚|\d{4}-\d{2}-\d{2})/)
  const date = day?.[1].includes('-') ? day[1] :
    offset(today, day?.[1].startsWith('明') ? 1 : day?.[1] === '后天' ? 2 : 0)
  if (day) text = text.slice(day[0].length).trim().replace(actionPrefix, '')
  const start = parseTime(text, day?.[1].endsWith('晚'))
  if (!start) {
    if (!explicit || !text || /[点时]|[:：]|周|星期|下月|明年|月\d+日/.test(text)) return
    if (!/待办|任务|日程/.test(input) && !day) return
    return { name: 'plan_create_task', args: taskFields({ title: text, date }) }
  }
  text = start.rest.replace(/^[，,]\s*/, '')
  let end: string | undefined
  if (/^(?:到|至|[-~–—])/.test(text)) {
    const until = parseTime(text.slice(1).trim(), start.value >= 12 * 60)
    if (!until) return
    end = clock(until.value)
    text = until.rest
  } else {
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
