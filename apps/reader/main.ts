import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'

mountDesk(Screen, 'reader', () => ({
  feeds: [], items: [], interval: 0, size: 17, serif: false, newest: true, compact: false, muted: '',
}))
