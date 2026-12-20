import { mountDesk } from '../../packages/sdk/desk'
import { newBoard } from './scene'
import Screen from './Screen.vue'

mountDesk(Screen, 'whiteboard', () => {
  const board = newBoard('我的白板')
  return { boards: [board], current: board.id, grid: true, snap: false }
})
