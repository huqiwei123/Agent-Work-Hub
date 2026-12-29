import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Note } from './book'
import { foldKey } from './folding'

type Position = {
  top: number
  anchor?: number
  offset?: number
  body?: number
  title?: number
  folded?: number[]
}

// A private note only lives for one unlock. Never send its ID or position to the host.
const positions = new WeakMap<Note, Position | null>()

export function forgetPosition(note: Note) {
  positions.set(note, null)
  window.awh.request('notebook-position', { id: note.id, position: null })
}

function parsePosition(saved: string): Position | undefined {
  try {
    const value = JSON.parse(saved)
    if (!Number.isFinite(value?.top) || value.top < 0) return
    for (const key of ['body', 'title', 'anchor'])
      if (value[key] != null && (!Number.isSafeInteger(value[key]) || value[key] < 0)) return
    if (value.anchor != null && !Number.isFinite(value.offset)) return
    if (!Array.isArray(value.folded) || !value.folded.every(Number.isSafeInteger)) delete value.folded
    return value
  } catch {
    return
  }
}

export function trackPosition(
  page: { note: Note; selected: boolean; encrypted: boolean },
  scroll: HTMLElement, title: HTMLTextAreaElement, editor: Editor,
) {
  const { note, encrypted } = page
  const { view } = editor
  const { id } = note
  let caret: Pick<Position, 'body' | 'title'> = {}
  let restoredTop: number | undefined
  let layout: ResizeObserver | undefined
  let timer = 0
  let touched = false
  let folded: number[] = []

  function restore(position: Position) {
    if (position.folded?.length) {
      folded = position.folded
      view.dispatch(view.state.tr.setMeta(foldKey, folded))
    }
    const { body, title: heading } = position
    const focus = page.selected && !document.activeElement?.matches('input, textarea, [contenteditable=true]')
      && !document.querySelector('dialog[open]')
    if (heading != null) {
      title.setSelectionRange(heading, heading)
      caret = { title: title.selectionStart }
      if (focus) title.focus({ preventScroll: true })
    } else if (body != null) {
      const pos = view.state.doc.resolve(Math.min(body, view.state.doc.content.size))
      const selection = TextSelection.between(pos, pos)
      caret = { body: selection.head }
      view.dispatch(view.state.tr.setSelection(selection))
      if (focus) view.focus()
    }

    alignPage(position)
  }

  // Window bounds can settle after the editor mounts or the native window enters fullscreen.
  function alignPage({ top, anchor, offset }: Position) {
    layout?.disconnect()
    function align() {
      if (!scroll.clientHeight) return
      let target = top
      if (anchor != null && offset != null && anchor <= view.state.doc.content.size)
        target = scroll.scrollTop + view.coordsAtPos(anchor).top - scroll.getBoundingClientRect().top - offset
      scroll.scrollTop = target
      restoredTop = scroll.scrollTop
    }
    align()
    if (top > 0) {
      layout = new ResizeObserver(align)
      layout.observe(scroll)
      layout.observe(title.closest('article')!)
    }
  }

  function visiblePosition() {
    const position: Position = { top: scroll.scrollTop }
    if (position.top > 0) {
      const box = scroll.getBoundingClientRect()
      const hit = view.posAtCoords({ left: box.left + box.width / 2, top: box.top + 8 })
      if (hit && view.state.doc.resolve(hit.pos).parent.inlineContent) {
        position.anchor = hit.pos
        position.offset = view.coordsAtPos(hit.pos).top - box.top
      }
    }
    return position
  }
  function save() {
    clearTimeout(timer)
    timer = 0
    if (positions.get(note) === null || !scroll.clientHeight) return
    const position: Position = { ...visiblePosition(), ...caret }
    if (folded.length) position.folded = folded
    restoredTop = position.top
    positions.set(note, position)
    if (!encrypted) window.awh.request('notebook-position', { id, position })
  }
  function changed() {
    touched = true
    layout?.disconnect()
    if (!timer) timer = window.setTimeout(save, 100)
  }
  function bodyMoved() {
    if (caret.body === view.state.selection.head) return
    caret = { body: view.state.selection.head }
    changed()
  }
  function syncFolds() {
    const next = foldKey.getState(view.state)!.folded
    if (next === folded) return
    const toggled = next.length !== folded.length
    if (toggled || next.some((pos, i) => pos !== folded[i])) changed()
    folded = next
    // The tab can close before the next debounced scroll save.
    if (toggled) save()
  }
  function titleMoved() {
    if (document.activeElement !== title) return
    const index = title.selectionDirection === 'backward' ? title.selectionStart : title.selectionEnd
    if (caret.title === index) return
    caret = { title: index }
    changed()
  }
  function scrolled() {
    if (scroll.scrollTop === restoredTop) return
    changed()
  }
  function flush() {
    if (timer || scroll.scrollTop !== (restoredTop ?? 0)) save()
  }

  const cached = positions.get(note)
  let off: (() => void) | undefined
  if (cached) restore(cached)
  else if (!encrypted) {
    off = window.awh.listen(({ type, payload }) => {
      if (type !== 'notebook-position' || payload.id !== id || touched || positions.has(note)) return
      const position = parsePosition(payload.saved)
      if (!position) return
      positions.set(note, position)
      restore(position)
    })
    window.awh.request('notebook-position', { id })
  }
  const events = new AbortController()
  const { signal } = events
  scroll.addEventListener('scroll', scrolled, { signal })
  title.addEventListener('focus', titleMoved, { signal })
  title.addEventListener('selectionchange', titleMoved, { signal })
  editor.on('selectionUpdate', bodyMoved)
  editor.on('transaction', syncFolds)
  editor.on('focus', bodyMoved)
  window.addEventListener('blur', flush, { signal })
  window.addEventListener('pagehide', flush, { signal })
  function stop() {
    flush()
    off?.()
    layout?.disconnect()
    events.abort()
    editor.off('selectionUpdate', bodyMoved)
    editor.off('transaction', syncFolds)
    editor.off('focus', bodyMoved)
  }
  return { stop, navigate: changed, preserveLine: () => alignPage(visiblePosition()) }
}
