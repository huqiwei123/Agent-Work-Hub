import type { Story } from './feeds'

export function visibleStories(items: Story[], muted: string) {
  const words = muted.toLowerCase().split(/[,，\n]+/).map(word => word.trim()).filter(Boolean)
  return items.filter(item => !words.some(word => item.title.toLowerCase().includes(word)))
}
