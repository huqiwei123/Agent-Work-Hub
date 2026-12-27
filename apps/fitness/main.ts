import { mountDesk } from '../../packages/sdk/desk'
import { initialFitness } from './fitness'
import Screen from './Screen.vue'
import './style.css'

mountDesk(Screen, 'fitness', initialFitness)
