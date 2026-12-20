import { contextBridge, ipcRenderer } from 'electron'
import type { SDK } from '../packages/sdk'
// Keep theme updates independent of when an app registers its SDK listeners.
ipcRenderer.on('awh-theme', (_, theme, reduce) => {
  if (document.documentElement && (theme === 'dark' || theme === 'light')) {
    document.documentElement.dataset.awhTheme = theme
    document.documentElement.toggleAttribute('data-awh-reduce', reduce === true)
  }
})
const bridge: SDK = {
  builtin: (action, data) => ipcRenderer.invoke('builtin', action, data),
  feed: (action, data) => ipcRenderer.invoke('feed', action, data),
  read: () => ipcRenderer.invoke('storage', 'read'),
  save: (data) => ipcRenderer.invoke('storage', 'write', data),
  ready: () => ipcRenderer.send('app-action', 'ready'),
  request: (action, data) => ipcRenderer.send('app-action', action, data),
  listen: (callback) => {
    const handle = (_: unknown, message: any) => callback(message)
    ipcRenderer.on('app-message', handle)
    return () => ipcRenderer.removeListener('app-message', handle)
  },
}
contextBridge.exposeInMainWorld('awh', bridge)
