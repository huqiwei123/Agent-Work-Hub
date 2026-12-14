import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { useHub } from './store'
import '../../packages/ui/design.css'
import '../../packages/ui/app.css'
import './style.css'
const app = createApp(App)
app.use(createPinia())
app.config.errorHandler = (e) => useHub().fail(e)
app.mount('#root')
