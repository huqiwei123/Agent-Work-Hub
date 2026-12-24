import { offset, week } from './model.ts'

export const periods = ['全天', '早晨', '上午', '下午', '晚上']
export const repeats = ['每天', '指定日', '每周几次', '每N天'] as const
const scenery = ['晨光', '山林', '海浪', '星夜', '花园', '旋律'] as const
// Each row follows the six cells of one illustration sheet.
export const scenes = [
  ...scenery,
  '健身', '鱼油', '维生素', '猕猴桃', '喝水', '用药',
  '阅读', '写作', '跑步', '冥想', '早起', '睡眠',
  '学习', '编程', '绘画', '咖啡', '刷牙', '家务',
  '游泳', '骑行', '步行', '拉伸', '蔬菜', '水果',
  '主题图标',
] as const
type Scene = typeof scenes[number]
export const colors = ['#388ffe', '#9980f9', '#ef87bb', '#ff995e', '#36b884', '#f3bd41']
export type Entry = { time: string; value: number; note?: string }
type Rule = {
  from: string
  goal: number
  repeat: typeof repeats[number]
  days: number[]
  quota: number
  intervalDays: number
  intervalFrom?: string
  state: '进行中' | '已暂停' | '已归档'
}
export type Habit = Rule & {
  id: string
  title: string
  icon: number | string
  scene?: Scene
  sceneManual?: boolean
  color: string
  mode: '打卡' | '计数' | '计时'
  unit: string
  period: string
  reminder: string
  previous: Rule[]
  logs: Record<string, Entry[]>
  timer?: { date: string; since: number; seconds: number }
}

// Specific objects and actions come before broader activities and time cues.
const subjects: [Scene, RegExp][] = [
  ['鱼油', /鱼油|鱼肝油|omega3|fishoil/i],
  ['维生素', /维生素|维他命|维[abcdek](?!酸)|vitamin|d3|多维片/i],
  ['猕猴桃', /猕猴桃|奇异果|kiwi|🥝/i],
  ['喝水', /喝.{0,8}水(?!果)|饮水|补水|补充水分|💧|🚰/],
  ['用药', /吃药|服药|用药|药片|胶囊|💊/],
  ['刷牙', /刷牙|牙线|🪥/],
  ['咖啡', /咖啡|coffee|☕/i],
  ['蔬菜', /蔬菜|青菜|沙拉|🥗/],
  ['水果', /水果/],
  ['拉伸', /拉伸|瑜伽|伸展|压腿/],
  ['游泳', /游泳|自由泳|蛙泳|🏊/],
  ['骑行', /骑行|骑车|单车|自行车|🚴|🚲/],
  ['步行', /步行|散步|走路|健走|快走|遛弯|🚶/],
  ['跑步', /跑步|晨跑|夜跑|慢跑|长跑|跑操|跑.{1,5}(?:公里|千米|km)|jogging|running|🏃|👟/i],
  ['健身', /健身|力量训练|撸铁|举重|哑铃|深蹲|俯卧撑|卧推|硬拉|workout|gym|🏋|💪/i],
  ['冥想', /冥想|正念|静坐|禅修|🧘|🪷/],
  ['编程', /编程|代码|编写程序|coding|leetcode|💻/i],
  ['绘画', /绘画|画画|速写|素描|水彩|🎨/],
  ['旋律', /吉他|练琴|弹琴|音乐|乐器|钢琴|小提琴|🎸|🎹|🎧|🎵/],
  ['阅读', /阅读|读书|看书|读绘本|读小说|📖|📚/],
  ['写作', /写作|写字|日记|随笔|手帐|笔记|📓|✍/],
  ['家务', /家务|扫地|拖地|打扫|洗碗|清洁房间|🧹/],
  ['花园', /浇花|养花|园艺|种花|🪴/],
  ['山林', /爬山|登山|徒步|远足|⛰/],
  ['海浪', /冲浪|帆船|看海|⛵|🌊/],
  ['星夜', /观星|看星星|星空/],
  ['晨光', /看日出|晒太阳|🌅/],
  ['学习', /学习|复习|单词|英语|背诵|刷题|📒/],
  ['睡眠', /早睡|睡眠|睡觉|入睡|上床|午睡|午休|🛏|😴/],
  ['早起', /早起|起床|早醒|⏰/],
]
const templateScenes: Scene[] = ['喝水', '阅读', '早起', '跑步', '冥想', '写作', '旋律']
export function habitScene({ title, icon, scene, sceneManual }: Pick<Habit, 'title' | 'icon' | 'scene' | 'sceneManual'>): Scene {
  if (scene && sceneManual) return scene
  const name = title.normalize('NFKC').replace(/[\s-]/g, '')
  const subject = subjects.find(([, pattern]) => pattern.test(name))
  if (subject) return subject[0]
  // Old records only have scenery, which often describes the time of day.
  if (scene && !scenery.some(s => s === scene)) return scene
  const fallback = typeof icon === 'number' ? templateScenes[icon] : subjects.find(([, pattern]) => pattern.test(icon))?.[0]
  return fallback ?? '主题图标'
}

