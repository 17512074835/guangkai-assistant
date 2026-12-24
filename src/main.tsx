import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './styles.css'
import './adventure.css'
import './theme.css'
import './adv-rpg.css'

// PWA：注册 Service Worker（离线缓存由 Workbox 预缓存生成）
registerSW({ immediate: true })

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
