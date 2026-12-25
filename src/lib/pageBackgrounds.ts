/** v1.4.0 五个一级页面背景：首页 / 学习 / 冒险 / 成长 / 我的
 *  - 每页可单独设置（内置素材 / 渐变 / 纯色 / 上传图片），也可「全部页面用同一张」
 *  - 存在 profile.pageBackgrounds（随备份 v7 / 云同步走），不改题库与学习数据
 */
import type { ProfileBackground } from '../db/appdata'
import { BACKGROUND_PRESETS } from './customize'

export type PageKey = 'home' | 'learn' | 'adventure' | 'grow' | 'me'

export const PAGE_KEYS: PageKey[] = ['home', 'learn', 'adventure', 'grow', 'me']

export const PAGE_LABELS: Record<PageKey, string> = {
  home: '首页', learn: '学习', adventure: '冒险', grow: '成长', me: '我的',
}

export interface PageBackgrounds {
  all?: ProfileBackground
  pages?: Partial<Record<PageKey, ProfileBackground>>
}

export function isEmptyBg(bg: ProfileBackground | undefined | null): boolean {
  return !bg || bg.type === 'default' || !bg.value
}

/** 某页最终生效的背景：单页优先，其次全部页面统一背景，否则 null（默认） */
export function resolvePageBackground(pb: PageBackgrounds | undefined | null, page: PageKey): ProfileBackground | null {
  if (!pb) return null
  const own = pb.pages?.[page]
  if (own && !isEmptyBg(own)) return own
  if (pb.all && !isEmptyBg(pb.all)) return pb.all
  return null
}

/** 背景层的内联样式；返回 null 表示用系统默认背景 */
export function pageBackgroundStyle(bg: ProfileBackground | null | undefined): { backgroundImage?: string; backgroundColor?: string } | null {
  if (!bg || isEmptyBg(bg)) return null
  switch (bg.type) {
    case 'builtin': {
      const p = BACKGROUND_PRESETS.find((x) => x.id === bg.value)
      return p ? { backgroundImage: p.css } : null
    }
    case 'gradient': return { backgroundImage: bg.value }
    case 'solid': return { backgroundColor: bg.value }
    case 'image': return { backgroundImage: `url(${bg.value})` }
    default: return null
  }
}

export function describeBg(bg: ProfileBackground | null | undefined): string {
  if (!bg || isEmptyBg(bg)) return '默认'
  switch (bg.type) {
    case 'builtin': return `内置素材 · ${BACKGROUND_PRESETS.find((p) => p.id === bg.value)?.name ?? bg.value}`
    case 'gradient': return '渐变'
    case 'solid': return `纯色 ${bg.value}`
    case 'image': return '上传图片'
    default: return '默认'
  }
}

/** 应用背景层到 CSS 变量：由 App 在每次切换一级页面时调用 */
export function applyPageBackground(bg: ProfileBackground | null | undefined): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const style = pageBackgroundStyle(bg)
  if (!style) {
    root.style.setProperty('--page-bg-image', 'none')
    root.style.setProperty('--page-bg-color', 'transparent')
    root.dataset.pageBg = 'default'
    return
  }
  root.style.setProperty('--page-bg-image', style.backgroundImage ?? 'none')
  root.style.setProperty('--page-bg-color', style.backgroundColor ?? 'transparent')
  root.dataset.pageBg = bg!.type === 'solid' ? 'solid' : bg!.type === 'image' ? 'image' : 'cover'
}
