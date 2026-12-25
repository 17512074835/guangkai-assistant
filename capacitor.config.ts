import type { CapacitorConfig } from '@capacitor/cli'

/**
 * 广开智能答题助手 — Capacitor iOS 封装配置
 * 网页版（GitHub Pages）继续用 base=/guangkai-assistant/ 构建、输出到 dist；
 * iOS 包用 base=/ 构建、输出到 dist-ios，再由 cap sync ios 拷入 WebView 沙盒。
 * 数据保存在 App 沙盒的 IndexedDB；备份/恢复走「我的 → 数据备份与恢复」。
 */
const config: CapacitorConfig = {
  appId: 'com.guangkai.assistant',
  appName: '广开智能答题助手',
  webDir: 'dist-ios',
  server: {
    hostname: 'localhost',
    iosScheme: 'capacitor',
    androidScheme: 'https',
  },
  ios: {
    // WebView 铺满全屏，由页面 CSS 的 env(safe-area-inset-*) 处理刘海与底部手势区
    contentInset: 'never',
    scrollEnabled: true,
    zoomEnabled: false,
    allowsLinkPreview: false,
    backgroundColor: '#f2f2f7',
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'DEFAULT',
      backgroundColor: '#f2f2f7',
    },
    SplashScreen: {
      launchShowDuration: 0,
      launchAutoHide: true,
      showSpinner: false,
      backgroundColor: '#f2f2f7',
    },
  },
}

export default config
