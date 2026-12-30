import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'
import './pdf.css'

mountDesk(Screen, 'pdf', () => ({ records: {} }))
