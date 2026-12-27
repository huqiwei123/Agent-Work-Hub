import { reactive } from 'vue'
import { parseFeed, publicHosts, publicId, username } from '../../packages/shared/feed.ts'
import { message } from './state.ts'

export const sourceKey = (id: string) => id.startsWith('public-') ? 'public' : /^\d+$/.test(id) ? 'api' : id
export class SourceUnavailable extends Error {}
type Issue = { reason: string; until: number; delay: number; retryAt: number }

export function createSources() {
  const issues = reactive(new Map<string, Issue>())
  const nextRequest = new Map<string, number>()
  const lastDenied = new Map<string, string>()

  function issue(id: string) {
    const key = sourceKey(id)
    if (key !== 'public') return issues.get(key)
    const blocked = publicHosts.map(host => issues.get(host) ?? issues.get(host + '/' + id))
    if (blocked.some(item => !item)) return
    return {
      reason: blocked.map(item => item!.reason).join('，'),
      until: Math.min(...blocked.map(item => item!.until)),
      retryAt: Math.min(...blocked.map(item => item!.retryAt)),
    }
  }

  async function request(key: string, action: 'public' | 'rss' | 'posts',
    data: { name?: string; host?: string; id?: string; since?: string }, manual = false) {
    const account = action === 'public' && data.name ? key + '/' + publicId(data.name) : key
    function check() {
      const item = issues.get(key) ?? issues.get(account)
      if (item && (manual ? item.retryAt : item.until) > Date.now()) {
        if (manual) item.until = item.retryAt
        throw new SourceUnavailable(item.reason)
      }
      return item
    }
    if (action === 'public') {
      check()
      const start = Math.max(Date.now(), nextRequest.get(key) || 0)
      nextRequest.set(key, start + 1000)
      if (start > Date.now()) await new Promise(resolve => setTimeout(resolve, start - Date.now()))
    }
    const previous = check()
    const result = await window.awh.feed(action, data)
    const failure = action === 'public' && /^\s*(?:<!doctype\s+html|<html\b)/i.test(result)
      ? { status: 0, message: '返回了网页，未提供 RSS', retryAt: 0 }
      : result.feedError
    const { status, retryAt = 0 } = failure || {}
    // A mirror can deny just one profile. Confirm with a different profile before pausing the host.
    const denied = lastDenied.get(key)
    lastDenied.delete(key)
    let scope = key
    if (action === 'public' && status === 403 && !retryAt && !issues.has(key)) {
      if (denied && denied !== account && (issues.get(denied)?.until ?? 0) > Date.now()) {
        issues.delete(denied)
      } else {
        lastDenied.set(key, account)
        scope = account
      }
    }
    if (account !== key) issues.delete(account)
    const credentials = [401, 402, 403].includes(status)
    const deniedTimeline = action === 'posts' && status === 403 && !retryAt
    if (!failure || deniedTimeline || (status && status < 500 && !credentials && status !== 429 && status !== 408)) {
      issues.delete(key)
      if (failure) throw Error(failure.message)
      return result
    }
    const label = action === 'public' ? key : action === 'posts' ? 'X API' : '自定义 RSS'
    const reason = label + ' ' + (action === 'public' && credentials ? '拒绝访问（HTTP ' + status + '）' : failure.message)
    const early = previous && previous.until > Date.now()
    const delay = early ? previous.delay : Math.min(previous ? previous.delay * 2 : 60000, 15 * 60000)
    const deadline = failure.configuration || (credentials && action !== 'public' && !retryAt) ? Infinity : retryAt
    const until = Math.max(deadline, early ? previous.until : Date.now() + delay)
    issues.set(scope, { reason, delay, until, retryAt: deadline })
    throw new SourceUnavailable(reason)
  }

  async function readPublic(input: string, manual = false) {
    const name = username(input)
    const errors: string[] = []
    for (const host of publicHosts) {
      try {
        const xml = await request(host, 'public', { host, name }, manual)
        return parseFeed(xml, publicId(name), host)
      } catch (e) {
        if (!(e instanceof SourceUnavailable)) errors.push(message(e))
      }
    }
    if (errors.length) throw Error([...new Set(errors)].join('，'))
    throw new SourceUnavailable(issue(publicId(name))!.reason)
  }

  return { request, readPublic, issue, reset: (id: string) => issues.delete(sourceKey(id)) }
}
