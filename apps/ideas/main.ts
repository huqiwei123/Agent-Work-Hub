import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'

mountDesk(Screen, 'ideas', () => ({ items: [], folders: [], layout: 'list', order: '最近收集' }))
