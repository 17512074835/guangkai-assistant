/** Capacitor iOS 原生适配层（v1.3）：
 *  - isNativeApp(): 是否运行在 Capacitor 原生壳内（网页版返回 false，全部逻辑不生效）
 *  - syncNativeStatusBar(dark): 状态栏文字颜色跟随应用主题
 *  - saveNativeText / saveNativeBase64: 原生端导出文件走「写入沙盒 Cache + 系统分享面板（存储到文件 / AirDrop / 拷贝）」
 *  网页端保持原有 <a download> 行为，由调用方在返回 false 时回退。
 */
export function isNativeApp(): boolean {
  try {
    const cap = (window as any).Capacitor
    if (!cap) return false
    if (typeof cap.isNativePlatform === 'function') return !!cap.isNativePlatform()
    return typeof cap.getPlatform === 'function' ? cap.getPlatform() !== 'web' : false
  } catch { return false }
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

/** data:image/png;base64,xxxx → { base64, mime } */
export function splitDataUrl(dataUrl: string): { base64: string; mime: string } {
  const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/.exec(dataUrl || '')
  if (!m) throw new Error('不是有效的 data URL')
  return { mime: m[1] || 'application/octet-stream', base64: m[2] || '' }
}

async function writeAndShare(name: string, data: string, encoding?: 'utf8'): Promise<void> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  const { Share } = await import('@capacitor/share')
  const safeName = name.replace(/[\\/:*?"<>|]/g, '_')
  const res = await Filesystem.writeFile({
    path: `exports/${safeName}`,
    data,
    directory: Directory.Cache,
    ...(encoding === 'utf8' ? { encoding: Encoding.UTF8 } : {}),
    recursive: true,
  })
  await Share.share({ title: safeName, files: [res.uri] })
}

/** 导出文本文件（JSON 备份、课程数据）。原生端成功返回 true；网页端返回 false（调用方回退 <a download>）。 */
export async function saveNativeText(name: string, text: string): Promise<boolean> {
  if (!isNativeApp()) return false
  try { await writeAndShare(name, text, 'utf8'); return true } catch { return false }
}

/** 导出 base64 二进制文件（年度报告图片等）。原生端成功返回 true；网页端返回 false。 */
export async function saveNativeBase64(name: string, base64: string): Promise<boolean> {
  if (!isNativeApp()) return false
  try { await writeAndShare(name, base64); return true } catch { return false }
}

/** 状态栏样式跟随应用深浅色（iOS 状态栏文字：深色背景用浅色文字）。 */
export async function syncNativeStatusBar(dark: boolean): Promise<void> {
  if (!isNativeApp()) return
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
  } catch { /* 忽略：状态栏样式失败不影响功能 */ }
}

/** 原生端启动初始化（隐藏启动图；iOS 启动图本身会在加载完成后自动消失）。 */
export async function initNativeApp(): Promise<void> {
  if (!isNativeApp()) return
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen')
    await SplashScreen.hide().catch(() => {})
  } catch { /* ignore */ }
  try { document.documentElement.classList.add('native-app', 'native-ios') } catch { /* ignore */ }
}
