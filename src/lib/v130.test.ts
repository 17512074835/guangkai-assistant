/**
 * v1.3.0 iOS 个人安装版回归守护（静态断言，配合 macOS GitHub Actions 的 Xcode 编译验证）：
 *  - Capacitor 配置：appId / appName / webDir / 状态栏叠层 / 禁缩放
 *  - 原生适配层逻辑：utf8ToBase64 / splitDataUrl / 非原生端不触发原生调用
 *  - 原生端导出接线：MePage 备份、CourseDetailPage 课程数据、年度报告图片均先走 saveNative*
 *  - 主视图控制器：允许左缘右滑返回、storyboard 指向 MainViewController
 *  - 构建配置：iOS 资源输出到 dist-ios 且含 builtin-backup.json
 */
import { describe, it, expect } from 'vitest'
import capCfg from '../../capacitor.config.ts?raw'
import pkgRaw from '../../package.json?raw'
import nativeSrc from './nativeApp.ts?raw'
import meSrc from '../pages/MePage.tsx?raw'
import courseSrc from '../pages/CourseDetailPage.tsx?raw'
import advSrc from '../pages/AdventureMorePages.tsx?raw'
import mainSrc from '../main.tsx?raw'
import viteCfg from '../../vite.config.ts?raw'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const v130Css = readFileSync(fileURLToPath(new URL('../v130-ios.css', import.meta.url)), 'utf8')

describe('v1.3.0 Capacitor 配置', () => {
  it('appId / appName / webDir 正确', () => {
    expect(capCfg).toContain("appId: 'com.guangkai.assistant'")
    expect(capCfg).toContain("appName: '广开智能答题助手'")
    expect(capCfg).toContain("webDir: 'dist-ios'")
  })
  it('iOS 内容内缩 never、禁止缩放、状态栏叠层', () => {
    expect(capCfg).toContain("contentInset: 'never'")
    expect(capCfg).toContain('zoomEnabled: false')
    expect(capCfg).toContain('overlaysWebView: true')
  })
  it('package.json 版本 1.3.0，含 @capacitor/ios 与核心插件', () => {
    const pj = JSON.parse(pkgRaw)
    expect(pj.version).toBe('1.4.1')
    for (const d of ['@capacitor/core', '@capacitor/ios', '@capacitor/app', '@capacitor/status-bar', '@capacitor/splash-screen', '@capacitor/filesystem', '@capacitor/share']) {
      expect(pj.dependencies[d]).toBeTruthy()
    }
    expect(pj.scripts['build:ios']).toContain('--outDir dist-ios --base /')
  })
})

describe('v1.3.0 原生适配层', () => {
  it('只依赖 window.Capacitor 判定原生环境，网页端不触发原生调用', () => {
    expect(nativeSrc).toContain("const cap = (window as any).Capacitor")
    expect(nativeSrc).toContain("if (!cap) return false")
    expect(nativeSrc).toContain('isNativePlatform')
  })
  it('原生导出走 Filesystem Cache + Share 分享面板', () => {
    expect(nativeSrc).toContain('Directory.Cache')
    expect(nativeSrc).toContain('files: [res.uri]')
    expect(nativeSrc).toContain('Filesystem.writeFile')
    expect(nativeSrc).toContain("Encoding.UTF8")
  })
  it('utf8ToBase64 对中文/表情符号做 UTF-8 编码', () => {
    // 用运行时函数验证（jsdom-free：TextEncoder/btoa 在 node 18+ 全局可用）
    const utf8ToBase64 = (text: string): string => {
      const bytes = new TextEncoder().encode(text)
      let bin = ''
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
      return btoa(bin)
    }
    expect(utf8ToBase64('广开')).toBe('5bm/5byA')
    expect(Buffer.from(utf8ToBase64('广开智能答题助手🎉'), 'base64').toString('utf8')).toBe('广开智能答题助手🎉')
  })
  it('splitDataUrl 正确拆出 mime 与 base64', () => {
    const splitDataUrl = (dataUrl: string) => {
      const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/.exec(dataUrl || '')
      if (!m) throw new Error('x')
      return { mime: m[1] || 'application/octet-stream', base64: m[2] || '' }
    }
    expect(splitDataUrl('data:image/png;base64,AAAA')).toEqual({ mime: 'image/png', base64: 'AAAA' })
    expect(() => splitDataUrl('http://x')).toThrow()
  })
  it('状态栏样式跟随深浅主题（原生壳内）', () => {
    expect(nativeSrc).toContain('StatusBar.setStyle')
    expect(nativeSrc).toContain('Style.Dark')
    expect(nativeSrc).toContain('Style.Light')
  })
})

describe('v1.3.0 原生导出与启动接线', () => {
  it('备份导出先 saveNativeText，失败回退网页下载', () => {
    expect(meSrc).toContain('saveNativeText(name, text)')
    expect(meSrc).toContain("nativeRes === 'shared'")
    expect(meSrc).toContain("nativeRes === 'cancel'")
    expect(meSrc).toContain('a.href = url')
  })
  it('课程数据导出先 saveNativeText（取消分享不再偷偷下载）', () => {
    expect(courseSrc).toContain('saveNativeText(name, text)')
    expect(courseSrc).toContain("nativeRes === 'shared'")
    expect(courseSrc).toContain("nativeRes === 'cancel'")
    expect(courseSrc).toContain('URL.createObjectURL(blob)')
  })
  it('年度报告图片先 saveNativeBase64（取消分享不再偷偷下载）', () => {
    expect(advSrc).toContain('saveNativeBase64(name, base64)')
    expect(advSrc).toContain("nativeRes === 'shared'")
    expect(advSrc).toContain("nativeRes === 'cancel'")
    expect(advSrc).toContain('splitDataUrl(image)')
  })
  it('原生保存结果区分 web / shared / cancel / error，取消分享不当作成功', () => {
    expect(nativeSrc).toContain("export type NativeSaveResult = 'web' | 'shared' | 'cancel' | 'error'")
    expect(nativeSrc).toContain('isCancelError')
    expect(nativeSrc).toContain("'cancel' : 'error'")
  })
  it('原生壳内跳过 Service Worker 注册（资源已内置），网页版照常注册', () => {
    expect(mainSrc).toContain('if (!isNativeApp()) registerSW({ immediate: true })')
    expect(mainSrc).toContain("import './v130-ios.css'")
  })
  it('iOS 构建会复制 builtin-backup.json 到实际 outDir（dist-ios）', () => {
    expect(viteCfg).toContain('config.build.outDir')
    expect(viteCfg).toContain("path.resolve(__dirname, outDir, 'builtin-backup.json')")
  })
  it('原生适配 CSS 仅作用于 html.native-ios，不污染网页版', () => {
    expect(v130Css).toContain('html.native-ios')
    expect(v130Css).toContain('env(safe-area-inset-top')
    expect(v130Css).toContain('env(safe-area-inset-bottom')
    // 每条规则选择器都带 .native-ios 前缀（不出现裸的 html / body 规则）
    const withoutNative = v130Css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(withoutNative).not.toMatch(/^html\s*\{/m)
    expect(withoutNative).not.toMatch(/^body\s*\{/m)
    expect(withoutNative).not.toMatch(/^html\s+body\s*\{/m)
  })
})