export function templates(date: string): Habit[] {
  const base: Habit = {
    id: '', title: '', icon: 7, color: colors[4], mode: '打卡', unit: '次',
    from: date, goal: 1, repeat: '每天', days: [0, 2, 4], quota: 3, intervalDays: 2, period: '全天',
    reminder: '', state: '进行中', previous: [], logs: {},
  }
  const choices: Partial<Habit>[] = [
    { title: '喝水', mode: '计数', goal: 8, unit: '杯' },
    { title: '阅读', mode: '计时', goal: 30, unit: '分钟', period: '下午' },
    { title: '早起', reminder: '07:00', period: '早晨' },
    { title: '晨跑', mode: '计数', goal: 3, unit: '公里', period: '早晨', repeat: '每周几次' },
    { title: '冥想', mode: '计时', goal: 10, unit: '分钟', period: '早晨' },
    { title: '睡前日记', reminder: '22:00', period: '晚上' },
  ]
  const palette = [0, 1, 5, 3, 2, 3]
  return choices.map((choice, icon) => ({ ...base, ...choice, icon, color: colors[palette[icon]], logs: {} }))
}

export function frequency(h: Habit) {
  if (h.repeat === '每N天') return '每 ' + h.intervalDays + ' 天一次'
  if (h.repeat === '每周几次') return '每周 ' + h.quota + ' 次'
  if (h.repeat === '每天') return '每天'
  return '周' + '一二三四五六日'.split('').filter((_, i) => h.days.includes(i)).join('、')
}

export function rule(h: Habit, date: string): Rule | undefined {
  return date >= h.from ? h : h.previous.findLast(r => date >= r.from)
}

// Edits take effect today. Keep the original targets and rest days for past reports.
export function revise(h: Habit, patch: Partial<Habit>, today: string): Habit {
  const next = { ...h, ...patch }
  const { from, goal, repeat, days, quota, state, intervalDays, intervalFrom } = h
  const newCycle = repeat !== next.repeat || (repeat === '每N天' && intervalDays !== next.intervalDays)
  if (from < today && (goal !== next.goal || newCycle || quota !== next.quota ||
      state !== next.state || String(days) !== String(next.days))) {
    next.previous = [...h.previous, { from, goal, repeat, days, quota, state, intervalDays, intervalFrom }]
    next.from = today
  }
  // A new rule version (e.g. a pause) need not restart the interval.
  if (newCycle) delete next.intervalFrom
  else if (repeat === '每N天') next.intervalFrom = intervalFrom ?? from
  return next
}

export function total(h: Habit, date: string) {
  return (h.logs[date] ?? []).reduce((sum, e) => sum + e.value, 0)
}
export function complete(h: Habit, date: string) {
  return total(h, date) >= (rule(h, date)?.goal ?? h.goal)
}
export function weekday(date: string) {
  return (new Date(date + 'T12:00:00').getDay() + 6) % 7
}
export function weeklyDone(h: Habit, date: string) {
  return week(date).filter(d => complete(h, d)).length
}
export function intervalDelay(r: Rule, date: string) {
  // ISO date-only strings parse as UTC midnight, independent of daylight saving time.
  const days = (Date.parse(date) - Date.parse(r.intervalFrom ?? r.from)) / 86_400_000
  const remainder = days % r.intervalDays
  return remainder === 0 ? 0 : r.intervalDays - remainder
}
export function scheduled(h: Habit, date: string) {
  const r = rule(h, date)
  if (!r || r.state !== '进行中') return false
  if (r.repeat === '每N天') return intervalDelay(r, date) === 0
  if (r.repeat === '指定日') return r.days.includes(weekday(date))
  if (r.repeat === '每周几次') return !!h.logs[date]?.length || weeklyDone(h, date) < r.quota
  return true
}
export function due(habits: Habit[], date: string) {
  return habits.filter(h => scheduled(h, date))
}
export function record(h: Habit, date: string, entry?: Entry, index = h.logs[date]?.length ?? 0) {
  const rows = [...(h.logs[date] ?? [])]
  if (entry) rows.splice(index, 1, entry)
  else rows.splice(index, 1)
  const logs = { ...h.logs }
  if (rows.length) logs[date] = rows.sort((a, b) => a.time.localeCompare(b.time))
  else delete logs[date]
  return { ...h, logs }
}
export function elapsed(h: Habit, now: number) {
  const t = h.timer
  if (!t) return 0
  const midnight = Date.parse(offset(t.date, 1) + 'T00:00:00')
  return t.seconds + (t.since ? Math.max(0, Math.floor((Math.min(now, midnight) - t.since) / 1000)) : 0)
}
export function clock(date = new Date()) {
  return date.toTimeString().slice(0, 5)
}
export function amount(value: number) {
  return +value.toFixed(2)
}
export function shortDate(date: string) {
  return +date.slice(5, 7) + '月' + +date.slice(8) + '日'
}

export function report(habits: Habit[], dates: string[]) {
  const daily = dates.map(date => ({ date, done: 0, planned: 0 }))
  const rows = habits.map(h => {
    let done = 0, planned = 0
    for (const d of daily) {
      const r = rule(h, d.date)
      const met = complete(h, d.date)
      if (!met) {
        if (!scheduled(h, d.date)) continue
        // Flexible weeks only owe a missed day when the remaining days cannot cover the quota.
        if (r?.repeat === '每周几次') {
          const before = week(d.date).slice(0, weekday(d.date)).filter(day => complete(h, day)).length
          if (r.quota - before <= 6 - weekday(d.date)) continue
        }
      }
      planned++
      d.planned++
      if (met) {
        done++
        d.done++
      }
    }
    return { h, planned, done, percent: planned ? Math.round(100 * done / planned) : 0 }
  }).filter(r => r.planned).sort((a, b) => b.percent - a.percent)
  const done = daily.reduce((n, d) => n + d.done, 0)
  const planned = daily.reduce((n, d) => n + d.planned, 0)
  return { daily, rows, done, planned, full: daily.filter(d => d.done && d.done === d.planned).length }
}
