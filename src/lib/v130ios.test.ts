/**
 * v1.3.0 iOS 工程结构守护测试（直接读取 ios/ 工程文件做静态断言，在 macOS 上由 Xcode 真正编译）：
 *  - Capacitor 配置生成物
 *  - AppIcon 1024 无 alpha；启动图存在
 *  - Main.storyboard 指向 MainViewController；MainViewController 开启返回手势
 *  - pbxproj：Bundle ID / 版本 / 仅 iPhone / MainViewController.swift 在 Sources 中
 *  - Info.plist：中文显示名、仅竖屏、文件共享、加密声明
 */
import { describe, it, expect } from 'vitest'
import mainVcSrc from '../../ios/App/App/MainViewController.swift?raw'
import storyboardSrc from '../../ios/App/App/Base.lproj/Main.storyboard?raw'
import pbxSrc from '../../ios/App/App.xcodeproj/project.pbxproj?raw'
import plistSrc from '../../ios/App/App/Info.plist?raw'
import podSrc from '../../ios/App/Podfile?raw'
import launchSrc from '../../ios/App/App/Base.lproj/LaunchScreen.storyboard?raw'
import swiftDelegateSrc from '../../ios/App/App/AppDelegate.swift?raw'

describe('v1.3.0 iOS Xcode 工程', () => {
  it('Main.storyboard 使用自定义 MainViewController（module App）', () => {
    expect(storyboardSrc).toContain('customClass="MainViewController"')
    expect(storyboardSrc).toContain('customModule="App"')
    expect(storyboardSrc).not.toContain('customClass="CAPBridgeViewController"')
  })
  it('MainViewController 继承 CAPBridgeViewController 并允许返回手势，禁链接预览', () => {
    expect(mainVcSrc).toContain('class MainViewController: CAPBridgeViewController')
    expect(mainVcSrc).toContain('override func capacitorDidLoad()')
    expect(mainVcSrc).toContain('allowsBackForwardNavigationGestures = true')
    expect(mainVcSrc).toContain('allowsLinkPreview = false')
    expect(mainVcSrc).toContain('import Capacitor')
  })
  it('pbxproj：Bundle ID / 版本 / 仅 iPhone / MainViewController 已加入 Sources 与 Group', () => {
    expect(pbxSrc).toContain('PRODUCT_BUNDLE_IDENTIFIER = com.guangkai.assistant;')
    expect(pbxSrc).toContain('MARKETING_VERSION = 1.4.1;')
    expect(pbxSrc).toContain('CURRENT_PROJECT_VERSION = 141;')
    expect(pbxSrc).toContain('TARGETED_DEVICE_FAMILY = "1";')
    expect(pbxSrc).toContain('MainViewController.swift in Sources')
    expect(pbxSrc).toContain('MainViewController.swift in Sources */,')
    expect(pbxSrc).toMatch(/path = MainViewController\.swift;/)
    expect(pbxSrc).toContain('INFOPLIST_FILE = App/Info.plist;')
    expect(pbxSrc).toContain('ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;')
    expect(pbxSrc).toContain('SDKROOT = iphoneos;')
  })
  it('Info.plist：中文显示名、仅竖屏、文件共享、无加密声明、arm64', () => {
    expect(plistSrc).toContain('<string>广开智能答题助手</string>')
    expect(plistSrc).toContain('<key>UIFileSharingEnabled</key>')
    expect(plistSrc).toContain('<key>LSSupportsOpeningDocumentsInPlace</key>')
    expect(plistSrc).toContain('<key>ITSAppUsesNonExemptEncryption</key>')
    expect(plistSrc).toContain('<string>arm64</string>')
    // iPhone 方向仅 Portrait
    const m = /<key>UISupportedInterfaceOrientations<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plistSrc)
    expect(m).toBeTruthy()
    expect(m![1]).toContain('UIInterfaceOrientationPortrait')
    expect(m![1]).not.toContain('Landscape')
    const pad = /<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plistSrc)
    expect(pad).toBeTruthy()
    expect(pad![1]).toContain('Landscape')
  })
  it('Podfile 引用 Capacitor 本地 pod（含 5 个官方插件）', () => {
    expect(podSrc).toContain("pod 'Capacitor'")
    expect(podSrc).toContain("pod 'CapacitorCordova'")
    for (const p of ['CapacitorApp', 'CapacitorFilesystem', 'CapacitorShare', 'CapacitorSplashScreen', 'CapacitorStatusBar']) {
      expect(podSrc).toContain(`pod '${p}'`)
    }
  })
  it('LaunchScreen 使用 Splash 图片资源；AppDelegate 沿用 Capacitor AppDelegate', () => {
    expect(launchSrc).toContain('image="Splash"')
    expect(swiftDelegateSrc).toContain('class AppDelegate: UIResponder, UIApplicationDelegate')
  })
})
