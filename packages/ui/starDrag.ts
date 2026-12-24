import { computed, ref, shallowRef } from 'vue'
import './starDrag.css'

type Subscription = { star?: boolean }

export function useStarDrag(reveal?: () => void) {
  let pressed: Subscription | undefined
  const source = shallowRef<Subscription>()
  const over = ref(false)

  function starSource(item: Subscription) {
    return {
      class: 'star-source',
      draggable: true,
      // Scrolling between the press and dragstart can put another row under the pointer.
      onPointerdown() { pressed = item },
      onPointerup() { pressed = undefined },
      onDragstart(event: DragEvent) {
        if (!event.dataTransfer) return
        event.dataTransfer.effectAllowed = 'copy'
        source.value = pressed ?? item
        pressed = undefined
      },
      onDragend: endStar,
    }
  }
  function endStar() {
    source.value = undefined
    over.value = false
  }

  const starTarget = computed(() => ({
    class: ['star-drop', { 'star-dragging': !!source.value, 'star-over': over.value }],
    onDragover(event: DragEvent) {
      if (!source.value || !event.dataTransfer) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      over.value = true
    },
    onDragleave(event: DragEvent) {
      if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) over.value = false
    },
    onDrop(event: DragEvent) {
      if (!source.value) return
      event.preventDefault()
      source.value.star = true
      reveal?.()
      endStar()
    },
  }))
  return { starSource, starTarget }
}
