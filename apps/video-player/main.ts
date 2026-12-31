import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'
import './player.css'

void mountDesk(Screen, 'video-player', () => ({ positions: [] }))
