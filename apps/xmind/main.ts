import { mountDesk } from '../../packages/sdk/desk'
import Screen from './Screen.vue'
import { exampleSheet } from './map'
import './xmind.css'

mountDesk(Screen, 'xmind', () => {
  const sheet = exampleSheet(0)
  return { sheets: [sheet], current: sheet.id }
})
