type Listen = (fn: (data: { type: string; payload: any }) => void) => () => void
export interface SDK {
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
