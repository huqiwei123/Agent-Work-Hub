import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { copyOf, editingText, fail, notify } from '../../packages/sdk/desk'
import { importImage } from '../../packages/sdk/images'
import {
  alignMove, bindable, bounds, box, center, clamp, defaultSize, duplicate, end, fills, gridPoint, normalizePath, overlap,
  resolved, shape, strokes, transformBox, uuid, wire, type Boards, type Box, type Element, type Point, type Tool,
} from './scene'

type Gesture = {
  action: 'pan' | 'select' | 'move' | 'resize' | 'erase' | 'create'
  id: number; start: Point; reference: Point; camera: Point; before: Element[]; path: Point[]
  moved: boolean; handle: string; selection: string[]; frame: Box
}

export function useCanvas(data: Boards) {
  const board = computed(() => data.boards.find(b => b.id === data.current)!)
  const surface = ref<SVGSVGElement>()
  const size = ref({ w: 0, h: 0 })
  const tool = ref<Tool>('select')
  const ids = ref<string[]>([])
  const view = ref({ ...board.value.center })
  const zoom = ref(board.value.zoom)
  const hand = ref(false)
  const down = ref(false)
  const mark = ref<Box>()
  const guides = ref<ReturnType<typeof alignMove>['guides']>([])
  const snapTo = ref('')
  const edit = ref<{ id: string; text: string }>()
  const field = ref<HTMLTextAreaElement>()
  const undoStack = ref<Element[][]>([])
  const redoStack = ref<Element[][]>([])
  const pending = ref<Element[]>()
  const items = computed(() => resolved(pending.value || board.value.elements))
  const selected = computed(() => new Set(ids.value))
  const selection = computed(() => items.value.filter(e => selected.value.has(e.id)))
  const frame = computed(() => bounds(selection.value))
  const target = computed(() => items.value.find(el => el.id === snapTo.value))
  const shift = computed(() => ({ x: size.value.w / 2 - view.value.x * zoom.value, y: size.value.h / 2 - view.value.y * zoom.value }))
  const transform = computed(() => 'translate(' + shift.value.x + ' ' + shift.value.y + ') scale(' + zoom.value + ')')
  const viewport = computed(() => ({
    x: -shift.value.x / zoom.value, y: -shift.value.y / zoom.value, w: size.value.w / zoom.value, h: size.value.h / zoom.value,
  }))
  const minimap = computed(() => {
    const b = bounds([...items.value, viewport.value])
    return [b.x - 50, b.y - 50, b.w + 100, b.h + 100].join(' ')
  })
  const activeText = computed(() => items.value.find(el => el.id === edit.value?.id))
  const editStyle = computed(() => {
    const e = activeText.value!
    return {
      left: shift.value.x + e.x * zoom.value + 'px', top: shift.value.y + e.y * zoom.value + 'px',
      width: e.w + 'px', height: Math.max(e.h, e.size * 1.6 + 24) + 'px', fontSize: e.size + 'px',
      transform: 'scale(' + zoom.value + ')', textAlign: e.align,
      color: e.fill === 'none' && e.stroke === strokes[0] ? 'var(--ink)' : e.stroke,
      background: e.fill === 'none' ? 'var(--paper)' : e.fill,
    }
  })
  let drag: Gesture | undefined
  let saveTimer = 0
  let observer: ResizeObserver
  let localClipboard: Element[] = []
  let clipboardText = ''
  let last = { x: 0, y: 0 }

  function camera() {
    clearTimeout(saveTimer)
    board.value.center = { ...view.value }
    board.value.zoom = zoom.value
  }
  function restore() {
    ids.value = []
    undoStack.value = []
    redoStack.value = []
    view.value = { ...board.value.center }
    zoom.value = board.value.zoom
    edit.value = undefined
    clearTimeout(saveTimer)
    tool.value = 'select'
    cancel()
  }
  function locate(event: MouseEvent) {
    const rect = surface.value!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  function world(p: Point) {
    return { x: (p.x - shift.value.x) / zoom.value, y: (p.y - shift.value.y) / zoom.value }
  }
  function snap(n: number) { return data.snap ? gridPoint(n) : n }
  function changeZoom(to: number, point?: Point) {
    const z = clamp(to, .08, 5)
    if (point) {
      const p = world(point)
      view.value = { x: p.x - (p.x - view.value.x) * zoom.value / z, y: p.y - (p.y - view.value.y) * zoom.value / z }
    }
    zoom.value = z
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(camera, 220)
  }
  function fit(onlySelection = false) {
    const nodes = onlySelection ? selection.value : items.value
    const b = bounds(nodes)
    view.value = center(b)
    const ratio = Math.min((size.value.w - 170) / Math.max(b.w, 1), (size.value.h - 156) / Math.max(b.h, 1))
    changeZoom(nodes.length ? Math.min(ratio, 1.5) : 1)
  }
  function wheel(e: WheelEvent) {
    if (drag) return
    if (e.ctrlKey || e.metaKey || (!e.deltaX && Math.abs(e.deltaY) >= 70 && !e.shiftKey))
      changeZoom(zoom.value * Math.exp(-e.deltaY * (e.ctrlKey ? .009 : .0016)), locate(e))
    else {
      view.value.x += (e.shiftKey ? e.deltaY : e.deltaX) / zoom.value
      view.value.y += (e.shiftKey ? 0 : e.deltaY) / zoom.value
      clearTimeout(saveTimer)
      saveTimer = window.setTimeout(camera, 220)
    }
  }
  function apply(next: Element[], history = true) {
    if (history) {
      undoStack.value.push(board.value.elements)
      if (undoStack.value.length > 70) undoStack.value.shift()
      redoStack.value = []
    }
    board.value.elements = next
    board.value.updated = Date.now()
    const present = new Set(next.map(i => i.id))
    ids.value = ids.value.filter(id => present.has(id))
  }
  function undo(redo = false) {
    const stack = redo ? redoStack : undoStack
    const into = redo ? undoStack : redoStack
    const frame = stack.value.pop()
    if (!frame) return
    into.value.push(board.value.elements)
    apply(frame, false)
    ids.value = []
  }
  function change(patch: Partial<Element>) {
    apply(board.value.elements.map(el => ids.value.includes(el.id) && (!el.locked || patch.locked === false) ? { ...el, ...patch } : el))
  }
  function groupIds(keys: string[]) {
    const selected = new Set(keys)
    const groups = new Set(items.value.filter(e => selected.has(e.id) && e.group).map(e => e.group))
    return items.value.filter(e => selected.has(e.id) || (e.group && groups.has(e.group))).map(e => e.id)
  }
  function remove(rows: Element[], keys: string[]) {
    const live = resolved(rows)
    return live.filter(el => !keys.includes(el.id) || el.locked).map(el => ({
      ...el, from: el.from && keys.includes(el.from) ? undefined : el.from,
      to: el.to && keys.includes(el.to) ? undefined : el.to,
    }))
  }
  function erase() {
    if (!selection.value.length) return
    apply(remove(board.value.elements, ids.value))
  }
  function insert(elements: Element[]) {
    apply([...board.value.elements, ...elements])
    ids.value = elements.map(i => i.id)
    tool.value = 'select'
  }
  function duplicateSelection() { insert(duplicate(selection.value, 24, 24)) }
  function layer(front: boolean) {
    const others = board.value.elements.filter(e => !ids.value.includes(e.id))
    apply(front ? [...others, ...selection.value] : [...selection.value, ...others])
  }
  function align(axis: 'x' | 'y', middle = false) {
    const b = frame.value
    const side = axis === 'x' ? 'w' : 'h'
    apply(items.value.map(e => {
      if (!ids.value.includes(e.id) || e.locked || wire(e)) return e
      return { ...e, [axis]: b[axis] + (middle ? (b[side] - e[side]) / 2 : 0) }
    }))
  }
  function group() {
    const id = selection.value[0]?.group
    change({ group: id && selection.value.every(e => e.group === id) ? undefined : uuid() })
  }
  function editText(el?: Element) {
    if (!el || !bindable(el) || el.kind === 'image' || el.locked) return
    ids.value = [el.id]
    edit.value = { id: el.id, text: el.text }
    nextTick(() => { field.value?.focus(); field.value?.select() })
  }
  function finishText(cancelled = false) {
    const el = activeText.value
    const text = edit.value?.text
    if (!cancelled && el && text !== undefined && text !== el.text) {
      if (el.kind === 'text' && !text.trim()) erase()
      else change({ text, h: Math.max(el.h, field.value?.scrollHeight || 0) })
    } else if (el?.kind === 'text' && !el.text && !text?.trim()) erase()
    edit.value = undefined
  }
  function hit(p: Point, ignore = '') {
    return items.value.findLast(el => el.id !== ignore && bindable(el) && overlap(el, { ...p, w: 0, h: 0 }))
  }
  function nodeAt(event: MouseEvent) {
    return (event.target as HTMLElement).closest('[data-node]')?.getAttribute('data-node') || ''
  }
  function doubleClick(e: MouseEvent) {
    if (tool.value !== 'select') return
    const id = nodeAt(e)
    if (id) return editText(items.value.find(n => n.id === id))
    const p = world(locate(e))
    const el = shape('text', { x: p.x - 12, y: p.y - 20 })
    insert([el])
    editText(el)
  }
  function start(e: PointerEvent) {
    if (drag || e.button === 2 || !e.isPrimary) return
    e.preventDefault()
    if (edit.value) finishText()
    surface.value!.focus({ preventScroll: true })
    surface.value!.setPointerCapture(e.pointerId)
    const ref = locate(e)
    const p = world(ref)
    const handle = (e.target as HTMLElement).getAttribute('data-handle') || ''
    const node = items.value.find(el => el.id === nodeAt(e))
    drag = {
      action: 'select', id: e.pointerId, start: p, camera: { ...view.value }, reference: ref, before: items.value,
      path: [p], moved: false, handle, selection: e.shiftKey ? ids.value : [], frame: frame.value,
    }
    down.value = true
    if (e.button === 1 || hand.value || tool.value === 'pan') drag.action = 'pan'
    else if (tool.value === 'erase') {
      drag.action = 'erase'
      if (node && !node.locked) pending.value = remove(items.value, [node.id])
    } else if (tool.value !== 'select') {
      const el = shape(tool.value, { x: snap(p.x), y: snap(p.y) })
      if (wire(el)) {
        el.from = hit(p)?.id
        el.w = el.h = 0
      }
      if (el.kind === 'sticky') el.fill = fills[items.value.filter(i => i.kind === 'sticky').length % 6]
      if (el.kind === 'pen') normalizePath(el, [p, p])
      drag.action = 'create'
      pending.value = [...items.value, el]
      ids.value = []
    } else if (handle) drag.action = 'resize'
    else if (node) {
      const group = groupIds([node.id])
      if (e.shiftKey && ids.value.includes(node.id)) {
        ids.value = ids.value.filter(id => !group.includes(id))
        cancel()
        return
      }
      if (!ids.value.includes(node.id)) ids.value = [...drag.selection, ...group]
      drag.frame = frame.value
      drag.action = 'move'
    } else ids.value = drag.selection
  }
  function move(e: PointerEvent) {
    const q = locate(e)
    const p = last = world(q)
    const d = drag
    if (!d || e.pointerId !== d.id) return
    const dx = q.x - d.reference.x, dy = q.y - d.reference.y
    if (Math.hypot(dx, dy) > 2) d.moved = true
    if (!d.moved) return
    if (d.action === 'pan') {
      view.value = { x: d.camera.x - dx / zoom.value, y: d.camera.y - dy / zoom.value }
    } else if (d.action === 'select') {
      const b = mark.value = box(d.start, p)
      const found = d.before.filter(e => overlap(b, box(e, end(e))) && !e.locked).map(e => e.id)
      ids.value = groupIds([...d.selection, ...found])
    } else if (d.action === 'move') {
      const offset = { x: dx / zoom.value, y: dy / zoom.value }
      const { delta, guides: lines } = data.snap && !e.altKey
        ? alignMove(d.frame, offset, d.before.filter(n => !selected.value.has(n.id) && bindable(n)), zoom.value)
        : { delta: offset, guides: [] }
      guides.value = lines
      pending.value = d.before.map(el => {
        if (!selected.value.has(el.id) || el.locked) return el
        return { ...el, x: el.x + delta.x, y: el.y + delta.y,
          from: el.from && selected.value.has(el.from) ? el.from : undefined,
          to: el.to && selected.value.has(el.to) ? el.to : undefined }
      })
    } else if (d.action === 'create') {
      const el = pending.value!.at(-1)!
      if (wire(el)) {
        const anchor = hit(p, el.from)
        el.to = anchor?.id
        snapTo.value = el.to || ''
        el.w = snap(p.x) - el.x
        el.h = snap(p.y) - el.y
        if (e.shiftKey && !el.to) {
          if (Math.abs(el.w) > Math.abs(el.h)) el.h = 0
          else el.w = 0
        }
      } else if (el.kind === 'pen') {
        d.path.push(p)
        normalizePath(el, d.path)
      } else {
        const b = box({ x: snap(d.start.x), y: snap(d.start.y) }, { x: snap(p.x), y: snap(p.y) })
        if (e.shiftKey) b.w = b.h = Math.max(b.w, b.h)
        Object.assign(el, b, { w: Math.max(26, b.w), h: Math.max(26, b.h) })
      }
    } else if (d.action === 'erase') {
      const key = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node]')?.getAttribute('data-node')
      if (key) pending.value = remove(items.value, [key])
    } else if (d.action === 'resize') {
      const el = selection.value[0]
      if (el && wire(el) && ids.value.length === 1) {
        const original = d.before.find(i => i.id === el.id)!
        const a = d.handle === 'start'
        const bind = hit(p, a ? original.to : original.from)
        snapTo.value = bind?.id || ''
        const patch = a ? { x: p.x, y: p.y, w: end(original).x - p.x, h: end(original).y - p.y, from: bind?.id }
          : { w: p.x - original.x, h: p.y - original.y, to: bind?.id }
        pending.value = d.before.map(i => i.id === el.id ? { ...i, ...patch } : i)
      } else {
        const b = d.frame
        const left = d.handle.includes('w'), top = d.handle.includes('n')
        const w = Math.max(20, left ? end(b).x - snap(p.x) : snap(p.x) - b.x)
        let h = Math.max(20, top ? end(b).y - snap(p.y) : snap(p.y) - b.y)
        if (e.shiftKey || el?.kind === 'image') h = w * b.h / Math.max(1, b.w)
        const next = { x: left ? end(b).x - w : b.x, y: top ? end(b).y - h : b.y, w, h }
        pending.value = d.before.map(i => ids.value.includes(i.id) && !i.locked ? { ...i, ...transformBox(i, b, next) } : i)
      }
    }
  }
  function cancel() {
    drag = undefined
    mark.value = undefined
    guides.value = []
    pending.value = undefined
    down.value = false
    snapTo.value = ''
  }
  function finish(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return
    if (drag.action === 'pan') camera()
    if (drag.action === 'create') {
      const shape = pending.value!.at(-1)!
      if (wire(shape) && !drag.moved) {
        shape.w = 140
        shape.h = 0
      }
      if (!drag.moved && !wire(shape) && shape.kind !== 'pen') {
        const b = defaultSize(shape.kind)
        shape.x = snap(drag.start.x - b.w / 2)
        shape.y = snap(drag.start.y - b.h / 2)
      }
      apply(pending.value!)
      if (shape.kind !== 'pen') {
        ids.value = [shape.id]
        tool.value = 'select'
        if (shape.kind === 'text' || shape.kind === 'sticky') editText(shape)
      }
    } else if (pending.value) apply(pending.value)
    cancel()
  }
  async function addImages(files: File[], position = view.value) {
    const original = data.current
    const elements: Element[] = []
    try {
      for (const file of files) {
        const { src, w, h } = await importImage(file)
        if (original !== data.current) return
        const scale = Math.min(1, 450 / Math.max(w, h))
        const p = { x: position.x - w * scale / 2 + elements.length * 35, y: position.y - h * scale / 2 + elements.length * 35 }
        elements.push({ ...shape('image', p), src, w: w * scale, h: h * scale })
      }
      if (elements.length) insert(elements)
    } catch (e) { fail(e) }
  }
  function drop(e: DragEvent) {
    if (e.dataTransfer?.files.length) addImages(Array.from(e.dataTransfer.files), world(locate(e)))
    else {
      const text = e.dataTransfer?.getData('text/plain')
      if (text) insert([shape('sticky', world(locate(e)), text.slice(0, 12000))])
    }
  }
  function clip(e: ClipboardEvent) {
    if (editingText(e.target) || document.querySelector('dialog:modal') || !e.clipboardData) return
    if (e.type === 'paste') {
      const text = e.clipboardData.getData('text/plain')
      if (e.clipboardData.files.length) addImages(Array.from(e.clipboardData.files), last)
      else if (localClipboard.length && text === clipboardText) {
        insert(duplicate(localClipboard, 26, 26))
        localClipboard = selection.value
      } else if (text) insert([shape('sticky', last, text.slice(0, 12000))])
    } else if (selection.value.length) {
      localClipboard = copyOf(selection.value)
      clipboardText = localClipboard.map(el => el.text).filter(Boolean).join('\n') || 'AWH 白板 · ' + localClipboard.length + ' 个元素'
      e.clipboardData.setData('text/plain', clipboardText)
      if (e.type === 'cut') erase()
      notify('已复制 ' + localClipboard.length + ' 个元素')
    } else return
    e.preventDefault()
  }
  function choose(value: Tool) { tool.value = value; ids.value = [] }
  function key(e: KeyboardEvent) {
    const k = e.key.toLowerCase()
    if (editingText(e.target) || document.querySelector('dialog:modal') || e.isComposing) return
    const ctrl = e.metaKey || e.ctrlKey
    const tools: Record<string, Tool> = { v: 'select', h: 'pan', r: 'rect', n: 'sticky', a: 'arrow', p: 'pen', t: 'text', l: 'line', o: 'ellipse', d: 'diamond', e: 'erase' }
    if (k === 'escape') { cancel(); choose('select') }
    else if (drag) return
    else if (ctrl && k === 'z') undo(e.shiftKey)
    else if (ctrl && k === 'y') undo(true)
    else if (ctrl && k === 'a') ids.value = items.value.filter(el => !el.locked).map(el => el.id)
    else if (ctrl && k === 'd' && ids.value.length) duplicateSelection()
    else if (ctrl && k === 'g' && ids.value.length > 1) group()
    else if (k === 'delete' || k === 'backspace') erase()
    else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) hand.value = true
    else if (k === 'enter' && ids.value.length === 1 && !(e.target instanceof HTMLButtonElement)) editText(selection.value[0])
    else if (k === '0') fit()
    else if (k === '1') changeZoom(1)
    else if (k === '2' && ids.value.length) fit(true)
    else if (k === '=' || k === '+') changeZoom(zoom.value * 1.2)
    else if (k === '-') changeZoom(zoom.value / 1.2)
    else if (k.startsWith('arrow') && ids.value.length) {
      const n = e.shiftKey ? 10 : 1
      const x = k === 'arrowright' ? n : k === 'arrowleft' ? -n : 0
      const y = k === 'arrowdown' ? n : k === 'arrowup' ? -n : 0
      apply(items.value.map(el => el.locked || !ids.value.includes(el.id) ? el : { ...el, x: el.x + x, y: el.y + y }))
    } else if (!ctrl && tools[k]) choose(tools[k])
    else return
    e.preventDefault()
  }
  function release(e: KeyboardEvent | Event) { if (!(e instanceof KeyboardEvent) || e.code === 'Space') hand.value = false }
  function navigateMap(e: MouseEvent) {
    const svg = e.currentTarget as SVGSVGElement
    const pos = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    view.value = { x: pos.x, y: pos.y }
    camera()
  }
  onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
      size.value = { w: entry.contentRect.width, h: entry.contentRect.height }
    })
    observer.observe(surface.value!)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', release)
    window.addEventListener('copy', clip)
    window.addEventListener('cut', clip)
    window.addEventListener('paste', clip)
  })
  onUnmounted(() => {
    observer.disconnect()
    clearTimeout(saveTimer)
    window.removeEventListener('keydown', key)
    window.removeEventListener('keyup', release)
    window.removeEventListener('blur', release)
    window.removeEventListener('copy', clip)
    window.removeEventListener('cut', clip)
    window.removeEventListener('paste', clip)
  })
  return {
    board, surface, tool, ids, zoom, hand, down, mark, guides, target, edit, field, undoStack, redoStack,
    items, selection, frame, shift, transform, viewport, minimap, editStyle, changeZoom, fit, wheel,
    undo, change, group, erase, duplicateSelection, layer, align, finishText, editText, doubleClick,
    start, move, cancel, finish, addImages, drop, choose, navigateMap, restore, camera,
  }
}
