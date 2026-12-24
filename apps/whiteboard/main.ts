import { mountDesk } from '../../packages/sdk/desk'
import { newBoard } from './scene'

// Use the SDK's file-input fallback in this sandbox. No persistent disk handles.
Reflect.deleteProperty(window, 'showOpenFilePicker')
const { default: Screen } = await import('./Screen.vue')

mountDesk(Screen, 'whiteboard', () => {
  const board = newBoard('我的白板')
  return { boards: [board], current: board.id, grid: true, snap: false }
})
