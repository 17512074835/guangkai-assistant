/** 联网搜索适配层：支持用户自己配置的多个搜索 API（Key 只保存在本机 localStorage） */

export type SearchProviderId = 'tavily' | 'serper' | 'bocha' | 'bing' | 'searxng'

export interface SearchSettings {
  provider: SearchProviderId
  apiKey: string
  /** SearXNG 自建/公共实例地址（仅 provider=searxng 时使用） */
  endpoint: string
}

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

const STORAGE_KEY = 'gk-search-settings'

export const PROVIDER_LABELS: Record<SearchProviderId, string> = {
  searxng: 'SearXNG 公开实例（免 Key，默认）',
  tavily: 'Tavily（需 Key，结果更准，每月有免费额度）',
  serper: 'Serper（需 Key，Google 搜索结果）',
  bocha: '博查 Bocha（需 Key，中文搜索）',
  bing: 'Bing Web Search API（需 Key，微软）',
}

export const DEFAULT_SEARXNG_ENDPOINT = 'https://searxng.world'

export function loadSearchSettings(): SearchSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const j = JSON.parse(raw)
      return {
        provider: (['tavily', 'serper', 'bocha', 'bing', 'searxng'].includes(j.provider) ? j.provider : 'searxng') as SearchProviderId,
        apiKey: typeof j.apiKey === 'string' ? j.apiKey : '',
        endpoint: typeof j.endpoint === 'string' ? j.endpoint : '',
      }
    }
  } catch {
    /* ignore */
  }
  return { provider: 'searxng', apiKey: '', endpoint: DEFAULT_SEARXNG_ENDPOINT }
}

export function saveSearchSettings(s: SearchSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
}

export function clearSearchSettings(): void {
  localStorage.removeItem(STORAGE_KEY)
}

export function isSearchConfigured(s: SearchSettings = loadSearchSettings()): boolean {
  if (s.provider === 'searxng') return /^https?:\/\//.test((s.endpoint || DEFAULT_SEARXNG_ENDPOINT).trim())
  return s.apiKey.trim().length > 0
}

function timeoutFetch(url: string, init: RequestInit, ms = 20000): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer))
}

function explainHttpError(provider: SearchProviderId, status: number): Error {
  if (status === 401 || status === 403) return new Error(`搜索服务拒绝了请求（${status}）：请检查 ${PROVIDER_LABELS[provider]} 的 API Key 是否正确、是否还有额度`)
  if (status === 429) return new Error('搜索服务返回 429：请求太频繁或本月额度已用完，请稍后再试')
  return new Error(`搜索服务请求失败（HTTP ${status}）`)
}

/** 按配置调用搜索 API，返回前 N 条结果（标题 / 链接 / 摘要） */
export async function webSearch(query: string, settings?: SearchSettings, max = 5): Promise<SearchResult[]> {
  const s = settings ?? loadSearchSettings()
  if (!isSearchConfigured(s)) throw new Error('还没有配置搜索 API：请到「我的 → 答案核查设置」填写')
  const q = query.trim()
  if (!q) throw new Error('搜索关键词为空')

  try {
    if (s.provider === 'tavily') {
      const res = await timeoutFetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey.trim()}` },
        body: JSON.stringify({ query: q, max_results: max, search_depth: 'basic' }),
      })
      if (!res.ok) throw explainHttpError(s.provider, res.status)
      const data = await res.json()
      return (data?.results ?? []).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.content ?? '') }))
    }
    if (s.provider === 'serper') {
      const res = await timeoutFetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': s.apiKey.trim() },
        body: JSON.stringify({ q, num: max, hl: 'zh-cn', gl: 'cn' }),
      })
      if (!res.ok) throw explainHttpError(s.provider, res.status)
      const data = await res.json()
      return (data?.organic ?? []).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.link ?? ''), snippet: String(r.snippet ?? '') }))
    }
    if (s.provider === 'bocha') {
      const res = await timeoutFetch('https://api.bochaai.com/v1/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey.trim()}` },
        body: JSON.stringify({ query: q, count: max, summary: true }),
      })
      if (!res.ok) throw explainHttpError(s.provider, res.status)
      const data = await res.json()
      const list = data?.data?.webPages?.value ?? data?.webPages?.value ?? []
      return list.map((r: any) => ({ title: String(r.name ?? r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.summary ?? r.snippet ?? '') }))
    }
    if (s.provider === 'bing') {
      const url = `https://api.bing.microsoft.com/v7.0/search?q=${encodeURIComponent(q)}&count=${max}&mkt=zh-CN`
      const res = await timeoutFetch(url, { headers: { 'Ocp-Apim-Subscription-Key': s.apiKey.trim() } })
      if (!res.ok) throw explainHttpError(s.provider, res.status)
      const data = await res.json()
      return (data?.webPages?.value ?? []).map((r: any) => ({ title: String(r.name ?? ''), url: String(r.url ?? ''), snippet: String(r.snippet ?? '') }))
    }
    // searxng（公开实例免 Key；可在设置里换自建实例）
    const base = (s.endpoint.trim() || DEFAULT_SEARXNG_ENDPOINT).replace(/\/+$/, '')
    const res = await timeoutFetch(`${base}/search?q=${encodeURIComponent(q)}&format=json&language=zh-CN`, { headers: { Accept: 'application/json' } })
    if (!res.ok) throw explainHttpError(s.provider, res.status)
    const data = await res.json()
    return (data?.results ?? []).slice(0, max).map((r: any) => ({ title: String(r.title ?? ''), url: String(r.url ?? ''), snippet: String(r.content ?? '') }))
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw new Error('联网搜索超时，请检查网络后重试')
    throw e
  }
}
