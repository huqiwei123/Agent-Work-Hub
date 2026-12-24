import { dayKey, type AppCall } from './model.ts'
import { validDate } from './planActions.ts'
import { habitScene, periods, repeats, scenes, type Habit } from './routine.ts'

export const createHabitTool = 'routine_create_habit'
const emoji = new RegExp('^\\p{RGI_Emoji}$', 'v')
type Draft = Habit & { icon: string; scene: typeof scenes[number] }

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit && !/[\r\n]/.test(value)
}

// Interpret only the structured repeat field, never quantities in the title or chat.
function repeatRule(args: AppCall['args']) {
  const text = typeof args.repeat === 'string'
    ? args.repeat.normalize('NFKC').replace(/\s+/g, '').replace(/(?:执行|打卡|重复|吃|服用)?[一1]次$/, '') : ''
  const fixed = repeats.find(r => r === text)
  if (fixed && fixed !== '每N天') return { repeat: fixed, intervalDays: 2 }

  let days: number | undefined
  const every = /^每(\d+|[一二两三四五六七八九十])[天日]$/.exec(text)
  if (/^每?隔[一1]?[天日]$/.test(text)) days = 2
  else if (every) {
    const n = every[1].replace('两', '二')
    days = /^\d+$/.test(n) ? Number(n) : '零一二三四五六七八九十'.indexOf(n)
  } else if (!/^(?:每隔?n[天日]|间隔天数|按天间隔|固定间隔|间隔|interval)$/i.test(text))
    throw Error('无法识别重复方式，请说明每天、每周哪几天、每周几次或每几天一次。')

  const intervalDays = args.intervalDays === undefined ? days : args.intervalDays
  if (typeof intervalDays !== 'number' || !Number.isSafeInteger(intervalDays) || intervalDays < 1)
    throw Error('间隔天数必须是正整数。')
  if (days !== undefined && intervalDays !== days)
    throw Error('重复方式与间隔天数不一致，请确认每几天执行一次。')
  return { repeat: '每N天' as const, intervalDays }
}

export function habitFromArgs(args: AppCall['args'], source: 'assistant' | 'confirmed' = 'assistant'): Draft {
  const { title, mode, goal, period, icon, color, scene, from = dayKey(), reminder = '' } = args
  if (!validText(title, 40)) throw Error('请检查习惯名称。')
  if (mode !== '打卡' && mode !== '计数' && mode !== '计时') throw Error('请选择记录方式。')
  const unit = args.unit ?? (mode === '计时' ? '分钟' : mode === '打卡' ? '次' : '')
  if (!validText(unit, 6) || (mode === '计时' && unit !== '分钟') || (mode === '打卡' && unit !== '次'))
    throw Error('请检查目标单位。')
  const max = mode === '打卡' ? 1 : mode === '计时' ? 1440 : 99999
  if (typeof goal !== 'number' || !Number.isInteger(goal) || goal < 1 || goal > max)
    throw Error('每日目标应为 1 到 ' + max + ' 的整数。')
  const { repeat, intervalDays } = repeatRule(args)
  let days = [0, 2, 4]
  if (repeat === '指定日') {
    if (typeof args.days !== 'string' || !/^[1-7](?:\s*[,，]\s*[1-7]){0,6}$/.test(args.days))
      throw Error('请选择每周固定的打卡日。')
    days = [...new Set(args.days.split(/[,，]/).map(d => Number(d) - 1))].sort()
  }
  const quota = repeat === '每周几次' ? args.quota : 3
  if (typeof quota !== 'number' || !Number.isInteger(quota) || quota < 1 || quota > 7)
    throw Error('每周次数应为 1 到 7 的整数。')
  if (typeof period !== 'string' || !periods.includes(period)) throw Error('请选择习惯时段。')
  if (typeof from !== 'string' || !validDate(from)) throw Error('请检查开始日期。')
  if (typeof reminder !== 'string' || (reminder && !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminder)))
    throw Error('请检查提醒时间。')
  if (typeof icon !== 'string' || !(emoji.test(icon) || emoji.test(icon + '\ufe0f')))
    throw Error('请用一个表情符号作为图标。')
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) throw Error('请检查习惯颜色。')
  const background = scenes.find(s => s === scene)
  if (!background) throw Error('请选择习惯背景。')
  const suggested = habitScene({ title, icon, scene: background })
  const manual = source === 'confirmed' && background !== suggested
  return {
    id: '', title: title.trim(), mode, goal, unit: unit.trim(), repeat, days, quota, intervalDays, period, from, reminder,
    icon, color, scene: manual ? background : suggested, ...(manual && { sceneManual: true }),
    state: '进行中', previous: [], logs: {},
  }
}

export function habitArgs(h: Draft): AppCall['args'] {
  const { title, mode, goal, unit, repeat, period, from, reminder, icon, color, scene } = h
  return {
    title, mode, goal, unit, repeat, period, from, reminder, icon, color, scene,
    ...(repeat === '指定日' && { days: h.days.map(d => d + 1).join(',') }),
    ...(repeat === '每周几次' && { quota: h.quota }),
    ...(repeat === '每N天' && { intervalDays: h.intervalDays }),
  }
}
