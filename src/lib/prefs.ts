/** 个性化设置（v1.0）：主题、字号、动画、音效、宠物互动、首页布局、阅读舒适度；全部 localStorage 持久化 */

export type ThemePref = 'system' | 'light' | 'dark'

export interface Prefs {
  theme: ThemePref
  /** 阅读字号倍率（0.9 ~ 1.3） */
  fontScale: number
  /** 动画总开关（false = 关闭所有动画；系统「减少动态效果」始终优先） */
  animations: boolean
  /** 答题音效开关 */
  sounds: boolean
  /** v1.4.3：单选/判断题选完答案就自动提交并跳到下一题（默认开） */
  autoNext: boolean
  /** 宠物互动开关（true = 启用互动按钮与动画；仅影响宠物展示，宠物仍会成长） */
  petEnabled: boolean
  /** 首页布局偏好：balanced 均衡 / focus 专注学习 / game 游戏优先 */
  homeLayout: 'balanced' | 'focus' | 'game'
  /** 阅读舒适度：行距倍率（1.4 ~ 2.0） */
  lineHeight: number
  /** 题目区字号倍率（0.9 ~ 1.35） */
  questionFont: number
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  fontScale: 1,
  animations: true,
  sounds: true,
  autoNext: true,
  petEnabled: true,
  homeLayout: 'balanced',
  lineHeight: 1.6,
  questionFont: 1,
}

const KEY = 'gk-prefs'

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** 读取设置（容错：损坏/缺字段时回退默认值） */
export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const p = JSON.parse(raw) as Partial<Prefs>
    return normalizePrefs(p)
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function normalizePrefs(p: Partial<Prefs> | null | undefined): Prefs {
  const d = DEFAULT_PREFS
  const q = p ?? {}
  return {
    theme: q.theme === 'light' || q.theme === 'dark' || q.theme === 'system' ? q.theme : d.theme,
    fontScale: clamp(typeof q.fontScale === 'number' && Number.isFinite(q.fontScale) ? q.fontScale : d.fontScale, 0.9, 1.3),
    animations: q.animations !== false,
    sounds: q.sounds !== false,
    autoNext: q.autoNext !== false,
    petEnabled: q.petEnabled !== false,
    homeLayout: q.homeLayout === 'focus' || q.homeLayout === 'game' ? q.homeLayout : 'balanced',
    lineHeight: clamp(typeof q.lineHeight === 'number' && Number.isFinite(q.lineHeight) ? q.lineHeight : d.lineHeight, 1.4, 2.0),
    questionFont: clamp(typeof q.questionFont === 'number' && Number.isFinite(q.questionFont) ? q.questionFont : d.questionFont, 0.9, 1.35),
  }
}

export function savePrefs(p: Prefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(normalizePrefs(p))) } catch { /* 忽略配额错误 */ }
  applyPrefs(p)
}

/** 系统当前是否深色 */
export function systemDark(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

export function resolveDark(p: Prefs, sysDark: boolean = systemDark()): boolean {
  if (p.theme === 'dark') return true
  if (p.theme === 'light') return false
  return sysDark
}

/**
 * 把设置写到 <html> 上（CSS 变量与 data 属性驱动全局效果）。
 * - data-theme: light / dark
 * - data-anim: on / off（关闭时全局禁用动画与过渡）
 * - data-font: 阅读字号倍率（根字号）
 * - data-qfont: 题目字号倍率
 * - data-line: 行距倍率
 */
export function applyPrefs(p: Prefs, sysDark: boolean = systemDark()): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const dark = resolveDark(p, sysDark)
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.anim = p.animations ? 'on' : 'off'
  root.style.setProperty('--font-scale', String(p.fontScale))
  root.style.setProperty('--q-font-scale', String(p.questionFont))
  root.style.setProperty('--reading-line', String(p.lineHeight))
  root.style.fontSize = `${16 * p.fontScale}px`
  root.dataset.homeLayout = p.homeLayout
  root.dataset.pet = p.petEnabled ? 'on' : 'off'
}

/** 答题音效（WebAudio 短促提示音；无音频环境自动静默失败） */
export function playTone(kind: 'correct' | 'wrong' | 'reward'): void {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!AC) return
    const ctx = new AC()
    const notes = kind === 'correct' ? [880, 1320] : kind === 'wrong' ? [300, 200] : [660, 880, 990]
    notes.forEach((f, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.value = 0.0001
      o.connect(g); g.connect(ctx.destination)
      const t0 = ctx.currentTime + i * 0.09
      g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12)
      o.start(t0); o.stop(t0 + 0.14)
    })
    setTimeout(() => { try { ctx.close() } catch { /* ignore */ } }, 600)
  } catch { /* 静默失败 */ }
}
