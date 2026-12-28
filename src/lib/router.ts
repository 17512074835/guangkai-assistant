/** v1.2 应用路由与状态记忆（hash 路由 + 内存栈 + sessionStorage）
 *  - navigate(path, params) 压栈并写入 history（浏览器/系统返回手势可用）
 *  - 每个路由实例保存滚动位置与 UI 状态，返回时恢复
 *  - 每个一级页面保留独立浏览位置（最低一层历史条目）
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { parentOf } from './nav'

export interface RouteState {
  path: string
  params: Record<string, string>
  key: string
}

interface Entry extends RouteState { scroll: number }

const STORE_KEY = 'gk-router-v12'
const UI_KEY = 'gk-ui-v12'
const PRIMARY_KEY = 'gk-primary-v12'
const PRIMARY_SCROLL_KEY = 'gk-primary-scroll-v12'

let seq = 0
const newId = () => `r${Date.now().toString(36)}${(++seq).toString(36)}`

/** v1.4.2：是否为 Supabase 认证回跳 hash（#access_token=… 或 #refresh_token=…&type=recovery 等）——不是路由 */
export function isAuthCallbackHash(hash: string): boolean {
  const h = hash || ''
  if (!h.startsWith('#')) return false
  if (h.startsWith('#/')) return false
  return /(?:^#|&)(access_token|refresh_token)=/.test(h)
}

/** v1.4.4：认证回跳失败 hash（#error=access_denied&error_code=otp_expired&error_description=…）也一样不是路由，要保留给 App 提示「链接已过期」 */
export function isAuthErrorHash(hash: string): boolean {
  const h = hash || ''
  if (!h.startsWith('#') || h.startsWith('#/')) return false
  return /(?:^#|&)error(_code|_description)?=/.test(h)
}

/** v1.4.4：解析认证错误 hash，返回可读中文提示（无错误返回 null） */
export function authErrorHashMessage(hash: string): string | null {
  if (!isAuthErrorHash(hash)) return null
  const p = new URLSearchParams((hash || '').replace(/^#\/?/, ''))
  const code = (p.get('error_code') || p.get('error') || '').toLowerCase()
  const desc = p.get('error_description') || ''
  if (code === 'otp_expired' || code === 'access_denied' || /expired|invalid/i.test(desc)) {
    return '这个邮件链接已失效（可能过期或用过）。请回到「忘记密码」重新发送一封，或回登录页重新登录。'
  }
  return desc ? `登录链接打开失败：${desc}` : '登录链接打开失败，请回登录页重新操作。'
}

function parseHash(hash: string): RouteState | null {
  const h = (hash || '').replace(/^#\/?/, '')
  if (!h) return null
  const [p, q] = h.split('?')
  const params: Record<string, string> = {}
  if (q) for (const [k, v] of new URLSearchParams(q)) { if (k !== 'p') params[k] = v }
  return { path: p.replace(/\/+$/, '') || 'home', params, key: newId() }
}

function toHash(path: string, params: Record<string, string>): string {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && k !== 'p') q.set(k, String(v))
  const qs = q.toString()
  return `#/${path}${qs ? '?' + qs : ''}`
}

function sameRoute(a: { path: string; params: Record<string, string> }, b: { path: string; params: Record<string, string> }): boolean {
  return a.path === b.path && JSON.stringify(a.params) === JSON.stringify(b.params)
}

interface RouterState {
  entries: Entry[]
  index: number
  primary: Record<string, { path: string; params: Record<string, string> }>
  primaryScroll: Record<string, number>
  /** v1.4.0：本次路由变化的方向（返回/切换一级页时不播进场动画，消除闪屏） */
  dir: NavDir
}

export type NavDir = 'forward' | 'back' | 'replace' | 'tab'

function readScroll(key: string): number {
  try { const v = sessionStorage.getItem('gk-scroll-' + key); return v ? Number(v) || 0 : 0 } catch { return 0 }
}

function loadPersisted(): RouterState | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    if (!raw) return null
    const j = JSON.parse(raw) as RouterState
    if (!j || !Array.isArray(j.entries) || j.entries.length === 0 || typeof j.index !== 'number') return null
    return { entries: j.entries.map((e) => ({ ...e, key: e.key || newId(), scroll: readScroll(e.key || '') || e.scroll || 0 })), index: Math.min(Math.max(0, j.index), j.entries.length - 1), primary: j.primary || {}, primaryScroll: (() => { try { return JSON.parse(sessionStorage.getItem(PRIMARY_SCROLL_KEY) || '{}') as Record<string, number> } catch { return {} } })(), dir: 'replace' as NavDir }
  } catch { return null }
}

let state: RouterState = (() => {
  if (typeof window === 'undefined') return { entries: [{ path: 'home', params: {}, key: newId(), scroll: 0 }], index: 0, primary: {}, primaryScroll: {}, dir: 'replace' as NavDir }
  // v1.4.2：Supabase 邮件确认 / 找回密码回跳会把 #access_token=…&refresh_token=… 放在 hash 里——这不是路由，保留原样交给 App 处理（不能在这里被 parseHash 当成路径、被 replaceState 冲掉）
  if (isAuthCallbackHash(window.location.hash) || isAuthErrorHash(window.location.hash)) return { entries: [{ path: 'home', params: {}, key: newId(), scroll: 0 }], index: 0, primary: {}, primaryScroll: {}, dir: 'replace' as NavDir }
  const fromHash = parseHash(window.location.hash)
  if (fromHash) return { entries: [{ ...fromHash, scroll: 0 }], index: 0, primary: {}, primaryScroll: {}, dir: 'replace' as NavDir }
  return loadPersisted() ?? { entries: [{ path: 'home', params: {}, key: newId(), scroll: 0 }], index: 0, primary: {}, primaryScroll: {}, dir: 'replace' as NavDir }
})()

const listeners = new Set<() => void>()
function emit(): void {
  state = { ...state, entries: [...state.entries] }
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify({ entries: state.entries.map((e) => ({ ...e, scroll: e.scroll })), index: state.index, primary: state.primary, primaryScroll: state.primaryScroll }))
    sessionStorage.setItem(PRIMARY_KEY, JSON.stringify(state.primary))
  } catch { /* ignore */ }
  listeners.forEach((l) => l())
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function snapshot(): RouterState { return state }

export function currentEntry(): Entry {
  return state.entries[state.index] ?? state.entries[0]
}

export function routeKeyOf(r: { path: string; params: Record<string, string> }): string {
  const keys = Object.keys(r.params).sort()
  if (!keys.length) return r.path
  return r.path + '?' + keys.map((k) => `${k}=${r.params[k]}`).join('&')
}

let started = false
export function startRouter(): void {
  if (started || typeof window === 'undefined') return
  started = true
  // v1.4.2：认证回跳 hash（邮件确认 / 找回密码）不能被改写成 #/home，保留给 App 读取 token
  if (!isAuthCallbackHash(window.location.hash) && !isAuthErrorHash(window.location.hash)) {
    window.history.replaceState({ gkKey: currentEntry().key }, '', toHash(currentEntry().path, currentEntry().params))
  }
  window.addEventListener('popstate', (ev) => {
    const st = (ev.state || {}) as { gkKey?: string }
    let idx = -1
    if (st.gkKey) idx = state.entries.findIndex((e) => e.key === st.gkKey)
    if (idx < 0) {
      const h = parseHash(window.location.hash)
      if (h) idx = state.entries.findIndex((e) => sameRoute(e, h))
    }
    if (idx < 0) {
      // 浏览器里出现了一个栈里没有的 hash 路由（手动改地址栏、外部链接、前进到未记录的条目）→ 追加为一条新记录
      const h = parseHash(window.location.hash)
      if (h) {
        const entry: Entry = { path: h.path, params: h.params, key: h.key, scroll: 0 }
        state.entries = [...state.entries.slice(0, state.index + 1), entry]
        state.index = state.entries.length - 1
        window.history.replaceState({ gkKey: entry.key }, '', toHash(entry.path, entry.params))
        emit()
        window.scrollTo(0, 0)
      }
      return
    }
    const prevIdx = state.index
    state.index = idx
    state.dir = idx < prevIdx ? 'back' : idx > prevIdx ? 'forward' : 'replace'
    emit()
    const e = state.entries[idx]
    // 恢复该条目的滚动位置（异步内容加载后补帧）
    let tries = 0
    const y = readScroll(e.key) || e.scroll || 0
    const apply = () => {
      try { window.scrollTo(0, y) } catch { /* ignore */ }
      tries += 1
      if (tries < 8 && Math.abs(window.scrollY - y) > 8) window.setTimeout(apply, 120 + tries * 60)
    }
    if (y > 0) requestAnimationFrame(apply)
  })
  window.addEventListener('beforeunload', () => { saveScroll(currentEntry()) })
  const cur = currentEntry()
  const y = readScroll(cur.key) || cur.scroll
  if (y > 0) requestAnimationFrame(() => window.scrollTo(0, y))
}

/** 保存当前条目的滚动位置 */
export function saveScroll(entry: Entry = currentEntry(), y: number = (typeof window !== 'undefined' ? window.scrollY : 0)): void {
  entry.scroll = y
  try { sessionStorage.setItem('gk-scroll-' + entry.key, String(y)) } catch { /* ignore */ }
  // 一级页面根路由：额外记录该一级页面的浏览位置（切底部导航回来时恢复）
  const p = entry.path.split('/')
  if (p.length === 1) { state.primaryScroll[p[0]] = y; try { sessionStorage.setItem(PRIMARY_SCROLL_KEY, JSON.stringify(state.primaryScroll)) } catch { /* ignore */ } }
}

export interface NavigateOpts { replace?: boolean; /** 切换底部一级导航 */ tab?: boolean }

export function navigate(path: string, params: Record<string, any> = {}, opts: NavigateOpts = {}): void {
  const clean: Record<string, string> = {}
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== null && v !== '') clean[k] = String(v)
  const cur = currentEntry()
  if (sameRoute(cur, { path, params: clean }) && !opts.replace) return
  saveScroll(cur)
  const primaryKey = cur.path.split('/')[0]
  state.primary[primaryKey] = { path: cur.path, params: cur.params }
  const entry: Entry = { path, params: clean, key: newId(), scroll: 0 }
  if (opts.replace) {
    state.entries = [...state.entries.slice(0, state.index), entry, ...state.entries.slice(state.index + 1)]
  } else {
    state.entries = [...state.entries.slice(0, state.index + 1), entry]
    state.index = state.entries.length - 1
  }
  if (typeof window !== 'undefined') {
    const h = toHash(path, clean)
    if (opts.replace) window.history.replaceState({ gkKey: entry.key }, '', h)
    else window.history.pushState({ gkKey: entry.key }, '', h)
  }
  state.dir = opts.tab ? 'tab' : opts.replace ? 'replace' : 'forward'
  emit()
  if (typeof window !== 'undefined') {
    // 一级页面根路由：恢复该一级页面上次保存的浏览位置（若无则为 0）
    const pc = path.split('/')
    const y = pc.length === 1 ? (state.primaryScroll[pc[0]] ?? 0) : 0
    window.scrollTo(0, y)
  }
}

