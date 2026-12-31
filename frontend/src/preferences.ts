import { computed, ref, watchEffect } from 'vue'
import { dayKey } from '../../packages/shared/model'
import type { Activity } from '../../packages/shared/activity'
import { backgrounds } from './backgrounds'

export type Page =
  | 'profile'
  | 'activity'
  | 'agent'
  | 'general'
  | 'appearance'
  | 'habits'
  | 'alerts'
  | 'model'
  | 'tokenUsage'
  | 'workspace'
  | 'sync'
  | 'apps'
  | 'permissions'
  | 'data'
export const profileDefaults = { name: '', avatar: '', occupation: '', bio: '' }
export const agentDefaults = { language: '跟随提问语言', style: '跟随提问要求', instructions: '' }
export const habitsDefaults = {
  duration: 30,
  start: '09:00',
  end: '22:00',
  lunch: false,
  sunday: false,
  workdays: 7,
}
export const alertDefaults = { enabled: false, lead: 10, quiet: false }
export const deviceDefaults = {
  startup: '上次打开的标签页',
  collapsed: false,
  assistant: false,
  floatingAssistant: false,
  clock12: false,
  rememberSize: false,
}
export const lookDefaults = {
  theme: '跟随系统',
  background: backgrounds[0].id,
  accent: '#305bec',
  zoom: 100,
  density: '标准',
  reduce: false,
}
export const shareDefaults = { name: false, occupation: false, bio: false }

export function values<T extends Record<string, string | boolean | number>>(
  defaults: T,
  raw: unknown
): T {
  const result = { ...defaults }
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(defaults) as (keyof T)[]) {
      const v = (raw as Partial<T>)[k]
      if (v !== undefined && typeof v === typeof defaults[k]) result[k] = v
    }
  }
  return result
}
export function loadUsage(root: string): Activity {
  const raw = localStorage.getItem('awh:usage:' + root)
  if (raw) {
    const data = JSON.parse(raw)
    if (Array.isArray(data.apps) && typeof data.since === 'string') return data
    throw Error('无法读取使用记录')
  }
  return { since: dayKey(), paused: false, apps: [] }
}
export function devicePreferences() {
  const read = <T extends typeof deviceDefaults | typeof lookDefaults>(
    key: string,
    defaults: T
  ) => {
    try {
      return values(defaults, JSON.parse(localStorage.getItem(key) || '{}'))
    } catch {
      return { ...defaults }
    }
  }
  const general = ref(read('awh:general', deviceDefaults))
  const appearance = ref(read('awh:appearance', lookDefaults))
  if (!backgrounds.some((item) => item.id === appearance.value.background)) {
    appearance.value.background = lookDefaults.background
  }
  const preview = ref<typeof lookDefaults>()
  const media = matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(media.matches)
  media.addEventListener('change', () => (systemDark.value = media.matches))
  const themeSource = computed(() => {
    const theme = (preview.value ?? appearance.value).theme
    return theme === '深色' ? 'dark' : theme === '浅色' ? 'light' : 'system'
  })
  const dark = computed(() => themeSource.value === 'system' ? systemDark.value : themeSource.value === 'dark')
  watchEffect(() => {
    const a = preview.value || appearance.value,
      root = document.documentElement
    root.classList.toggle('night', dark.value)
    root.classList.toggle('still', a.reduce)
    root.dataset.density = a.density
    root.style.setProperty('--blue', a.accent)
  })
  return { general, appearance, preview, themeSource, dark }
}
