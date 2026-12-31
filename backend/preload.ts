import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Desktop } from '../packages/sdk'
const bridge: Desktop = {
  call: async (action, ...args) => {
    if (action !== 'dropFiles' && action !== 'readChatFile') return ipcRenderer.invoke('host', action, ...args)
    // Resolve native paths only from File objects, never from renderer-supplied strings.
    async function source(file: File) {
      const path = webUtils.getPathForFile(file)
      if (!path && action === 'readChatFile' && file.size > 16 * 1024 ** 2) throw Error('附件超过 16 MiB')
      return path || { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
    }
    if (action === 'readChatFile') return ipcRenderer.invoke('host', action, await source(args[0] as File))
    const files = await Promise.all(Array.from(args[0] as File[], source))
    return ipcRenderer.invoke('host', action, files, args[1])
  },
  listen: (callback) => {
    const handle = (_: unknown, message: any) => callback(message)
    ipcRenderer.on('event', handle)
    return () => ipcRenderer.removeListener('event', handle)
  },
}
contextBridge.exposeInMainWorld('desktop', bridge)
