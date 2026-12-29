import type { Manifest } from './model.ts'
import type { ChatStep } from './chatActivity.ts'
import type { Effort, Source } from './agent.ts'

export const builtinError = '该应用为 AWH 官方内置应用，不支持修改。请选择第三方应用。'
export const localAppFileMiB = 32
export type AppOption = {
  key: string
  label: string
  type: 'text' | 'number' | 'switch' | 'select' | 'color' | 'date' | 'time'
  default: string | number | boolean
  options?: string[]
}
export function optionValue(field: AppOption, value: unknown) {
  if (field.type === 'switch') return typeof value === 'boolean'
  if (field.type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (typeof value !== 'string' || value.length > 500) return false
  if (field.type === 'select') return !!field.options?.includes(value)
  if (field.type === 'color') return /^#[a-f\d]{6}$/i.test(value)
  if (field.type === 'date') return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
  if (field.type === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  return field.type === 'text'
}
export type Target = { id: string; hash: string }
export type Project = { manifest: Manifest; js: string; css: string }
export type Artwork = { icon: string; light: string; dark: string }
export type Draft = Project & { color: string; symbol: string; summary: string; compatible: boolean }
export type WorkshopMessage = { ask: string; answer: string; model: string; effort?: Effort; fast?: boolean; steps?: ChatStep[] }
export type WorkshopHistory = {
  id: string; app?: string; updated: number; connection: string; messages: WorkshopMessage[]
}
export type WorkshopTurn = {
  id: string
  model: string
  effort?: Effort
  fast?: boolean
  target?: Target
  phase: 'plan' | 'build'
  input: string
  history: WorkshopMessage[]
  files: Source[]
  draft?: Project
}
