import { parse as yamlParse, stringify as yamlStringify } from 'yaml'
import { parse as tomlParse, stringify as tomlStringify } from 'smol-toml'
import Papa from 'papaparse'
import { format as sqlFormat } from 'sql-formatter'
import { Cron } from 'croner'

export const jsonExample = '{"name":"AWH","version":1,"apps":[{"id":"plan","enabled":true},{"id":"reader","enabled":true}]}'
const lines = 'AWH\n  Vue  \nTypeScript\n\nVue\nAWH'
export const presets = {
  json: { sample: jsonExample, modes: ['格式化', '压缩', '键名排序', '树形视图'] },
  yaml: { sample: jsonExample, modes: ['JSON → YAML', 'YAML → JSON'] },
  toml: { sample: jsonExample, modes: ['JSON → TOML', 'TOML → JSON'] },
  csv: { sample: '[{"名称":"白板","类型":"创作"},{"名称":"记账","类型":"生活"}]', modes: ['JSON → CSV', 'CSV → JSON'] },
  sql: { sample: "select p.name,count(*) as total from projects p join tasks t on p.id=t.project_id where t.done=true group by p.name order by total desc", modes: ['SQL', 'MySQL', 'PostgreSQL', 'SQLite', 'SQL Server'] },
  cron: { sample: '0 9 * * 1-5', modes: ['本地时间', 'UTC'] },
  types: { sample: jsonExample, modes: ['TypeScript 类型'] },
  xml: { sample: '<apps><app id="plan"><name>工作规划</name></app><app id="reader"><name>信息订阅</name></app></apps>', modes: ['格式化', '压缩'] },
  base64: { sample: '你好，AWH 👋', modes: ['编码', '解码', 'URL 安全编码', 'URL 安全解码'] },
  url: { sample: '灵感收集 / AWH?tag=设计&sort=new', modes: ['编码组件', '解码组件', '编码网址', '解码网址'] },
  unicode: { sample: 'Hello 世界 🌏', modes: ['转义 Unicode', '还原 Unicode'] },
  html: { sample: '<button title="AWH">Vue & 数据</button>', modes: ['转义', '还原'] },
  hex: { sample: '你好 UTF-8!', modes: ['文本 → HEX', 'HEX → 文本'] },
  escape: { sample: 'line 1\n"hello"\\tools', modes: ['JSON 字符串转义', '还原'] },
  query: { sample: 'https://example.com/search?q=工具&sort=new&tag=app&tag=design', modes: ['解析 URL', '参数 → JSON', 'JSON → 参数'] },
  radix: { sample: '65535', modes: ['十进制', '二进制', '八进制', '十六进制'] },
  bytes: { sample: '1048576', modes: ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'KB', 'MB', 'GB'] },
  case: { sample: 'agent work hub\nAppSettingsCard', modes: ['camelCase', 'PascalCase', 'snake_case', 'kebab-case', 'UPPER_CASE', '大写', '小写'] },
  lines: { sample: lines, modes: ['去重', '去除空行', '每行去空格', '升序', '降序', '逆序', '行号', '合并为一行'] },
  count: { sample: 'AWH 工作台\nHello world 👋', modes: ['统计'] },
  replace: { sample: 'AWH\nI use AWH every day.', modes: ['全部替换', '首次替换'] },
  uuid: { sample: '', modes: ['标准', '大写', '无连字符'] },
}
export type Transform = keyof typeof presets
export type Options = { mode: number; indent: number; find: string; replacement: string; amount: number }
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
// The embedded Chromium and Node runtimes expose the original number token in the reviver.
const exact = JSON as JSON & { rawJSON(value: string): unknown; isRawJSON(value: unknown): boolean }
export const rawNumber = (value: unknown) => exact.isRawJSON(value)
export function parseExact(text: string) {
  return JSON.parse(text, (_key, value, context?: { source?: string }) =>
    typeof value === 'number' && context?.source ? exact.rawJSON(context.source) : value)
}
function decode(bytes: Uint8Array) {
  try { return decoder.decode(bytes) } catch { throw Error('解码结果不是有效的 UTF-8 文本') }
}
function b64(text: string, mode: number) {
  if (mode % 2 === 0) {
    const bytes = encoder.encode(text)
    let raw = ''
    for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384))
    return mode === 2 ? btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') : btoa(raw)
  }
  const value = mode === 3 ? text.replaceAll('-', '+').replaceAll('_', '/') : text
  let raw = ''
  try { raw = atob(value) } catch { throw Error('Base64 内容或填充无效') }
  return decode(Uint8Array.from(raw, c => c.charCodeAt(0)))
}
function types(value: unknown, depth: number): string {
  if (depth > 30) throw Error('JSON 层级过深')
  if (value === null) return 'null'
  if (Array.isArray(value)) {
    const choices = [...new Set(value.map(i => types(i, depth + 1)))]
    return 'Array<' + (choices.join(' | ') || 'unknown') + '>'
  }
  if (typeof value !== 'object') return typeof value
  const space = '  '.repeat(depth)
  return '{\n' + Object.entries(value).map(([k, v]) =>
    space + '  ' + (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + types(v, depth + 1)
  ).join('\n') + '\n' + space + '}'
}
function xml(input: string, compact: boolean, indent: number) {
  if (/<!ENTITY|<!DOCTYPE/i.test(input)) throw Error('不支持外部文档类型与实体')
  const doc = new DOMParser().parseFromString(input, 'application/xml')
  const invalid = doc.querySelector('parsererror')
  if (invalid) throw Error(invalid.textContent?.slice(0, 220) || 'XML 格式错误')
  function format(node: Element, n: number) {
    if (!node.childNodes.length || !node.children.length ||
      node.getAttribute('xml:space') === 'preserve' ||
      [...node.childNodes].some(c => c.nodeType === 4 || (c.nodeType === 3 && c.textContent?.trim()))) return
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) { child.remove(); continue }
      if (child instanceof Element) format(child, n + 1)
      if (!compact) node.insertBefore(doc.createTextNode('\n' + ' '.repeat((n + 1) * indent)), child)
    }
    if (!compact) node.appendChild(doc.createTextNode('\n' + ' '.repeat(n * indent)))
  }
  format(doc.documentElement, 0)
  return new XMLSerializer().serializeToString(doc)
}
function numberSystem(input: string, mode: number) {
  const text = input.trim().replace(/^[+-]/, '').toLowerCase()
  const prefix = ['', '0b', '0o', '0x'][mode]
  const raw = text.startsWith(prefix) ? text.slice(prefix.length) : text
  if (![/^\d+$/, /^[01]+$/, /^[0-7]+$/, /^[\da-f]+$/][mode].test(raw)) throw Error('请输入合法的' + presets.radix.modes[mode] + '整数')
  const n = BigInt(prefix + raw) * (input.trim().startsWith('-') ? -1n : 1n)
  return [10, 2, 8, 16].map((b, i) => presets.radix.modes[i] + '   ' + n.toString(b).toUpperCase()).join('\n\n')
}
function convertCase(text: string, mode: number) {
  if (mode >= 5) return mode === 5 ? text.toUpperCase() : text.toLowerCase()
  return text.split(/\r?\n/).map(line => {
    const parts = line.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(s => s.toLowerCase())
    if (mode <= 1) return parts.map((s,i) => i === 0 && !mode ? s : s[0].toUpperCase() + s.slice(1)).join('')
    if (mode === 4) return parts.join('_').toUpperCase()
    return parts.join(mode === 2 ? '_' : '-')
  }).join('\n')
}
function makeQuery(text: string, mode: number) {
  if (mode === 2) {
    const bag = JSON.parse(text)
    if (!bag || typeof bag !== 'object' || Array.isArray(bag)) throw Error('请输入 JSON 对象')
    const params = new URLSearchParams()
    for (const [k,v] of Object.entries(bag))
      for (const part of Array.isArray(v) ? v : [v]) params.append(k, String(part))
    return params.toString()
  }
  const url = URL.canParse(text) ? new URL(text) : undefined
  const params = url?.searchParams || new URLSearchParams(text)
  const map = Object.create(null)
  for (const [key,value] of params) {
    if (key in map) map[key] = Array.isArray(map[key]) ? [...map[key], value] : [map[key], value]
    else map[key] = value
  }
  if (mode === 1) return map
  if (!url) throw Error('请输入完整网址，或选择「参数 → JSON」')
  return { protocol: url.protocol, hostname: url.hostname, port: url.port, path: url.pathname, query: map, hash: url.hash }
}
export function transform(id: Transform, input: string, options: Options): string {
  const { mode, indent, find, replacement, amount } = options
  if (input.length > 1500000) throw Error('输入超过 150 万字符，请分段处理')
  if (!input && id !== 'uuid') return ''
  const json = (v: unknown) => JSON.stringify(v, null, indent)
  switch (id) {
    case 'json': {
      const value = parseExact(input)
      if (mode === 2) return JSON.stringify(value, (_, obj) => obj && typeof obj === 'object' && !Array.isArray(obj) && !rawNumber(obj)
        ? Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]])) : obj, indent)
      return mode === 1 ? JSON.stringify(value) : json(value)
    }
    case 'sql': {
      if (input.length > 100000) throw Error('单次最多格式化 10 万字符的 SQL')
      const languages = ['sql', 'mysql', 'postgresql', 'sqlite', 'transactsql'] as const
      return sqlFormat(input, { language: languages[mode], keywordCase: 'upper', tabWidth: indent })
    }
    case 'cron': {
      const pattern = input.trim()
      if (pattern.length > 320 || ![5,6].includes(pattern.split(/\s+/).length)) throw Error('请输入 5 段或 6 段 Cron 表达式')
      const timezone = mode ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone
      const dates = new Cron(pattern, { paused: true, timezone }).nextRuns(10)
      const display = new Intl.DateTimeFormat('zh-CN', { timeZone: timezone, dateStyle: 'full', timeStyle: 'medium' })
      return ['接下来 10 次 · ' + timezone, '', ...dates.map(d => display.format(d))].join('\n')
    }
    case 'types': return 'type Root = ' + types(JSON.parse(input), 0)
    case 'yaml': return mode ? json(yamlParse(input, { maxAliasCount: 25, uniqueKeys: true })) : yamlStringify(JSON.parse(input), { indent })
    case 'toml': return mode ? json(tomlParse(input)) : tomlStringify(JSON.parse(input))
    case 'csv': {
      if (mode) {
        const parsed = Papa.parse(input, { header: true, skipEmptyLines: 'greedy' })
        const err = parsed.errors.find(e => e.code !== 'UndetectableDelimiter')
        if (err) throw Error('CSV 格式错误 · ' + err.message)
        return json(parsed.data)
      }
      const values = JSON.parse(input)
      if (!Array.isArray(values) || !values.every(v => v && typeof v === 'object')) throw Error('请输入由对象或数组构成的 JSON 数组')
      return Papa.unparse(values, { escapeFormulae: true })
    }
    case 'xml': return xml(input, !!mode, indent)
    case 'base64': return b64(input, mode)
    case 'url': return [encodeURIComponent, decodeURIComponent, encodeURI, decodeURI][mode](input)
    case 'query': {
      const result = makeQuery(input, mode)
      return typeof result === 'string' ? result : json(result)
    }
    case 'unicode': return mode ? input.replace(/\\u([a-f\d]{4})/gi, (_,digits) => String.fromCharCode(parseInt(digits, 16))) :
      input.split('').map(c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0')).join('')
    case 'html': {
      if (!mode) return input.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
      const area = document.createElement('textarea')
      area.innerHTML = input.replaceAll('<','&lt;')
      return area.value
    }
    case 'hex': {
      if (!mode) return Array.from(encoder.encode(input), b => b.toString(16).padStart(2, '0')).join(' ')
      const text = input.replace(/0x|\s/g, '')
      if (!/^(?:[0-9a-f]{2})+$/i.test(text)) throw Error('HEX 必须是成对的十六进制数字')
      return decode(Uint8Array.from(text.match(/../g)!, n => parseInt(n, 16)))
    }
    case 'escape': {
      if (!mode) return JSON.stringify(input)
      const result = JSON.parse(input)
      if (typeof result !== 'string') throw Error('还原时请输入带双引号的 JSON 字符串')
      return result
    }
    case 'radix': {
      if (input.length > 100000) throw Error('整数位数超过 10 万位')
      return numberSystem(input, mode)
    }
    case 'bytes': {
      const factors = [1,1024,1024 ** 2,1024 ** 3,1024 ** 4,1000,1e6,1e9]
      const b = Number(input) * factors[mode]
      if (b < 0 || !Number.isFinite(b)) throw Error('请输入非负数字')
      return factors.map((n, i) => Number((b / n).toPrecision(10)) + ' ' + presets.bytes.modes[i]).join('\n')
    }
    case 'case': return convertCase(input, mode)
    case 'lines': {
      const lines = input.split(/\r?\n/)
      switch (mode) {
        case 0: return [...new Set(lines)].join('\n')
        case 1: return lines.filter(l => l.trim()).join('\n')
        case 2: return lines.map(l => l.trim()).join('\n')
        case 3: return lines.sort().join('\n')
        case 4: return lines.sort().reverse().join('\n')
        case 5: return lines.reverse().join('\n')
        case 6: return lines.map((l,i) => (i+1) + '. ' + l).join('\n')
        default: return lines.join(' ')
      }
    }
    case 'count': {
      const graphemes = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
      const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
      let chars = 0, count = 0
      for (const _ of graphemes.segment(input)) chars++
      for (const w of words.segment(input)) if (w.isWordLike) count++
      return ['字符（含表情）   ' + chars, '单词与分词   ' + count, '汉字   ' + (input.match(/\p{Script=Han}/gu) || []).length,
        '行数   ' + input.split(/\r?\n/).length, 'UTF-8 字节   ' + encoder.encode(input).length, 'UTF-16 码元   ' + input.length].join('\n\n')
    }
    case 'replace': {
      if (!find) return input
      if (!mode && input.length / find.length * Math.max(1, replacement.length) > 16000000) throw Error('替换结果可能过长')
      return mode ? input.replace(find, () => replacement) : input.replaceAll(find, () => replacement)
    }
    case 'uuid': {
      if (!Number.isInteger(amount) || amount < 1 || amount > 1000) throw Error('请输入 1–1000 的整数')
      return Array.from({ length: amount }, () => {
        const value = crypto.randomUUID()
        return mode === 0 ? value : mode === 1 ? value.toUpperCase() : value.replaceAll('-','')
      }).join('\n')
    }
  }
}
