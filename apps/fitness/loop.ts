import type { ObjectDirective } from 'vue'

const visible = new Set<HTMLElement>()
const pending = new Set<HTMLElement>()
const timers = new WeakMap<HTMLElement, number>()
let active = true
let viewing = false
let frame = 0
let lastExit = 0
let resume = 0

// Start one decoder per frame. Offscreen cards have no media element or source to load.
function startNext(now: number) {
  frame = 0
  const card = pending.values().next().value
  if (!card) return
  if (now < resume) {
    frame = requestAnimationFrame(startNext)
    return
  }
  pending.delete(card)
  let video = card.querySelector('video')
  if (!video) {
    video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.draggable = false
    video.src = card.dataset.src!
    card.append(video)
  }
  void video.play().catch(() => {}) // Scrolling out can interrupt play().
  if (pending.size) frame = requestAnimationFrame(startNext)
}

function release(card: HTMLElement, keepFrame = false) {
  const video = card.querySelector('video')
  if (!video) return
  // Keep a small still for the return trip, without retaining the decoder or original frames.
  if (keepFrame && video.readyState >= 2 && !card.querySelector('canvas')) {
    const still = document.createElement('canvas')
    const scale = 192 / Math.max(video.videoWidth, video.videoHeight)
    still.width = Math.round(video.videoWidth * scale)
    still.height = Math.round(video.videoHeight * scale)
    still.getContext('2d')?.drawImage(video, 0, 0, still.width, still.height)
    card.prepend(still)
  }
  video.remove()
  video.removeAttribute('src')
  video.load()
}

function update(card: HTMLElement) {
  clearTimeout(timers.get(card))
  if (visible.has(card) && active && !viewing && !document.hidden) {
    pending.add(card)
    if (!frame) frame = requestAnimationFrame(startNext)
  } else {
    pending.delete(card)
    const video = card.querySelector('video')
    if (!video) return
    video.pause()
    // A short reverse scroll can reuse the paused frame.
    timers.set(card, window.setTimeout(() => release(card, true), 250))
  }
}

const observer = new IntersectionObserver(entries => {
  let exited = false
  for (const { target, intersectionRatio } of entries) {
    const card = target as HTMLElement
    if (!card.isConnected) continue
    if (intersectionRatio >= 0.001) visible.add(card)
    else if (visible.delete(card)) exited = true
    else continue
    update(card)
  }
  // A fling can cross dozens of rows per second. Let the viewport settle before opening more files.
  if (exited) {
    const now = performance.now()
    if (now - lastExit < 110) resume = now + 100
    lastExit = now
  }
}, { threshold: 0.001 })

document.addEventListener('visibilitychange', () => visible.forEach(update))
export function setViewerOpen(open: boolean) {
  viewing = open
  visible.forEach(update)
}

window.awh.listen(({ type, payload }) => {
  if (type !== 'app-visibility') return
  active = payload
  visible.forEach(update)
})

export const vLoop: ObjectDirective<HTMLElement> = {
  mounted(card) { observer.observe(card) },
  beforeUnmount(card) {
    observer.unobserve(card)
    visible.delete(card)
    pending.delete(card)
    clearTimeout(timers.get(card))
    release(card)
  },
}
