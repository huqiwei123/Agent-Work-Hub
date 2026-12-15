import type { AppInfo } from '../../packages/shared/model'

export function cardPhoto(app: AppInfo | undefined, dark: boolean) {
  const images = app?.cardImages
  return dark ? (images?.dark ?? images?.light) : (images?.light ?? images?.dark)
}

export function tiltCard(event: PointerEvent) {
  if (event.pointerType !== 'mouse') return
  // Measure the stationary slot, never the tilted surface inside it.
  const slot = event.currentTarget as HTMLElement
  const { left, top, width, height } = slot.getBoundingClientRect()
  const axis = (fraction: number) => Math.max(-1, Math.min(1, fraction * 2 - 1))
  slot.style.setProperty('--tilt-x', String(axis((event.clientX - left) / width)))
  slot.style.setProperty('--tilt-y', String(axis((event.clientY - top) / height)))
}

export function resetCard(event: PointerEvent) {
  const slot = event.currentTarget as HTMLElement
  slot.style.removeProperty('--tilt-x')
  slot.style.removeProperty('--tilt-y')
}
