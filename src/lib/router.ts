/** v1.2 应用路由与状态记忆（hash 路由 + 内存栈 + sessionStorage）
 *  - navigate(path, params) 压栈并写入 history（浏览器/系统返回手势可用）
 *  - 每个路由实例保存滚动位置与 UI 状态，返回时恢复
 *  - 每个一级页面保留独立浏览位置（最低一层历史条目）
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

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

function parseHash(hash: string): RouteState | null {
  const h = (hash || '').replace(/^#\/?/, '')
  if (!h) return null
  const [p, q] = h.split('?')
  const params: Record<string, string> = {}
  if (q) for (const [k, v] of new URLSearchParams(q)) params[k] = v
  return { path: p.replace(/\/+$/, '') || 'home', params, key: newId() }
}

function toHash(path: string, params: Record<string, string>): string {
  const q = new URLSearchParams()
  q.set('p', path)
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, String(v))
  return `#/${path}?${q.toString()}`
}

function sameRoute(a: { path: string; params: Record<string, string> }, b: { path: string; params: Record<string, string> }): boolean {
  return a.path === b.path && JSON.stringify(a.params) === JSON.stringify(b.params)
}

interface RouterState {
  entries: Entry[]
  index: number
  primary: Record<string, { path: string; params: Record<string, string> }>
  primaryScroll: Record<string, number>
}

function readScroll(key: string): number {
  try { const v = sessionStorage.getItem('gk-scroll-' + key); return v ? Number(v) || 0 : 0 } catch { return 0 }
}

function loadPersisted(): RouterState | null {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    if (!raw) return null
    const j = JSON.parse(raw) as RouterState
    if (!j || !Array.isArray(j.entries) || j.entries.length === 0 || typeof j.index !== 'number') return null
    return { entries: j.entries.map((e) => ({ ...e, key: e.key || newId(), scroll: readScroll(e.key || '') || e.scroll || 0 })), index: Math.min(Math.max(0, j.index), j.entries.length - 1), primary: j.primary || {}, primaryScroll: (() => { try { return JSON.parse(sessionStorage.getItem(PRIMARY_SCROLL_KEY) || '{}') as Record<string, number> } catch { return {} } })() }
  } catch { return null }
}

let state: RouterState = (() => {
  if (typeof window === 'undefined') return { entries: [{ path: 'home', params: {}, key: newId(), scroll: 0 }], index: 0, primary: {}, primaryScroll: {} }
  const fromHash = parseHash(window.location.hash)
  if (fromHash) return { entries: [{ ...fromHash, scroll: 0 }], index: 0, primary: {}, primaryScroll: {} }
  return loadPersisted() ?? { entries: [{ path: 'home', params: {}, key: newId(), scroll: 0 }], index: 0, primary: {}, primaryScroll: {} }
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
  window.history.replaceState({ gkKey: currentEntry().key }, '', toHash(currentEntry().path, currentEntry().params))
  window.addEventListener('popstate', (ev) => {
    const st = (ev.state || {}) as { gkKey?: string }
    let idx = -1
    if (st.gkKey) idx = state.entries.findIndex((e) => e.key === st.gkKey)
    if (idx < 0) {
      const h = parseHash(window.location.hash)
      if (h) idx = state.entries.findIndex((e) => sameRoute(e, h))
    }
    if (idx >= 0) {
      state.index = idx
      emit()
      const e = state.entries[idx]
      requestAnimationFrame(() => window.scrollTo(0, readScroll(e.key) || e.scroll || 0))
    }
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

export interface NavigateOpts { replace?: boolean }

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
  emit()
  if (typeof window !== 'undefined') {
    // 一级页面根路由：恢复该一级页面上次保存的浏览位置（若无则为 0）
    const pc = path.split('/')
    const y = pc.length === 1 ? (state.primaryScroll[pc[0]] ?? 0) : 0
    window.scrollTo(0, y)
  }
}

/** 返回上一级：优先浏览器后退（保持 history 与栈同步）；没有上一级则回 fallback */
export function back(fallback = 'home'): void {
  if (state.index > 0) {
    saveScroll(currentEntry())
    if (typeof window !== 'undefined') window.history.back()
  } else {
    navigate(fallback, {}, { replace: true })
  }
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
  navigate(target.path, target.params)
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

export function useRoute(): { route: RouteState; path: string; params: Record<string, string>; navigate: typeof navigate; back: typeof back } {
  const snap = useSyncExternalStore(subscribe, snapshot, snapshot)
  const e = snap.entries[snap.index] ?? snap.entries[0]
  return { route: e, path: e.path, params: e.params, navigate, back }
}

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
