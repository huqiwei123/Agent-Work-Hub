import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'

type Step = -1 | 1

export function useNavigation(
  back: () => boolean, forward: () => boolean, move: (step: Step) => void,
  position: () => number | undefined = () => undefined, blocked: () => boolean = () => false,
) {
  watch([back, forward, position, blocked], ([back, forward, position, blocked]) => {
    window.awh.request('navigation-state', { back, forward, position, blocked })
  }, { immediate: true })
  function travel(step: Step) {
    if (blocked() || !(step < 0 ? back() : forward()) || document.querySelector('dialog:modal')) return false
    move(step)
    return true
  }
  onUnmounted(window.awh.listen(({ type, payload }) => {
    if (type === 'navigate' && (payload === -1 || payload === 1)) travel(payload)
  }))
  return travel
}

// Only page coordinates live here. Returning undefined clears the trail (e.g. on lock).
export function usePageHistory<const T extends readonly (string | number | boolean | undefined)[]>(
  read: () => T | undefined,
  restore: (page: T) => void,
  options: {
    valid?: (page: T) => boolean
    blocked?: () => boolean
    samePage?: (a: T, b: T) => boolean
  } = {},
) {
  const pages = shallowRef<{ page: T; position: number }[]>([])
  const cursor = ref(-1)
  let position = 0
  const same = options.samePage ?? ((a, b) => a.length === b.length && a.every((value, i) => value === b[i]))
  watch(read, page => {
    if (!page) {
      pages.value = []
      cursor.value = -1
      return
    }
    const current = pages.value[cursor.value]
    if (current && same(current.page, page)) {
      current.page = page
      return
    }
    pages.value = [...pages.value.slice(0, cursor.value + 1), { page, position: position++ }].slice(-100)
    cursor.value = pages.value.length - 1
  }, { immediate: true, flush: 'post' })

  function adjacent(step: Step) {
    const current = pages.value[cursor.value]
    if (!current || options.blocked?.()) return -1
    for (let i = cursor.value + step; pages.value[i]; i += step) {
      const { page } = pages.value[i]
      if (!same(current.page, page) && (!options.valid || options.valid(page))) return i
    }
    return -1
  }
  const previous = computed(() => adjacent(-1))
  const next = computed(() => adjacent(1))
  return useNavigation(() => previous.value >= 0, () => next.value >= 0, step => {
    cursor.value = step < 0 ? previous.value : next.value
    restore(pages.value[cursor.value].page)
  }, () => pages.value[cursor.value]?.position, options.blocked)
}