/** 返回上一级：
 *  - 历史栈里有上一页 → 浏览器后退（保留滚动位置与筛选状态；浏览器前进/手机返回手势同一条路径）
 *  - 没有上一页（直接打开/刷新在深层页面）→ 回到当前页面的父级（parentOf），父级为空则回到所属一级页面根；
 *    一律不默认跳回首页。
 */
export function back(fallbackPath?: string, fallbackParams: Record<string, any> = {}): void {
  if (state.index > 0) {
    saveScroll(currentEntry())
    if (typeof window !== 'undefined') window.history.back()
    return
  }
  const cur = currentEntry()
  const primary = cur.path.split('/')[0]
  let target = fallbackPath
  if (!target) {
    const parent = parentOf(cur.path)
    target = parent && parent !== cur.path ? parent : primary
  }
  if (target === cur.path) return
  navigate(target, fallbackParams, { replace: true })
}

/** 返回父级页面（用于「返回质量管理」「返回课程」这类明确指向页面的按钮）——有上一页先回上一页，否则去指定父级 */
export function backTo(target: string, params: Record<string, any> = {}): void {
  back(target, params)
}

/** 切换底部一级导航：回到该一级页面上次停留的位置（没有则到根）；使用 navigate 保持 history 同步 */
export function switchPrimary(primary: string): void {
  const remembered = state.primary[primary]
  const target = remembered && remembered.path.split('/')[0] === primary ? remembered : { path: primary, params: {} }
  const cur = currentEntry()
  if (sameRoute(cur, target)) {
    if (cur.path !== primary) navigate(primary)
    return
  }
  navigate(target.path, target.params, { tab: true })
}

