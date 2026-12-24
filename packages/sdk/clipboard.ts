export async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    const field = document.createElement('textarea')
    field.style.cssText = 'position:fixed;left:-9999px'
    field.value = value
    const focused = document.activeElement as HTMLElement
    ;(document.querySelector('dialog:modal') || document.body).append(field)
    field.select()
    const ok = document.execCommand('copy')
    field.remove()
    focused?.focus({ preventScroll: true })
    return ok
  }
}
