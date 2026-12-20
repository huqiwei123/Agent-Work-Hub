export const toolbarHeight = 58
export type BrowserCommand = 'back' | 'forward' | 'stop' | 'reload' | 'home' | 'clear' | { url: string }
export type BrowserState = { url: string; back: boolean; forward: boolean; loading: boolean; error: string }
export type Login = { origin: string; username: string; password: string }

export function webAddress(value: string) {
  if (typeof value !== 'string' || value.length > 16384 || !URL.canParse(value)) return
  const url = new URL(value)
  if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url
}

export function destination(input: string) {
  const value = input.trim()
  if (!value) return
  if (/^https?:\/\//i.test(value)) return webAddress(value)?.href
  if (/^[\w+.-]+:/.test(value) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(value)) return
  if (/^[^\s/?#]+\.[^\s/?#]+|^(?:localhost|\[[\da-f:]+\])(?:[:/?#]|$)/i.test(value))
    return webAddress('https://' + value)?.href
  return 'https://www.bing.com/search?q=' + encodeURIComponent(value)
}
