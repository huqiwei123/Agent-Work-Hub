import { contextBridge, ipcRenderer } from 'electron'
import type { Desktop } from '../packages/sdk'
const bridge: Desktop = {
  call: (action, ...args) => ipcRenderer.invoke('host', action, ...args),
  listen: (callback) => {
    const handle = (_: unknown, message: any) => callback(message)
    ipcRenderer.on('event', handle)
    return () => ipcRenderer.removeListener('event', handle)
  },
}
contextBridge.exposeInMainWorld('desktop', bridge)
