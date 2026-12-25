import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles.css'
import './adventure.css'
import './theme.css'
import './adv-rpg.css'
import './v12.css'
import './v122.css'
import './v123.css'
import './v130-ios.css'
import './v140.css'
import { initNativeApp, isNativeApp } from './lib/nativeApp'

// PWA：注册 Service Worker（离线缓存由 Workbox 预缓存生成）；Capacitor 原生壳内资源已内置，跳过 SW
if (!isNativeApp()) registerSW({ immediate: true })
void initNativeApp()
// v1.2：尽早初始化路由（hash 同步与滚动记忆）
import('./lib/router').then((m) => m.startRouter())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