export function replace(path: string, params: Record<string, any> = {}): void {
  navigate(path, params, { replace: true })
}

export function currentPath(): string { return currentEntry().path }
export function currentParams(): Record<string, string> { return currentEntry().params }

/** 在路由条目变化时恢复/保存滚动位置（App 根组件调用一次） */
export function useScrollRestore(): void {
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot)
  const entry = snap.entries[snap.index]
  useEffect(() => {
    let y = readScroll(entry.key) || entry.scroll || 0
    // 一级页面根路由：若该条目没有自己的滚动记录，则用该一级页面保存的浏览位置
    const pc = entry.path.split('/')
    if (pc.length === 1 && y === 0 && (state.primaryScroll[pc[0]] ?? 0) > 0) y = state.primaryScroll[pc[0]]
    let tries = 0
    const apply = () => {
      try { window.scrollTo(0, y) } catch { /* ignore */ }
      tries += 1
      // 页面数据异步加载完成前内容高度可能不足，scrollTo 会被截断 → 多次补帧直到到位或尝试上限
      if (tries < 8 && Math.abs(window.scrollY - y) > 8) window.setTimeout(apply, 120 + tries * 60)
    }
    if (y > 0) requestAnimationFrame(apply)
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => saveScroll(entry, window.scrollY))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(raf)
      // 注意：不在这里 saveScroll —— 卸载时 window.scrollY 已是新页面的位置，会把旧条目的滚动位置覆盖成 0。
      // 旧条目的位置已在 navigate()/back() 调用时保存。
    }
  }, [entry.key]) // eslint-disable-line react-hooks/exhaustive-deps
}

