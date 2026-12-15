export function chatEndpoint(address: string) {
  const input = address.trim()
  if (!URL.canParse(input)) throw Error('请填写有效的模型请求地址')
  const url = new URL(input)
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw Error('请使用 HTTPS 或本机地址')
  if (url.username || url.password) throw Error('请单独填写 API Key')

  if (url.origin === 'https://api.deepseek.com' && ['/', '/v1', '/v1/'].includes(url.pathname)) {
    url.pathname = url.pathname === '/' ? '/chat/completions' : '/v1/chat/completions'
    return url.href
  }
  return input
}
