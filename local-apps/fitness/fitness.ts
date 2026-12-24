import { offset } from '../../packages/shared/model.ts'

export const parts = ['斜方肌', '肩部', '胸肌', '肱二头肌', '前臂', '腹肌', '腹斜肌', '股四头肌', '小腿肌', '肱三头肌', '背阔肌', '下背部', '臀肌', '腘绳肌']
export const libraries = { stretch: '拉伸库', action: '动作库', video: '健身视频' }
export type Kind = keyof typeof libraries
export type Entry = {
  id: string
  name: string
  labels: string[]
  notes: string
  image?: string
  video?: string
  detail?: string
  poster?: number
}
export type Training = { id: string; sets: { reps: number; weight: number }[] }
export type Fitness = {
  entries: Record<Kind, Entry[]>
  tags: Record<Kind, string[]>
  plans: Record<string, Training[]>
}
export function initialFitness(): Fitness {
  return {
    entries: {
      action: [
        { id: 'squat', name: '杠铃深蹲', labels: ['股四头肌', '臀肌'], poster: 0, notes: '双脚与肩同宽，脚尖微微外展。核心收紧，膝盖跟随脚尖方向下蹲，保持背部中立。' },
        { id: 'rdl', name: '罗马尼亚硬拉', labels: ['腘绳肌', '臀肌'], poster: 1, notes: '髋部向后推，杠铃贴近腿部下放，保持脊柱中立，在腘绳肌拉伸明显处起身。' },
        { id: 'bench', name: '杠铃卧推', labels: ['胸肌', '肱三头肌'], poster: 2, notes: '肩胛骨向后下方收紧，双脚稳定踩地，杠铃下降至胸部后平稳推起。' },
        { id: 'pullup', name: '引体向上', labels: ['背阔肌', '肱二头肌'], poster: 3, notes: '从肩胛骨下沉开始发力，将胸口拉向横杆，控制身体避免摆动。' },
      ],
      stretch: [
        { id: 'cross', poster: 4, name: '横臂拉伸', labels: ['肩部'], notes: '' },
        { id: 'quad', poster: 5, name: '站姿股四头肌拉伸', labels: ['股四头肌'], notes: '' },
        { id: 'calf', poster: 6, name: '扶墙小腿拉伸', labels: ['小腿肌'], notes: '' },
        { id: 'butterfly', poster: 7, name: '坐姿蝴蝶式拉伸', labels: ['髋部拉伸'], notes: '' },
      ],
      video: [],
    },
    tags: { action: [...parts], stretch: ['髋部拉伸'], video: [] },
    plans: {},
  }
}

export function filters(data: Fitness, kind: Kind) {
  const tags = data.tags[kind]
  if (kind !== 'stretch') return tags
  const used = parts.filter(p => data.entries.stretch.some(item => item.labels.includes(p)))
  return [...used, ...tags]
}

export function changeTag(data: Fitness, kind: Kind, old: string, name: string) {
  const tags = data.tags[kind]
  if (name && (tags.includes(name) || (kind !== 'video' && parts.includes(name)) || name === '全部标签')) return false
  if (!old) tags.push(name)
  else {
    if (!tags.includes(old) || (kind === 'action' && parts.includes(old))) return false
    for (const values of [tags, ...data.entries[kind].map(item => item.labels)]) {
      const index = values.indexOf(old)
      if (index !== -1) values.splice(index, 1, ...(name ? [name] : []))
    }
  }
  return true
}

export function removeEntry(data: Fitness, kind: Kind, item: Entry) {
  data.entries[kind] = data.entries[kind].filter(e => e.id !== item.id)
  for (const [date, list] of Object.entries(data.plans)) {
    data.plans[date] = list.filter(t => t.id !== item.id)
    if (!data.plans[date].length) delete data.plans[date]
  }
}

// Each exercise can occur just once per day, so its library ID also identifies the plan row.
export function addToDay(data: Fitness, date: string, ids: string[]) {
  const list = data.plans[date] ??= []
  for (const id of ids) {
    if (!list.some(t => t.id === id))
      list.push({ id, sets: Array.from({ length: 3 }, () => ({ reps: 8, weight: 0 })) })
  }
}

export function copyPrevious(data: Fitness, days: string[]) {
  const source = days.map(d => data.plans[offset(d, -7)])
  if (!source.some(list => list?.length)) return false
  days.forEach((date, i) => {
    const list = source[i]
    if (list?.length) data.plans[date] = list.map(t => ({ id: t.id, sets: t.sets.map(s => ({ ...s })) }))
    else delete data.plans[date]
  })
  return true
}

export function move<T>(list: T[], from: T, to: T) {
  const start = list.indexOf(from), end = list.indexOf(to)
  if (start >= 0 && end >= 0 && start !== end) list.splice(end, 0, ...list.splice(start, 1))
}
