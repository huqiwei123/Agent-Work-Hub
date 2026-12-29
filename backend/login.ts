import { ipcRenderer } from 'electron'

// Only signal completed user gestures. The host reads the selection in its isolated world.
if (process.isMainFrame && (location.protocol === 'https:' || location.protocol === 'http:')) {
  let hadSelection = false
  function selectionChanged(canSelect: boolean) {
    const selected = window.getSelection()?.isCollapsed === false
    if (selected ? !canSelect : !hadSelection) return
    hadSelection = selected
    ipcRenderer.send('browser-selection')
  }
  window.addEventListener('mouseup', event => {
    if (event.isTrusted && event.button === 0) selectionChanged(true)
  }, true)
  window.addEventListener('keyup', event => {
    if (!event.isTrusted) return
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyA') selectionChanged(true)
    else if (/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Escape)$/.test(event.key))
      selectionChanged(event.shiftKey)
  }, true)
}

// This isolated preload exposes nothing to the website. Let the native prompt finish
// before the form navigates away, without cancelling or replaying its submission.
if (process.isMainFrame && location.protocol === 'https:') {
  window.addEventListener('submit', event => {
    const form = event.target
    if (!event.isTrusted || !navigator.userActivation.isActive || !(form instanceof HTMLFormElement)) return
    const submitter = event.submitter
    const action = submitter?.getAttribute('formaction') ?? form.getAttribute('action') ?? ''
    if (!URL.canParse(action, document.baseURI) || new URL(action, document.baseURI).protocol !== 'https:') return
    const fields = Array.from(form.elements).filter((el): el is HTMLInputElement =>
      el instanceof HTMLInputElement && !el.disabled &&
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    const passwords = fields.filter(el => el.type === 'password')
    if (passwords.length !== 1 || /one-time-code|new-password|cc-/.test(passwords[0].autocomplete)) return
    const password = passwords[0]
    const names = fields.slice(0, fields.indexOf(password)).filter(el =>
      ['text', 'email', 'tel'].includes(el.type) && !/one-time-code|cc-/.test(el.autocomplete))
    const account = names.find(el => el.autocomplete === 'username') ?? names.at(-1)
    if (ipcRenderer.sendSync('ask-login') === true)
      ipcRenderer.send('review-login', account?.value.trim() ?? '', password.value)
  }, true)
}
