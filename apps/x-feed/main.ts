import { createApp } from 'vue'
import '../../packages/ui/design.css'
import '../../packages/ui/app.css'
import './style.css'
import Screen from './Screen.vue'
import { message, restore } from './state'

window.awh
  .read()
  .then((saved) => {
    createApp(Screen, { initial: restore(saved) }).mount('#app')
    window.awh.ready()
  })
  .catch((error) => {
    document.body.textContent = message(error)
  })
