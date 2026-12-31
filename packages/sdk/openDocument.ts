import { onUnmounted } from 'vue'
import type { FileTool } from '../shared/office'
import { fail } from './desk'

export async function documentSource(id: string, bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice()))
  return id + ':' + Array.from(hash, n => n.toString(16).padStart(2, '0')).join('')
}

// The message may arrive before the host has made this view visible.
export function onDocument(app: FileTool, open: (file: {
  name: string
  bytes: Uint8Array
  source: string
}, current: () => boolean) => void | Promise<void>) {
  let visible = false
  let pending = ''
  let version = 0
  onUnmounted(() => { version++ })
  onUnmounted(window.awh.listen(async ({ type, payload }) => {
    if (type === 'app-visibility') visible = payload
    else if (type === app + '-open') {
      pending = payload
      version++
    } else return
    if (!visible || !pending) return
    const id = pending
    pending = ''
    const token = version
    const current = () => token === version
    try {
      const { name, bytes } = await window.awh.builtin('officeFile', id)
      const source = await documentSource(id, bytes)
      if (current()) await open({ name, bytes, source }, current)
    } catch (error) {
      if (current()) fail(error)
    }
  }))
}
