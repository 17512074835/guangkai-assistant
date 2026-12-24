/** v1.2.2 头像与背景自定义：上传头像（裁剪/缩放/更换）· 背景（内置素材/上传图片/渐变/纯色）· 预览 · 保存 · 恢复默认 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ImagePlus, RotateCcw, Check, Trash2 } from 'lucide-react'
import { back } from '../lib/router'
import { getProfile, saveProfile } from '../db/appdata'
import type { UserProfile, ProfileBackground } from '../db/appdata'
import { cropToSquare, compressBackground, backgroundCss, BACKGROUND_PRESETS, AVATAR_IMAGE_MAX, BACKGROUND_IMAGE_MAX } from '../lib/customize'
import { db } from '../db'

const AVATARS = ['🎓', '🐣', '🐉', '🐦', '📚', '🧠', '🌟', '🐱', '🐰', '🦊', '🌙', '🍀']
const GRADIENTS = [
  'linear-gradient(150deg,#6366f1 0%,#8b5cf6 45%,#ec4899 100%)',
  'linear-gradient(150deg,#0ea5e9 0%,#2563eb 55%,#1e1b4b 100%)',
  'linear-gradient(150deg,#f97316 0%,#fb7185 60%,#a855f7 100%)',
  'linear-gradient(150deg,#10b981 0%,#0d9488 55%,#1e293b 100%)',
  'linear-gradient(150deg,#fde68a 0%,#fbcfe8 60%,#c7d2fe 100%)',
  'linear-gradient(150deg,#111827 0%,#374151 100%)',
]
const SOLIDS = ['#eef2ff', '#fef3c7', '#dcfce7', '#fce7f3', '#e0f2fe', '#f1f5f9', '#312e81', '#1f2937']

export function CustomizePage({ notify }: { notify: (m: string) => void }) {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [avatarTab, setAvatarTab] = useState<'emoji' | 'upload'>('emoji')
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null) // 待保存的图片
  const [avatarZoom, setAvatarZoom] = useState(1)
  const [avatarOffX, setAvatarOffX] = useState(0)
  const [avatarOffY, setAvatarOffY] = useState(0)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [bgTab, setBgTab] = useState<'builtin' | 'gradient' | 'solid' | 'image'>('builtin')
  const [bg, setBg] = useState<ProfileBackground>({ type: 'default', value: '' })
  const [bgImage, setBgImage] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [savedMsg, setSavedMsg] = useState(false)
  const avatarInput = useRef<HTMLInputElement>(null)
  const bgInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void (async () => {
      const p = await getProfile()
      setProfile(p); setAvatarPreview(p.avatarImage ?? null)
      setBg(p.centerBackground ?? { type: 'default', value: '' })
      if (p.centerBackground?.type === 'image') setBgImage(p.centerBackground.value)
    })()
  }, [])

  const pickAvatarFile = async (file: File | null) => {
    if (!file) return
    setError('')
    if (file.size > AVATAR_IMAGE_MAX) { setError('头像图片太大（上限约 1.4MB），请换一张小一点的'); return }
    try {
      setPendingFile(file)
      setAvatarZoom(1); setAvatarOffX(0); setAvatarOffY(0)
      const url = await cropToSquare(file, 256, 1, 0, 0)
      setAvatarPreview(url); setAvatarTab('upload')
    } catch (e) { setError(e instanceof Error ? e.message : '图片读取失败') }
  }

  const recropAvatar = async (zoom: number, ox: number, oy: number) => {
    if (!pendingFile) return
    try {
      const url = await cropToSquare(pendingFile, 256, zoom, ox, oy)
      setAvatarPreview(url)
    } catch { /* ignore */ }
  }

  const pickBgFile = async (file: File | null) => {
    if (!file) return
    setError('')
    if (file.size > BACKGROUND_IMAGE_MAX) { setError('背景图片太大（上限约 3MB），请换一张小一点的'); return }
    try {
      const url = await compressBackground(file, 1280)
      setBgImage(url); setBg({ type: 'image', value: url }); setBgTab('image')
    } catch (e) { setError(e instanceof Error ? e.message : '图片读取失败') }
  }

  const save = async () => {
    if (!profile || busy) return
    setBusy(true); setError('')
    try {
      const patch: Partial<UserProfile> = {
        avatarImage: avatarPreview ?? undefined,
        centerBackground: bg.type === 'default' ? undefined : bg,
      }
      const p = await saveProfile(patch)
      setProfile(p); setSavedMsg(true); notify('头像与背景已保存')
      setTimeout(() => setSavedMsg(false), 1800)
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败') } finally { setBusy(false) }
  }

  const resetAvatar = () => { setAvatarPreview(null); setPendingFile(null); setAvatarZoom(1); setAvatarOffX(0); setAvatarOffY(0) }
  const resetAll = async () => {
    try { await saveProfile({ avatarImage: undefined, centerBackground: undefined }) ; setAvatarPreview(null); setBg({ type: 'default', value: '' }); setBgImage(null); setPendingFile(null); setSavedMsg(true); notify('已恢复默认头像与背景') }
    catch (e) { setError(e instanceof Error ? e.message : '恢复失败') }
  }

  if (!profile) return <div className="page"><div className="card muted center">加载中…</div></div>

  const avatarSrc = avatarPreview || profile.avatarImage || ''
  const previewBg = bg.type === 'default' ? '' : backgroundCss(bg)

  return (
    <div className="page">
      <div className="sub-top">
        <button className="back-btn" onClick={() => back()} aria-label="返回"><ArrowLeft size={17} /> 返回</button>
        <div className="grow"><h1>头像与背景</h1><p className="subtitle">只影响个人中心显示；不影响答题、数据与宠物成长</p></div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {savedMsg && <div className="ok-box" role="status"><Check size={14} /> 已保存</div>}

      {/* ===== 头像 ===== */}
      <div className="section-title"><span>自定义头像</span></div>
      <div className="card">
        <div className="cust-preview-row">
          <div className="cust-avatar-preview" style={{ background: '#fff' }}>{avatarSrc ? <img src={avatarSrc} alt="头像预览" /> : profile.avatar}</div>
          <div style={{ flex: 1 }}>
            <div className="set-seg">
              <button className={avatarTab === 'emoji' ? 'active' : ''} onClick={() => setAvatarTab('emoji')}>表情头像</button>
              <button className={avatarTab === 'upload' ? 'active' : ''} onClick={() => setAvatarTab('upload')}>上传图片</button>
            </div>
            {avatarTab === 'emoji' && (
              <div className="avatar-grid" style={{ marginTop: 8 }}>
                {AVATARS.map((a) => <button key={a} className={`avatar-opt ${!avatarPreview && profile.avatar === a ? 'active' : ''}`} onClick={() => { setAvatarPreview(null); setPendingFile(null) }}>{a}</button>)}
              </div>
            )}
            {avatarTab === 'upload' && (
              <div style={{ marginTop: 8 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => avatarInput.current?.click()}><ImagePlus size={14} /> 选择图片（JPG/PNG/WebP）</button>
                {avatarPreview && (
                  <div className="cust-crop">
                    <label className="field-label">缩放 <span className="muted">{avatarZoom.toFixed(2)}×</span></label>
                    <input type="range" min={1} max={3} step={0.05} value={avatarZoom} onChange={(e) => { const z = Number(e.target.value); setAvatarZoom(z); setAvatarOffX(0); setAvatarOffY(0); void recropAvatar(z, 0, 0) }} />
                    <div className="cust-crop-actions">
                      <button className="btn btn-secondary btn-sm" onClick={async () => { const oy = Math.max(-30, avatarOffY - 14); setAvatarOffY(oy); await recropAvatar(avatarZoom, avatarOffX, oy) }}>上移</button>
                      <button className="btn btn-secondary btn-sm" onClick={async () => { const oy = Math.min(30, avatarOffY + 14); setAvatarOffY(oy); await recropAvatar(avatarZoom, avatarOffX, oy) }}>下移</button>
                    </div>
                    <button className="link-btn" onClick={resetAvatar}><Trash2 size={13} /> 清除自定义头像（用回表情头像）</button>
                  </div>
                )}
              </div>
            )}
            {avatarTab === 'emoji' && <p className="permission-hint">保存后头像会显示在「我的」页面顶部。选择表情头像会自动取消此前上传的图片头像（保存后生效）。</p>}
          </div>
        </div>
      </div>

      <input ref={avatarInput} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { void pickAvatarFile(e.target.files?.[0] ?? null); e.target.value = '' }} />

      {/* ===== 背景 ===== */}
      <div className="section-title"><span>个人中心背景</span></div>
      <div className="card">
        <div className="cust-bg-preview" style={previewBg ? { backgroundImage: previewBg, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
          {avatarSrc ? <img className="cust-bg-avatar" src={avatarSrc} alt="" /> : <span className="cust-bg-avatar">{profile.avatar}</span>}
          <span className="cust-bg-name">{profile.nickname}</span>
        </div>
        <div className="set-seg" style={{ marginTop: 10 }}>
          <button className={bgTab === 'builtin' ? 'active' : ''} onClick={() => setBgTab('builtin')}>内置素材</button>
          <button className={bgTab === 'gradient' ? 'active' : ''} onClick={() => setBgTab('gradient')}>渐变</button>
          <button className={bgTab === 'solid' ? 'active' : ''} onClick={() => setBgTab('solid')}>纯色</button>
          <button className={bgTab === 'image' ? 'active' : ''} onClick={() => setBgTab('image')}>上传图片</button>
        </div>
        {bgTab === 'builtin' && (
          <div className="cust-swatches">
            {BACKGROUND_PRESETS.map((p) => (
              <button key={p.id} className={`cust-swatch ${bg.type === 'builtin' && bg.value === p.id ? 'active' : ''}`} style={{ background: p.css }} title={p.name} onClick={() => { setBgImage(null); setBg({ type: 'builtin', value: p.id }) }}>
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        )}
        {bgTab === 'gradient' && (
          <div className="cust-swatches">
            {GRADIENTS.map((g, i) => (
              <button key={i} className={`cust-swatch ${bg.type === 'gradient' && bg.value === g ? 'active' : ''}`} style={{ background: g }} onClick={() => setBg({ type: 'gradient', value: g })}><span>渐变 {i + 1}</span></button>
            ))}
          </div>
        )}
        {bgTab === 'solid' && (
          <div className="cust-swatches">
            {SOLIDS.map((c) => (
              <button key={c} className={`cust-swatch ${bg.type === 'solid' && bg.value === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setBg({ type: 'solid', value: c })}><span>{c}</span></button>
            ))}
            <label className="cust-color-pick">自定义颜色<input type="color" value={bg.type === 'solid' ? bg.value : '#eef2ff'} onChange={(e) => setBg({ type: 'solid', value: e.target.value })} /></label>
          </div>
        )}
        {bgTab === 'image' && (
          <div style={{ marginTop: 8 }}>
            {bgImage ? <div className="cust-bg-thumb" style={{ backgroundImage: `url(${bgImage})` }} /> : <p className="permission-hint">还没有上传图片</p>}
            <button className="btn btn-secondary btn-sm" onClick={() => bgInput.current?.click()}><ImagePlus size={14} /> {bgImage ? '重新选择图片' : '选择图片'}</button>
            {bgImage && <button className="link-btn" style={{ marginLeft: 10 }} onClick={() => { setBgImage(null); setBg({ type: 'default', value: '' }) }}><Trash2 size={13} /> 移除背景图</button>}
          </div>
        )}
        <p className="permission-hint" style={{ marginTop: 8 }}>背景只显示在「我的」页面顶部区域；答题、考试、冒险等页面保持系统默认背景。</p>
      </div>

      <input ref={bgInput} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { void pickBgFile(e.target.files?.[0] ?? null); e.target.value = '' }} />

      <div className="sheet-actions" style={{ marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={() => { void resetAll() }}><RotateCcw size={15} /> 恢复默认</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}><Check size={15} /> {busy ? '保存中…' : '保存'}</button>
      </div>
      <p className="permission-hint" style={{ marginTop: 10 }}>头像与背景以 dataURL 形式保存在本机 appMeta（profile）里，随 v7 备份一起导出/恢复；刷新后保留。当前版本：v1.2.2</p>
      <p className="permission-hint" style={{ marginTop: 6 }}>本机已存：{profile.avatarImage ? '自定义头像 ✓' : '表情头像'} · {profile.centerBackground && profile.centerBackground.type !== 'default' ? `自定义背景（${({ builtin: '内置素材', image: '图片', gradient: '渐变', solid: '纯色' } as Record<string, string>)[profile.centerBackground.type]}）` : '默认背景'}</p>
      {db && null}
    </div>
  )
}
