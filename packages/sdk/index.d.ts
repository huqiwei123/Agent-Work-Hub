type Listen = (fn: (data: { type: string; payload: any }) => void) => () => void
export interface SDK {
  feed: (action: 'status' | 'lookup' | 'posts' | 'rss' | 'open' | 'forget', data?: unknown) => Promise<any>
  read: () => Promise<unknown>
  save: (data: unknown) => Promise<void>
  ready: () => void
  request: (action: string, data?: unknown) => void
  listen: Listen
}
export interface Desktop {
  call: (action: string, ...args: any[]) => Promise<any>
  listen: Listen
}
declare global {
  interface Window {
    desktop: Desktop
    awh: SDK
  }
}
