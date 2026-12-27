import { mapFromArgs, type Sheet, type Structure, type Theme, type Topic } from '../../packages/mindmap/map.ts'

export const createMapTool = 'xmind_create'

export function rowsOf(root: Topic, visibleOnly = false) {
  const rows: { item: Topic; parent?: Topic; depth: number }[] = []
  function visit(item: Topic, depth: number, parent?: Topic) {
    rows.push({ item, depth, parent })
    if (!visibleOnly || !item.folded) for (const child of item.children) visit(child, depth + 1, item)
  }
  visit(root, 0)
  return rows
}

export function moveTopic(sheet: Sheet, item: Topic, parent: Topic, before?: Topic) {
  const old = rowsOf(sheet.root).find(row => row.item === item)?.parent
  const branch = rowsOf(item)
  if (!old || before === item || branch.some(row => row.item === parent)) return false
  const depth = rowsOf(sheet.root).find(row => row.item === parent)!.depth
  if (depth + Math.max(...branch.map(row => row.depth)) >= 32) return false
  old.children.splice(old.children.indexOf(item), 1)
  if (!old.children.length) delete old.folded
  parent.children.splice(before ? parent.children.indexOf(before) : parent.children.length, 0, item)
  parent.folded = false
  return true
}

export const examples: { title: string; outline: string; structure?: Structure; theme?: Theme }[] = [
  { title: '大理旅行计划', outline: '出行准备\n  预订往返机票\n  轻便行李清单\n  查天气与防晒\n洱海骑行\n  龙龛码头看日出\n  磻溪村 S 弯\n  喜洲稻田\n古城漫游\n  人民路小店\n  床单厂市集\n  三月街赶集\n住宿选择\n  古城里的小院\n  双廊海景民宿\n当地美食\n  鲜花饼与烤乳扇\n  砂锅鱼\n  白族三道茶\n影像记录\n  苍山日落\n  海边的蓝调时刻\n  整理旅行手记' },
  { title: '产品规划', structure: '逻辑图', theme: '海洋', outline: '用户洞察\n  访谈\n  痛点排序\n产品设计\n  核心流程\n  原型验证\n交付\n  开发与测试\n  发布复盘' },
  { title: '团队架构', structure: '组织结构图', theme: '森林', outline: '产品组\n  用户研究\n  设计\n研发组\n  客户端\n  服务端\n运营组\n  内容\n  社区' },
  { title: '项目里程碑', structure: '时间轴', theme: '紫藤', outline: '一月 · 立项\n  确认目标\n二月 · 原型\n  用户测试\n三月 · 开发\n  集成验收\n四月 · 上线\n  复盘' },
  { title: '交付延期', structure: '鱼骨图', theme: '日落', outline: '需求\n  范围变化\n  评审不足\n资源\n  人员冲突\n  设备不足\n协作\n  信息滞后\n  依赖阻塞\n技术\n  估时偏差\n  环境差异' },
]

export function exampleSheet(index: number) {
  const sheet = mapFromArgs(examples[index])
  if (!index) sheet.root.children.forEach((child, i) => child.marker = ['🧳', '🚲', '🏯', '🏡', '🍜', '📷'][i])
  return sheet
}
