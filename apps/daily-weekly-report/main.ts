import { createApp } from 'vue'
import '../../packages/ui/app.css'
import '../../packages/ui/dialog.css'
import Screen from './Screen.vue'
import './style.css'

window.awh.read().then(saved => {
  const data = saved == null || (Array.isArray(saved) && !saved.length)
    ? { version: 1, entries: [], notes: {}, archive: [] } : saved
  if (typeof data !== 'object' || !('version' in data) || data.version !== 1)
    throw Error('无法识别数据版本，原有记录已保留')
  createApp(Screen, { initial: data }).mount('#app')
  window.awh.ready()
}).catch(error => {
  document.body.textContent = '无法读取每日周报 · ' + error.message
})
