import type { AppInfo } from './model.ts'

export function isChecklist(app: AppInfo) {
  return !app.builtin && /^my-[a-f0-9]{8}$/.test(app.id) &&
    app.description === '自定义清单 · ' + app.name &&
    app.permissions.includes('storage.read') && app.permissions.includes('storage.write')
}

// Each slot is two base grid units wide. A large widget spans two rows.
export type WidgetId = 'plan:today' | 'plan:month' | 'plan:agenda' |
  'routine:progress' | 'routine:today' | 'routine:week' | `app:${string}`
export type WidgetBackgrounds = Partial<Record<WidgetId, string>>
export const alignments = ['start', 'center', 'end'] as const
export type Placement = { id: WidgetId; slot: number; align?: (typeof alignments)[number] }

export type Pomodoro = { cycles: number; short: number; long: number }

export type Countdown = {
  label: string
  detail: string
  status: 'idle' | 'running' | 'paused'
  end: number
  remaining: number
  pomodoro?: Pomodoro
}

// The sender's identity comes from its isolated view, never from the app payload.
export function readCountdown(data: unknown): Countdown | undefined {
  if (!data || typeof data !== 'object') return
  const { label, detail, status, end, remaining, pomodoro } = data as Partial<Countdown>
  if (typeof label !== 'string' || !label.trim() || label.length > 30 ||
      typeof detail !== 'string' || detail.length > 120 ||
      (status !== 'idle' && status !== 'running' && status !== 'paused') ||
      typeof remaining !== 'number' || !Number.isInteger(remaining) || remaining < 0 || remaining > 86400000 ||
      typeof end !== 'number' || !Number.isSafeInteger(end) || end < 0 ||
      end > Date.now() + 86400000 || (status === 'running') !== (end > 0)) return
  const state: Countdown = { label, detail, status, end, remaining }
  if (pomodoro) {
    const { cycles, short, long } = pomodoro
    if (Number.isSafeInteger(cycles) && cycles > 0 &&
        [short, long].every(n => Number.isInteger(n) && n > 0 && n <= 1440))
      state.pomodoro = { cycles, short, long }
  }
  return state
}

export const defaultWidgets: Placement[] = [
  { id: 'plan:agenda', slot: 0 },
  { id: 'plan:month', slot: 1 },
]

export function height(id: WidgetId) {
  return id === 'plan:agenda' || id === 'routine:week' ? 2 : 1
}

export function occupies(widget: Placement, slot: number) {
  return widget.slot === slot || (height(widget.id) === 2 && widget.slot + 2 === slot)
}

function fits(layout: Placement[], { id, slot }: Placement) {
  return !layout.some((w) => occupies(w, slot) || (height(id) === 2 && occupies(w, slot + 2)))
}

function validId(id: unknown): id is WidgetId {
  return (
    typeof id === 'string' &&
    /^(plan:(today|month|agenda)|routine:(progress|today|week)|app:[a-z][a-z0-9.-]{0,62}[a-z0-9])$/.test(id)
  )
}

export function checkBackgrounds(input: unknown): WidgetBackgrounds {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('组件背景格式错误')
  const result: WidgetBackgrounds = {}
  for (const [id, image] of Object.entries(input)) {
    if (
      !validId(id) ||
      typeof image !== 'string' ||
      image.length > 524288 ||
      !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(image)
    )
      throw Error('组件背景图片无效')
    result[id] = image
  }
  return result
}

export function checkWidgets(input: unknown): Placement[] {
  if (!Array.isArray(input)) throw Error('组件台布局格式错误')
  const result: Placement[] = []
  for (const value of input) {
    const { id, slot, align } = value ?? {}
    if (
      !validId(id) ||
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot > 4095 ||
      (align !== undefined && (!['plan:today', 'routine:progress'].includes(id) || !alignments.includes(align))) ||
      result.some((w) => w.id === id) ||
      !fits(result, { id, slot })
    )
      throw Error('组件位置无效或重复')
    result.push(align && align !== 'start' ? { id, slot, align } : { id, slot })
  }
  return result.sort((a, b) => a.slot - b.slot)
}

export function addWidget(layout: Placement[], id: WidgetId) {
  let slot = 0
  while (!fits(layout, { id, slot })) slot++
  return checkWidgets([...layout, { id, slot }])
}

export function moveWidget(layout: Placement[], id: WidgetId, slot: number, align?: Placement['align']) {
  const from = layout.find((w) => w.id === id)
  if (!from || slot < 0 || slot > 4095) return layout
  if (from.slot === slot && (!align || align === from.align)) return layout
  const placed: Placement[] = [{ id, slot, align: align ?? from.align }]
  const others = layout.filter((w) => w !== from)
  // Reserve unaffected positions before swapping or finding space for displaced widgets.
  const displaced = others.filter((w) => !fits(placed, w))
  placed.push(...others.filter((w) => !displaced.includes(w)))
  for (const w of displaced) {
    const replacement = { ...w, slot: from.slot }
    if (!fits(placed, replacement)) {
      replacement.slot = 0
      while (!fits(placed, replacement)) replacement.slot++
    }
    placed.push(replacement)
  }
  return checkWidgets(placed)
}
