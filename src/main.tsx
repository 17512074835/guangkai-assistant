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

// PWA：注册 Service Worker（离线缓存由 Workbox 预缓存生成）
registerSW({ immediate: true })
// v1.2：尽早初始化路由（hash 同步与滚动记忆）
import('./lib/router').then((m) => m.startRouter())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