export function useRoute(): { route: RouteState; path: string; params: Record<string, string>; navigate: typeof navigate; back: typeof back; dir: NavDir } {
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot)
  const e = snap.entries[snap.index] ?? snap.entries[0]
  return { route: e, path: e.path, params: e.params, navigate, back, dir: snap.dir }
}

/** v1.4.0：当前路由变化方向（App 用它决定是否播放页面进场动画） */
export function currentDir(): NavDir { return state.dir }

// ---------------- 页面 UI 状态记忆（筛选/搜索词/展开项等） ----------------

let uiStore: Record<string, unknown> = (() => {
  try { return JSON.parse(sessionStorage.getItem(UI_KEY) || '{}') } catch { return {} }
})()

function persistUI(): void {
  try { sessionStorage.setItem(UI_KEY, JSON.stringify(uiStore)) } catch { /* ignore */ }
}

export function getUIState<T>(key: string): T | undefined {
  return uiStore[key] as T | undefined
}
export function setUIState<T>(key: string, v: T): void {
  uiStore[key] = v
  persistUI()
}
export function clearUIState(prefix?: string): void {
  if (!prefix) { uiStore = {} } else { for (const k of Object.keys(uiStore)) if (k.startsWith(prefix)) delete uiStore[k] }
  persistUI()
}

/** 组件级状态自动持久化（按 key 存在内存+sessionStorage，返回即恢复） */
export function useUIState<T>(key: string, initial: T | (() => T)): [T, (next: T | ((p: T) => T)) => void] {
  const [val, setVal] = useState<T>(() => {
    const saved = getUIState<T>(key)
    if (saved !== undefined) return saved
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  const dKey = useRef(key)
  useEffect(() => {
    if (dKey.current !== key) {
      dKey.current = key
      const saved = getUIState<T>(key)
      setVal(saved !== undefined ? saved : (typeof initial === 'function' ? (initial as () => T)() : initial))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const update = useCallback((next: T | ((p: T) => T)) => {
    setVal((prev) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      setUIState(dKey.current, v)
      return v
    })
  }, [])
  return [val, update]
}
