import { onUnmounted } from 'vue'

export type WidgetAction = { action: string; id?: string; project?: string }

export function onWidget(handle: (action: WidgetAction) => void) {
  const off = window.awh.listen(({ type, payload }) => {
    // A form left open in this tab takes precedence over a widget shortcut.
    if (type === 'widget-open' && !document.querySelector('dialog[open]')) handle(payload)
  })
  onUnmounted(off)
}
