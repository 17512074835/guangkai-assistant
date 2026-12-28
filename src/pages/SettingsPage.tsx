/** 个性化设置页（v1.0）：主题（浅色/深色/跟随系统）、字号、动画、音效、宠物互动、首页布局、阅读舒适度 */
import { useEffect, useState } from 'react'
import { ChevronLeft, Sun, Moon, Monitor, Type, Film, Volume2, PawPrint, LayoutGrid, BookOpen, Check, ImagePlus, ChevronRight, Zap } from 'lucide-react'
import { navigate } from '../lib/router'
import { DEFAULT_PREFS, loadPrefs, savePrefs, normalizePrefs, playTone, type Prefs, type ThemePref, type ThemePref as TP } from '../lib/prefs'
import { QUICK_ACTIONS } from '../lib/nav'
import { getQuickActions, setQuickActions } from '../db/appdata'
import { APP_VERSION } from '../version'

const THEME_OPTIONS: { id: ThemePref; label: string; icon: typeof Sun; desc: string }[] = [
  { id: 'system', label: '跟随系统', icon: Monitor, desc: '系统深色就深色，系统浅色就浅色' },
  { id: 'light', label: '浅色模式', icon: Sun, desc: '明亮的日间观感' },
  { id: 'dark', label: '深色模式', icon: Moon, desc: '夜间护眼' },
]

const LAYOUT_OPTIONS: { id: Prefs['homeLayout']; label: string; desc: string }[] = [
  { id: 'balanced', label: '均衡', desc: '学习与乐园并重（推荐）' },
  { id: 'focus', label: '专注学习', desc: '首页突出刷题、复习与考试，游戏元素收缩为入口' },
  { id: 'game', label: '游戏优先', desc: '首页突出宠物、宝箱与挑战' },
]

