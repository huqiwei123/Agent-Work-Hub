export interface Match { start: number; end: number; captures: (string | undefined)[] }
export type RegexOutput = { matches: Match[]; output: string; error?: string }
type Job = { text: string; pattern: string; flags: string; replacement: string }

function evaluate({ text, pattern, flags, replacement }: Job): RegexOutput {
  const re = new RegExp(pattern, flags)
  const all = re.global ? text.matchAll(re) : [re.exec(text)]
  const matches: Match[] = []
  let size = 0
  for (const match of all) {
    if (!match) break
    if (matches.length === 500) throw Error('匹配超过 500 项，请缩小范围')
    const start = match.index!
    for (const value of match) size += value?.length || 0
    if (size > 1000000 || match.length > 65) throw Error('捕获内容过多，请简化表达式')
    matches.push({ start, end: start + match[0].length, captures: match.slice(1) })
  }
  const tokens = replacement.match(/\$(?:[$&\x60']|\d{1,2}|<[^>]+>)/g) || []
  const max = text.length + matches.length * (replacement.length + tokens.length * text.length)
  if (max > 8000000) throw Error('替换结果可能过长，请减少匹配项或引用')
  return { matches, output: text.replace(re, replacement) }
}

self.onmessage = (event: MessageEvent<Job>) => {
  try { self.postMessage(evaluate(event.data)) }
  catch (e) { self.postMessage({ error: (e as Error).message, matches: [], output: '' }) }
}
