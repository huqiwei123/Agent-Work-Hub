import type { WidgetSummary } from '../../backend/widgetSummary'
import { isChecklist } from '../../packages/shared/widgets'
import type { AppInfo } from '../../packages/shared/model'

// The picker never opens an app or reads workspace data.
export function widgetPreview(app: AppInfo): WidgetSummary {
  if (isChecklist(app)) return {
    kind: 'checklist', done: 1, items: ['整理清单', '核对物品', '确认安排']
      .map((title, i) => ({ title, id: String(i), checked: i === 0 })),
  }
  if (!app.builtin) return { kind: 'local' }
  switch (app.id) {
    case 'notebook': return {
      kind: 'notebook', items: ['每周复盘', '旅行手记', '读书笔记'].map((title,i) => ({
        id: String(i), title, changed: Date.now() - i * 86400000,
      })),
    }
    case 'ideas': return {
      kind: 'ideas', total: 2, items: [
        { id: 'a', title: '让灵感随时落笔', type: '文字' },
        { id: 'b', title: '设计素材库', type: '链接' },
      ],
    }
    case 'reader': return {
      kind: 'reader', unread: 3, items: [
        { id: 'a', title: '搭建自己的自动化工作台', source: '效率周刊' },
        { id: 'b', title: '设计中的留白', source: '设计笔记' },
        { id: 'c', title: '开源项目精选', source: '代码周报' },
      ],
    }
    case 'whiteboard': return {
      kind: 'whiteboard', name: '产品构思', total: 5, box: { x: 0, y: 0, w: 400, h: 128 },
      shapes: [
        { kind: 'line', x: 120, y: 64, w: 170, h: -38, fill: 'none', stroke: '#607dae', path: '', text: '' },
        { kind: 'line', x: 120, y: 64, w: 170, h: 38, fill: 'none', stroke: '#607dae', path: '', text: '' },
        { kind: 'rect', x: 0, y: 32, w: 128, h: 64, fill: '#bfddff', stroke: '#5880ca', path: '', text: '产品设计' },
        { kind: 'sticky', x: 280, y: 0, w: 120, h: 52, fill: '#fff09e', stroke: '#c26b16', path: '', text: '核心功能' },
        { kind: 'sticky', x: 280, y: 76, w: 120, h: 52, fill: '#acf0d9', stroke: '#067866', path: '', text: '使用场景' },
      ],
    }
    case 'projects': return {
      kind: 'projects', project: '', name: '产品迭代', done: 6, total: 10, items: [
        { id: 'a', title: '确认交互原型', due: '', priority: '高' },
        { id: 'b', title: '编写发布说明', due: '', priority: '中' },
      ],
    }
    case 'ledger': return { kind: 'ledger', amounts: { income: 600000, expense: 162050, budget: 300000 }, total: 12 }
    case 'devtools': return { kind: 'devtools', favorites: [] }
    default: return { kind: 'local' }
  }
}
