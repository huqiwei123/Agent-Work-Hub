import { createApp, h, ref, type Component } from 'vue'
import '../ui/design.css'
import '../ui/app.css'
export async function mount(screen: Component, id: string, title: string) {
  const name = ref(title),
    data = ref<any[]>([]),
    error = ref('')
  async function save(rows: unknown[]) {
    try {
      const snapshot = JSON.parse(JSON.stringify(rows))
      await window.awh.save(snapshot)
      data.value = snapshot
      error.value = ''
      return true
    } catch (e) {
      error.value = String(e)
      return false
    }
  }
  try {
    const saved = await window.awh.read()
    const initial = (globalThis as { initialChecklist?: unknown[] }).initialChecklist
    if (saved == null && initial) await save(initial)
    else data.value = Array.isArray(saved) ? saved : []
    window.awh.listen(({ type, payload }) => {
      if (type === 'name') name.value = payload
      if (type === 'refresh') data.value = payload
    })
    createApp({
      render: () => [
        h(screen, { name: name.value, kind: id, items: data.value, save }),
        error.value && h('div', { class: 'toast' }, error.value),
      ],
    }).mount('#app')
    window.awh.ready()
  } catch (e) {
    document.body.textContent = '无法读取本地数据 · ' + String(e)
  }
}