export function SettingsPage({ onBack, notify }: { onBack: () => void; notify: (m: string) => void }) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs())
  const [quick, setQuick] = useState<string[]>([])
  useEffect(() => { void getQuickActions().then(setQuick) }, [])
  const toggleQuick = async (id: string) => {
    const next = quick.includes(id) ? quick.filter((x) => x !== id) : (quick.length >= 8 ? quick : [...quick, id])
    setQuick(next); await setQuickActions(next)
  }

  const update = (patch: Partial<Prefs>) => {
    const next = normalizePrefs({ ...prefs, ...patch })
    setPrefs(next)
    savePrefs(next)
  }

  useEffect(() => {
    // 离开页面时保持已保存的设置（savePrefs 已即时应用，无需额外动作）
  }, [])

  const reset = () => {
    const next = { ...DEFAULT_PREFS }
    setPrefs(next)
    savePrefs(next)
    notify('已恢复默认设置')
  }

  return (
    <div className="page set-page">
      <div className="set-head">
        <button className="back-btn" onClick={onBack}><ChevronLeft size={20} /> 返回</button>
        <h1>设置</h1>
      </div>

      {/* 外观 */}
      <div className="section-title"><span>外观</span><span className="set-tag">THEME</span></div>
      <div className="set-group">
        {THEME_OPTIONS.map((o) => {
          const Icon = o.icon
          const active = prefs.theme === o.id
          return (
            <button key={o.id} className={`set-row ${active ? 'active' : ''}`} onClick={() => update({ theme: o.id as TP })}>
              <span className="icon-badge blue"><Icon size={18} /></span>
              <div className="grow">
                <div className="title">{o.label}</div>
                <div className="sub">{o.desc}</div>
              </div>
              {active && <Check size={18} className="set-check" />}
            </button>
          )
        })}
      </div>

      {/* v1.4.0 页面背景入口 */}
      <div className="section-title"><span>页面背景</span><span className="set-tag">BACKGROUND</span></div>
      <div className="set-group">
        <button className="set-row" onClick={() => navigate('me/customize')}>
          <span className="icon-badge purple"><ImagePlus size={18} /></span>
          <div className="grow"><div className="title">首页 / 学习 / 冒险 / 成长 / 我的 背景</div><div className="sub">五个一级页面可各自选背景，也可统一用同一张（内置素材 / 渐变 / 纯色 / 上传图片）</div></div>
          <ChevronRight size={18} className="chevron" />
        </button>
      </div>

      {/* 阅读 */}
      <div className="section-title"><span>阅读舒适度</span><span className="set-tag">TEXT</span></div>
      <div className="set-group">
        <div className="set-slider">
          <div className="set-slider-head"><span><Type size={16} /> 界面字号</span><b>{Math.round(prefs.fontScale * 100)}%</b></div>
          <input type="range" min={0.9} max={1.3} step={0.05} value={prefs.fontScale} onChange={(e) => update({ fontScale: Number(e.target.value) })} aria-label="界面字号" />
          <div className="set-slider-ends"><span>小</span><span>大</span></div>
        </div>
        <div className="set-slider">
          <div className="set-slider-head"><span><Type size={16} /> 题目字号</span><b>{Math.round(prefs.questionFont * 100)}%</b></div>
          <input type="range" min={0.9} max={1.35} step={0.05} value={prefs.questionFont} onChange={(e) => update({ questionFont: Number(e.target.value) })} aria-label="题目字号" />
          <div className="set-slider-ends"><span>小</span><span>大</span></div>
        </div>
        <div className="set-slider">
          <div className="set-slider-head"><span><BookOpen size={16} /> 行距</span><b>{prefs.lineHeight.toFixed(1)} 倍</b></div>
          <input type="range" min={1.4} max={2} step={0.1} value={prefs.lineHeight} onChange={(e) => update({ lineHeight: Number(e.target.value) })} aria-label="行距" />
          <div className="set-slider-ends"><span>紧凑</span><span>宽松</span></div>
        </div>
        <div className="set-preview">
          <div className="set-preview-label">预览</div>
          <div className="set-preview-text">电子商务是指以信息网络技术为手段，以商品交换为中心的商务活动。它利用互联网的开放、全球性、低成本、高效率的特点，改变了传统商业活动的各个环节。</div>
        </div>
      </div>

      {/* 动效与声音 */}
      <div className="section-title"><span>动效与声音</span><span className="set-tag">MOTION</span></div>
      <div className="set-group">
        <div className="set-toggle-row">
          <span className="icon-badge purple"><Film size={18} /></span>
          <div className="grow"><div className="title">界面动画</div><div className="sub">关闭后全站停用动画与过渡；系统「减少动态效果」始终优先</div></div>
          <button className={`switch ${prefs.animations ? 'on' : ''}`} role="switch" aria-checked={prefs.animations} aria-label="界面动画" onClick={() => update({ animations: !prefs.animations })}><span className="switch-dot" /></button>
        </div>
        <div className="set-toggle-row">
          <span className="icon-badge blue"><Zap size={18} /></span>
          <div className="grow"><div className="title">选完答案自动下一题</div><div className="sub">单选/判断题点选项即自动提交并跳到下一题；多选题仍需点「提交答案」，简答/填空走自评</div></div>
          <button className={`switch ${prefs.autoNext ? 'on' : ''}`} role="switch" aria-checked={prefs.autoNext} aria-label="选完答案自动下一题" onClick={() => update({ autoNext: !prefs.autoNext })}><span className="switch-dot" /></button>
        </div>
        <div className="set-toggle-row">
          <span className="icon-badge orange"><Volume2 size={18} /></span>
          <div className="grow"><div className="title">答题音效</div><div className="sub">答对/答错/领奖时播放轻提示音</div></div>
          <button className={`switch ${prefs.sounds ? 'on' : ''}`} role="switch" aria-checked={prefs.sounds} aria-label="答题音效" onClick={() => { update({ sounds: !prefs.sounds }); if (!prefs.sounds) playTone('reward') }}><span className="switch-dot" /></button>
        </div>
        <div className="set-toggle-row">
          <span className="icon-badge green"><PawPrint size={18} /></span>
          <div className="grow"><div className="title">宠物互动</div><div className="sub">关闭后隐藏宠物互动按钮与表情动画；宠物仍会正常成长</div></div>
          <button className={`switch ${prefs.petEnabled ? 'on' : ''}`} role="switch" aria-checked={prefs.petEnabled} aria-label="宠物互动" onClick={() => update({ petEnabled: !prefs.petEnabled })}><span className="switch-dot" /></button>
        </div>
      </div>

      {/* 首页布局 */}
      <div className="section-title"><span>首页布局偏好</span><span className="set-tag">HOME</span></div>
      <div className="set-group">
        {LAYOUT_OPTIONS.map((o) => (
          <button key={o.id} className={`set-row ${prefs.homeLayout === o.id ? 'active' : ''}`} onClick={() => update({ homeLayout: o.id })}>
            <span className="icon-badge blue"><LayoutGrid size={18} /></span>
            <div className="grow"><div className="title">{o.label}</div><div className="sub">{o.desc}</div></div>
            {prefs.homeLayout === o.id && <Check size={18} className="set-check" />}
          </button>
        ))}
      </div>

      <div className="section-title"><span>常用功能设置（首页快捷入口）</span><span className="set-tag">QUICK</span></div>
      <div className="set-group home-quick-settings">
        {QUICK_ACTIONS.map((a) => (
          <button key={a.id} className={`set-row ${quick.includes(a.id) ? 'active' : ''}`} onClick={() => toggleQuick(a.id)}>
            <span className="icon-badge blue"><LayoutGrid size={17} /></span>
            <div className="grow"><div className="title">{a.label}</div><div className="sub">{a.desc}</div></div>
            {quick.includes(a.id) && <Check size={18} className="set-check" />}
          </button>
        ))}
        <div className="permission-hint" style={{ padding: '6px 14px 12px' }}>最多选 8 个；选中的会显示在首页「常用功能」里。当前已选 {quick.length} 个。</div>
      </div>

      <div className="set-actions">
        <button className="btn btn-secondary btn-block" onClick={reset}>恢复默认设置</button>
      </div>
      <p className="permission-hint center" style={{ marginTop: 12 }}>设置立即生效并保存在本机（不会上传）；清除浏览器数据后会恢复默认。</p>
      <p className="permission-hint center" style={{ marginTop: 4 }}>广开智能答题助手 v{APP_VERSION}</p>
    </div>
  )
}
