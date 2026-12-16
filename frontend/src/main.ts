import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import Welcome from './Welcome.vue'
import { signedOut, useHub } from './store'
import '../../packages/ui/design.css'
import '../../packages/ui/app.css'
import '../../packages/ui/dialog.css'
import '../../packages/ui/main-inset.css'
import '../../packages/ui/scrollbars.css'
import './style.css'
import './preferences.css'
const app = createApp(signedOut ? Welcome : App)
app.use(createPinia())
app.config.errorHandler = (e) => useHub().fail(e)
app.mount('#root')
if (import.meta.hot && !signedOut) {
  import.meta.hot.on('awh:builtins', async () => {
    const hub = useHub()
    try {
      await hub.applyCatalog(await window.desktop.call('scan'))
    } catch (error) {
      hub.fail(error)
    }
  })
}
