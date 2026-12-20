import { createApp } from 'vue'
import Screen from './Screen.vue'

document.documentElement.dataset.desk = 'vault'
createApp(Screen).mount('#app')
window.awh.ready()
