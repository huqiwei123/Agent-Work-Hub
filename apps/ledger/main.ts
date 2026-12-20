import { mountDesk } from '../../packages/sdk/desk'
import { initialBook } from './book'
import Screen from './Screen.vue'

mountDesk(Screen, 'ledger', initialBook)
