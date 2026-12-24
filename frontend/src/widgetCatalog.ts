import { isFeed } from '../../packages/shared/feed'
import type { AppInfo } from '../../packages/shared/model'
import type { WidgetId } from '../../packages/shared/widgets'

export const sizes = { small: '小号', medium: '中号', large: '大号', xlarge: '超大号' }
export type Widget = {
  id: WidgetId
  title: string
  app: string
  size: keyof typeof sizes
  countdown?: number
}

export function catalog(apps: AppInfo[]) {
  const entries: Widget[] = []
  for (const app of apps) {
    if (!app.enabled) continue
    if (app.id === 'plan' && app.builtin) {
      entries.push(
        { id: 'plan:today', title: '今日待办', app: app.id, size: 'small' },
        { id: 'plan:month', title: '月历概览', app: app.id, size: 'medium' },
        { id: 'plan:agenda', title: '每周日程', app: app.id, size: 'large' }
      )
    } else if (app.builtin && app.id === 'routine') {
      entries.push(
        { id: 'routine:progress', title: '习惯进度', app: app.id, size: 'small' },
        { id: 'routine:today', title: '今日打卡', app: app.id, size: 'medium' },
        { id: 'routine:week', title: '每周习惯', app: app.id, size: 'large' }
      )
    } else if (isFeed(app)) {
      entries.push(
        { id: 'app:x-feed', title: '最新动态', app: app.id, size: 'medium' },
        { id: 'x-feed:latest', title: 'X 订阅动态', app: app.id, size: 'xlarge' }
      )
    } else {
      entries.push({
        id: `app:${app.id}`, title: app.name, app: app.id, size: 'medium',
        countdown: app.widget?.previewSeconds,
      })
      if (app.builtin && app.id === 'reader')
        entries.push({ id: 'reader:latest', title: '订阅速览', app: app.id, size: 'xlarge' })
    }
  }
  return entries
}
