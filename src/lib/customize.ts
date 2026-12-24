/** v1.2.2 个人中心自定义：头像图片（裁剪/缩放/压缩）与个人中心背景（内置素材 / 上传图片 / 渐变 / 纯色） */

export interface BackgroundSetting {
  type: 'default' | 'builtin' | 'image' | 'gradient' | 'solid'
  /** builtin: 预设 id；image: dataURL；gradient: "linear-gradient(...)"；solid: 颜色值 */
  value: string
}

export const DEFAULT_BACKGROUND: BackgroundSetting = { type: 'default', value: '' }

export const BACKGROUND_PRESETS: { id: string; name: string; css: string }[] = [
  { id: 'aurora', name: '极光', css: 'linear-gradient(150deg,#6366f1 0%,#8b5cf6 45%,#ec4899 100%)' },
  { id: 'ocean', name: '深海蓝', css: 'linear-gradient(150deg,#0ea5e9 0%,#2563eb 55%,#1e1b4b 100%)' },
  { id: 'sunset', name: '落日橘', css: 'linear-gradient(150deg,#f97316 0%,#fb7185 60%,#a855f7 100%)' },
  { id: 'forest', name: '森林绿', css: 'linear-gradient(150deg,#34d399 0%,#0d9488 55%,#134e4a 100%)' },
  { id: 'sakura', name: '樱花', css: 'linear-gradient(150deg,#fbc2eb 0%,#a6c1ee 100%)' },
  { id: 'ink', name: '水墨', css: 'linear-gradient(150deg,#334155 0%,#0f172a 100%)' },
  { id: 'cream', name: '奶油', css: 'linear-gradient(150deg,#fde68a 0%,#fbcfe8 60%,#c7d2fe 100%)' },
  { id: 'starry', name: '星空', css: 'radial-gradient(circle at 20% 20%, #6d28d9 0%, #1e1b4b 55%, #0b1020 100%)' },
]

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) { reject(new Error('请选择图片文件（JPG/PNG/WebP）')); return }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败，请换一张')) }
    img.src = url
  })
}

/** 把图片居中裁剪成正方形 dataURL（size×size，JPEG 质量 0.85）；zoom>1 放大 */
export async function cropToSquare(file: File, size: number, zoom = 1, offsetX = 0, offsetY = 0): Promise<string> {
  const img = await loadImage(file)
  const canvas = document.createElement('canvas')
  canvas.width = size; canvas.height = size
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size)
  // 以「短边铺满 × zoom」为基准，保证始终盖满裁剪区
  const base = Math.max(size / img.naturalWidth, size / img.naturalHeight)
  const scale = base * Math.max(1, zoom)
  const w = img.naturalWidth * scale
  const h = img.naturalHeight * scale
  const maxShift = Math.max(0, (w - size) / 2)
  const maxShiftY = Math.max(0, (h - size) / 2)
  const dx = (size - w) / 2 + Math.max(-maxShift, Math.min(maxShift, offsetX))
  const dy = (size - h) / 2 + Math.max(-maxShiftY, Math.min(maxShiftY, offsetY))
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, dx, dy, w, h)
  // 头像用 PNG 保留透明（PNG 上传时），其他情况用 JPEG 压缩
  return file.type === 'image/png' && size <= 256 ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85)
}

/** 背景图：按最长边缩到 maxEdge，JPEG 0.85 */
export async function compressBackground(file: File, maxEdge = 1280): Promise<string> {
  const img = await loadImage(file)
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d')!
  g.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', 0.85)
}

/** 把 BackgroundSetting 转成 CSS 背景值（用于个人中心头部/资料卡） */
export function backgroundCss(bg: BackgroundSetting | undefined | null): string {
  if (!bg) return ''
  switch (bg.type) {
    case 'builtin': { const p = BACKGROUND_PRESETS.find((x) => x.id === bg.value); return p ? p.css : '' }
    case 'gradient': return bg.value
    case 'solid': return bg.value
    case 'image': return bg.value ? `url(${bg.value})` : ''
    default: return ''
  }
}

export function backgroundStyle(bg: BackgroundSetting | undefined | null): Record<string, string> {
  const css = backgroundCss(bg)
  if (!css) return {}
  if (bg!.type === 'image') return { backgroundImage: css, backgroundSize: 'cover', backgroundPosition: 'center' }
  return { backgroundImage: css, backgroundSize: 'cover', backgroundPosition: 'center' }
}

export const AVATAR_IMAGE_MAX = 1_400_000
export const BACKGROUND_IMAGE_MAX = 3_000_000
