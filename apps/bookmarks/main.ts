import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'

mountDesk(Screen, 'bookmarks', () => ({ items: [], gallery: false, icons: {} }))
