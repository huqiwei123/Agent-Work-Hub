export const toolbarHeight = 98
export const appLinkLimit = 4096
export type BrowserPreferences = { homepage: string; restore: boolean }
export type BrowserCommand = 'back' | 'forward' | 'stop' | 'reload' | 'home' | 'clear' | 'new' | 'bookmark' | 'assistant'
  | 'history' | 'clearHistory' | { openVisit: string } | { removeVisit: string }
  | { url: string } | { select: number } | { close: number }
export type BrowserVisit = { id: string; url: string; title: string; time: number }
export type BrowserState = {
  history?: BrowserVisit[]
  tabs: { id: number; title: string }[]
  active: number
  url: string
  back: boolean
  forward: boolean
  position?: number
  loading: boolean
  canBookmark: boolean
  error: string
}
export type Login = { origin: string; username: string; password: string }
export type BrowserPage = { id: string; title: string }
export type BrowserPages = { current?: BrowserPage; open: string[] }
export type BrowserQuote = { id: string; selection?: string; image?: string }
export type BrowserQuestion = { id: string; includePage: boolean; selection: string }

export function webAddress(value: string) {
  if (typeof value !== 'string' || value.length > 16384 || !URL.canParse(value)) return
  const url = new URL(value)
  if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
}

export function homepage(input: string) {
  return input.trim() ? destination(input, false) : ''
}

export function browserPreferences(value?: BrowserPreferences): BrowserPreferences {
  return {
    homepage: typeof value?.homepage === 'string' ? homepage(value.homepage) ?? '' : '',
    restore: value?.restore === true,
  }
}

export function destination(input: string, search = true) {
  const value = input.trim()
  if (!value) return
  if (/^https?:\/\//i.test(value)) return webAddress(value)?.href
  if (/^[\w+.-]+:/.test(value) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(value)) return
  if (/^[^\s/?#]+\.[^\s/?#]+|^(?:localhost|\[[\da-f:]+\])(?:[:/?#]|$)/i.test(value))
    return webAddress('https://' + value)?.href
  if (search) return 'https://www.bing.com/search?q=' + encodeURIComponent(value)
}
