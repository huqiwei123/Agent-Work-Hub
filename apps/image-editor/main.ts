import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'
import './image.css'

void mountDesk(Screen, 'image-editor', () => ({ drafts: [] }))
