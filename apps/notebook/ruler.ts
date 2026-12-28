export type Mark = { text: string; top: number }
export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

// Fit the nearest headings around the current section. A forward and backward
// pass separate close neighbours without pushing them past either end.
export function rulerLabels(marks: Mark[], active: number, height: number, total: number) {
  const gap = 21
  const capacity = Math.max(1, Math.floor((height - 12) / gap))
  const start = clamp(active - Math.floor(capacity / 2), 0, Math.max(0, marks.length - capacity))
  const end = Math.min(marks.length, start + capacity)
  const overview: number[] = []
  let y = -4
  for (let i = start; i < end; i++) {
    y = Math.max(y + gap, 10 + marks[i].top / total * (height - 20))
    overview[i] = y
  }
  y = height - 16
  for (let i = end - 1; i >= start; i--, y -= gap) {
    y = overview[i] = Math.min(y, overview[i])
  }

  return marks.slice(start, end).map(({ text }, i) => ({
    index: start + i, text, y: overview[start + i], current: start + i === active,
  }))
}
