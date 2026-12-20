import { dayKey, type AppCall } from './model.ts'
import { validDate } from './planActions.ts'
import { periods, scenes, type Habit } from './routine.ts'

export const createHabitTool = 'routine_create_habit'
const emoji = new RegExp('^\\p{RGI_Emoji}$', 'v')
type Draft = Habit & { icon: string; scene: typeof scenes[number] }

function validText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit && !/[\r\n]/.test(value)
}

export function habitFromArgs(args: AppCall['args']): Draft {
  const { title, mode, goal, repeat, period, icon, color, scene, from = dayKey(), reminder = '' } = args
  if (!validText(title, 40)) throw Error('请检查习惯名称。')
  if (mode !== '打卡' && mode !== '计数' && mode !== '计时') throw Error('请选择记录方式。')
  const unit = args.unit ?? (mode === '计时' ? '分钟' : mode === '打卡' ? '次' : '')
  if (!validText(unit, 6) || (mode === '计时' && unit !== '分钟') || (mode === '打卡' && unit !== '次'))
    throw Error('请检查目标单位。')
  const max = mode === '打卡' ? 1 : mode === '计时' ? 1440 : 99999
  if (typeof goal !== 'number' || !Number.isInteger(goal) || goal < 1 || goal > max)
    throw Error('每日目标应为 1 到 ' + max + ' 的整数。')
  if (repeat !== '每天' && repeat !== '指定日' && repeat !== '每周几次') throw Error('请选择重复方式。')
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
  return {
    id: '', title: title.trim(), mode, goal, unit: unit.trim(), repeat, days, quota, period, from, reminder,
    icon, color, scene: background, state: '进行中', previous: [], logs: {},
  }
}

export function habitArgs(h: Draft): AppCall['args'] {
  const { title, mode, goal, unit, repeat, period, from, reminder, icon, color, scene } = h
  return {
    title, mode, goal, unit, repeat, period, from, reminder, icon, color, scene,
    ...(repeat === '指定日' && { days: h.days.map(d => d + 1).join(',') }),
    ...(repeat === '每周几次' && { quota: h.quota }),
  }
}
