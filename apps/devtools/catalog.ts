import {
  ArrowLeftRight, Baseline, Binary, Braces, Brackets, CalendarClock, CaseSensitive, Code2, Columns3, Database, FileCode,
  FileDiff, FileJson, FileText, Fingerprint, HardDrive, Hash, Image, Link2, ListOrdered, Palette, QrCode,
  Regex, Replace, Table, TextCursorInput, Timer, Type, UnfoldHorizontal,
} from 'lucide-vue-next'
import type { Transform } from './transforms'

export type ToolId = Transform | 'regex' | 'diff' | 'markdown' | 'date' | 'qr' | 'color' | 'hash' | 'image'
export type Preferences = { favorites: ToolId[]; recent: ToolId[] }
export const groups = ['数据与格式', '编码与解码', '文本处理', '时间与数值', '生成与校验', '图像与颜色']
const definitions: [ToolId, string, string, number, typeof Braces][] = [
  ['json', 'JSON 格式化', '美化、压缩、键名排序、树形查看', 0, Braces],
  ['yaml', 'JSON ↔ YAML', '配置文件双向转换', 0, FileJson],
  ['toml', 'JSON ↔ TOML', '项目配置双向转换', 0, Database],
  ['csv', 'JSON ↔ CSV', '表格与数组互转', 0, Table],
  ['types', 'JSON → TypeScript', '从样例推导 TS 类型', 0, FileCode],
  ['sql', 'SQL 格式化', 'SQL、MySQL、PostgreSQL、SQLite 与 SQL Server', 0, Database],
  ['xml', 'XML 格式化', '格式化与压缩 XML', 0, Code2],
  ['base64', 'Base64', 'UTF-8 及 URL 安全编码', 1, Binary],
  ['url', 'URL 编解码', '网址与参数转义', 1, Link2],
  ['query', 'URL 解析', '拆分网址、转换查询参数', 1, Columns3],
  ['unicode', 'Unicode 转义', '还原与生成 Unicode 序列', 1, Type],
  ['hex', '文本 ↔ HEX', 'UTF-8 十六进制转换', 1, ArrowLeftRight],
  ['html', 'HTML 实体', 'HTML 特殊字符转义', 1, Brackets],
  ['escape', '字符串转义', '生成 JSON 字符串字面量', 1, UnfoldHorizontal],
  ['diff', '文本对比', '按行、按词、逐字符对比 Diff', 2, FileDiff],
  ['markdown', 'Markdown 预览', '实时排版与 HTML 源码', 2, FileText],
  ['case', '命名转换', '驼峰、下划线与大小写', 2, CaseSensitive],
  ['lines', '行处理', '排序、去重、去空行与编号', 2, ListOrdered],
  ['regex', '正则表达式', '实时匹配、高亮、捕获组与替换预览', 2, Regex],
  ['replace', '查找替换', '按原文查找与批量替换', 2, Replace],
  ['count', '字数统计', '字节、字符、分词和行数', 2, Baseline],
  ['cron', 'Cron 表达式', '预览接下来 10 次执行时间', 3, Timer],
  ['date', '时间戳转换', 'Unix 秒、毫秒、UTC 与本地时间', 3, CalendarClock],
  ['radix', '进制转换', '二、八、十、十六进制大整数', 3, Hash],
  ['bytes', '数据容量', '字节、KiB、MB、GB 与 TiB', 3, HardDrive],
  ['uuid', 'UUID 生成', '批量生成 UUID v4', 4, Fingerprint],
  ['qr', '二维码生成', '自定义颜色与容错率，导出 PNG', 4, QrCode],
  ['hash', '文件与文本校验', 'SHA-256 / 384 / 512 校验和', 4, TextCursorInput],
  ['image', '图片压缩与转换', '缩放尺寸，导出 PNG、JPEG、WebP', 5, Image],
  ['color', '颜色转换', 'HEX、RGB、HSL 与对比度', 5, Palette],
]
export const catalog = definitions.map(([id, title, description, index, icon]) => ({ id, title, description, category: groups[index], index, icon }))
export const toolFor = (id: ToolId) => catalog.find(tool => tool.id === id)!
export function detect(text: string): ToolId[] {
  if (!text.trim()) return ['json','diff','date','base64','uuid','image']
  const value = text.trim()
  try {
    if (/^[\[{]/.test(value) && JSON.parse(value)) return ['json','types','yaml','csv','toml']
  } catch { return ['json','escape'] }
  if (/^(select|with|create|insert|update|alter|delete)\s/i.test(value)) return ['sql','case','lines']
  if (/^[\d\s*,/?-]+$/.test(value) && [5,6].includes(value.split(/\s+/).length)) return ['cron','lines','count']
  if (/^\d{10}(\d{3})?$/.test(value)) return ['date','radix']
  if (/^#[a-f0-9]{3,8}$/i.test(value)) return ['color']
  if (/^https?:\/\//i.test(value)) return ['query','url','qr']
  if (/<[a-z][^>]*>/i.test(value)) return ['xml','html','escape']
  if (/^#{1,6}\s/.test(value)) return ['markdown','count']
  if (/\\u[0-9a-f]{4}/i.test(value)) return ['unicode','escape']
  if (/^[\d.]+$/.test(value)) return ['bytes','radix']
  if (/^[\w+/=-]{8,}$/.test(value)) return ['base64','hash','count']
  if (value.includes('\n')) return ['lines','diff','count','markdown','csv','yaml']
  return ['base64','count','case','qr','url','hash']
}
