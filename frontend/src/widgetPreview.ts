import type { WidgetSummary } from '../../backend/widgetSummary'
import { isChecklist, type WidgetId } from '../../packages/shared/widgets'
import type { AppInfo } from '../../packages/shared/model'

// The picker never opens an app or reads workspace data.
export function widgetPreview(app: AppInfo, widget?: WidgetId): WidgetSummary {
  if (isChecklist(app)) return {
    kind: 'checklist', done: 1, items: ['整理清单', '核对物品', '确认安排']
      .map((title, i) => ({ title, id: String(i), checked: i === 0 })),
  }
  if (!app.builtin) return { kind: 'local' }
  if (app.id === 'reader') {
    const samples = [
      { name: '少数派', url: 'https://sspai.com/feed', titles: ['给信息流做减法，留出一段专注阅读的时间', '我的桌面整理手记', '让常用工具触手可及', '从零开始搭建个人知识库'] },
      { name: 'OpenAI News', url: 'https://openai.com/news/rss.xml', titles: ['从一个问题开始，探索智能体的工作方式', '图像与文字的多模态理解', '开发者工具入门', '用模型整理研究资料'] },
      { name: 'GitHub Blog', url: 'https://blog.github.com/feed/', titles: ['自动整理开源项目的每周更新', '高效协作的代码审查习惯', '从本地开发到持续集成', '如何写一份清晰的项目说明'] },
    ]
    const sources = samples.map(({ name, url, titles }, i) => ({
      id: String(i), name, url, group: '', icon: undefined, unread: i + 1,
      items: titles.slice(0, widget === 'reader:latest' ? 10 : 3).map((title, j) => ({ id: String(j), title, read: j > i, time: Date.now() - (j * 4 + i + 1) * 3600000 })),
    }))
    return { kind: 'reader', sources, unread: 6 }
  }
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
