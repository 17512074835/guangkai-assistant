/** v1.2.3 显示名解析：把内部 id（title-chest / title-default / frame-star / bg-aurora 等）统一解析成用户可读名称，
 *  绝不把英文内部 id 直接展示到界面上。 */
import { DRESS_ITEMS, DRESS_SLOT_LABELS, type DressSlot } from '../db/adventure-types'

/** 称号 id → 中文名（找不到时返回默认称号名，不会返回原 id） */
export function titleDisplayName(id: string | null | undefined, fallback = '萌新学者'): string {
  if (!id) return fallback
  const it = DRESS_ITEMS.find((x) => x.id === id && x.slot === 'title')
  return it?.name ?? fallback
}

/** 任意装扮 id → 中文名（找不到返回中性名，而不是内部 id） */
export function dressItemName(id: string | null | undefined, slot?: DressSlot, fallback = '默认装扮'): string {
  if (!id) return fallback
  const it = DRESS_ITEMS.find((x) => x.id === id && (!slot || x.slot === slot))
  return it?.name ?? fallback
}

export function dressSlotLabel(slot: DressSlot): string {
  return DRESS_SLOT_LABELS[slot] ?? '装扮'
}

/** 头像框 id → CSS 类名（未知 id 回退默认，不输出原始 id） */
export function frameClassOf(id: string | null | undefined): string {
  switch (id) {
    case 'frame-star': return 'ring-star'
    case 'frame-gold': return 'ring-gold'
    default: return ''
  }
}

/** 个人装扮背景 id → CSS 类名（白名单） */
export function dressBgClass(id: string | null | undefined): string {
  switch (id) {
    case 'bg-sakura': return 'bg-sakura'
    case 'bg-aurora': return 'bg-aurora'
    default: return 'bg-default'
  }
}

/** 称号兜底校验：空/undefined/'undefined'/'null' 等脏值都归到默认名 */
export function safeTitle(id: unknown, fallback = '萌新学者'): string {
  if (typeof id !== 'string' || !id || id === 'undefined' || id === 'null') return fallback
  return titleDisplayName(id, fallback)
}
