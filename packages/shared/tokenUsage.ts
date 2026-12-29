import { dayKey } from './model.ts'
import type { Connection } from './agent.ts'

export const sourceNames = { chat: '主对话', app: '应用助手', workshop: '应用工坊', other: '其他' }
export type TokenSource = keyof typeof sourceNames
export type ProviderInfo = Pick<Connection, 'id' | 'name' | 'kind'>
export type Counts = { input: number; output: number; total: number }
type Amount = Counts & { calls: number; missing: number }
export type TokenBucket = Amount & { provider: string; source: TokenSource; day: string; hour: number }
export type UsageReport = {
  since: string
  today: string
  providers: ProviderInfo[]
  buckets: TokenBucket[]
  incomplete: boolean
}
export const periods = ['今日', '本周', '本月']
export function ranges(date: Date) {
  const week = new Date(date)
  week.setDate(date.getDate() - (date.getDay() + 6) % 7)
  const today = dayKey(date)
  return [today, dayKey(week), today.slice(0, 8) + '01']
}

function amount(): Amount {
  return { input: 0, output: 0, total: 0, calls: 0, missing: 0 }
}
function add(target: Amount, row: Amount) {
  target.input += row.input
  target.output += row.output
  target.total += row.total
  target.calls += row.calls
  target.missing += row.missing
}

export function summarizeUsage(report: UsageReport, connections: ProviderInfo[]) {
  const date = new Date(report.today + 'T12:00:00')
  const starts = ranges(date)
  const lengths = [24, 7, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()]
  const active = new Set(connections.map(c => c.id))
  const providers = [...connections, ...report.providers.filter(row => !active.has(row.id))]
  const rows = providers.map(({ id, name, kind }) => ({
    id, name, kind, removed: !active.has(id),
    periods: starts.map((start, index) => ({
      ...amount(), start,
      bars: Array.from({ length: lengths[index] }, amount),
      sources: { chat: 0, app: 0, workshop: 0, other: 0 },
    })),
  }))
  const index = new Map(rows.map(row => [row.id, row]))
  for (const bucket of report.buckets) {
    index.get(bucket.provider)?.periods.forEach((period, i) => {
      if (bucket.day < period.start || bucket.day > report.today) return
      const slot = i === 0 ? bucket.hour : i === 1
        ? (new Date(bucket.day + 'T12:00:00').getDay() + 6) % 7 : Number(bucket.day.slice(-2)) - 1
      add(period, bucket)
      add(period.bars[slot], bucket)
      period.sources[bucket.source] += bucket.total
    })
  }
  return rows
}
