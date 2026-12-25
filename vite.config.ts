import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'node:fs'
import path from 'node:path'

/** 构建时把 data/guangkai-backup.json 复制到 <outDir>/builtin-backup.json（内置题库，供手机端首次自动载入）
 *  v1.3：写入实际构建输出目录（web 的 dist / iOS 的 dist-ios 都能拿到内置题库） */
function copyBuiltinBackup() {
  let outDir = 'dist'
  return {
    name: 'copy-builtin-backup',
    configResolved(config: any) {
      if (config?.build?.outDir) outDir = config.build.outDir
    },
    closeBundle() {
      const src = path.resolve(__dirname, 'data/guangkai-backup.json')
      const dst = path.resolve(__dirname, outDir, 'builtin-backup.json')
      try { fs.mkdirSync(path.dirname(dst), { recursive: true }) } catch { /* ignore */ }
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dst)
        console.log(`[copy-builtin-backup] copied to ${outDir}/builtin-backup.json`)
      }
    },
  }
}

// GitHub Pages 部署在子路径时用环境变量 BASE_PATH（如 /guangkai-assistant/）传入
const base = process.env.BASE_PATH || '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    copyBuiltinBackup(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: '广开智能答题助手',
        short_name: '广开助手',
        description: '广东开放大学学习者：课程管理、独立题库、PDF 导入、随机刷题与错题本。',
        lang: 'zh-CN',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#007aff',
        background_color: '#f2f2f7',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // v1.2.4：包含 json（builtin-backup.json 内置题库）→ 首次离线启动也能载入内置题库
        globPatterns: ['**/*.{js,html,json,svg,png,ico,webmanifest}'],
        globIgnores: ['pdfjs/**', 'icons/icon-master-1024.png', '404.html'],
        // 内置题库约 1.9MB，Workbox 默认单文件上限 2MB，留足余量
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // pdf.js 体积较大，只在被使用时按需缓存（仍然离线可用）
        runtimeCaching: [
          {
            urlPattern: /\/pdfjs\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'pdfjs-runtime',
              expiration: { maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/assets\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'app-assets',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 180 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  // 允许通过隧道/局域网域名访问 dev/preview 服务器（如 *.lhr.life、局域网 IP）
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
} as any)

