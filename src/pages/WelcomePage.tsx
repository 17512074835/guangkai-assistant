/** 欢迎页 + 登录/注册（v1.2）：首次打开显示；可登录、注册、直接本地模式 */
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { LogIn, UserPlus, Smartphone, Loader2, X, Mail, Lock, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { db } from '../db'
import { authMode, signIn, signUp, requestPasswordReset } from '../lib/auth'
import { saveProfile } from '../db/appdata'
import { navigate } from '../lib/router'
import { APP_VERSION } from '../version'

function AuthShell({ children, onClose }: { children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="auth-page">
      <div className="auth-card">
        {onClose && <button className="icon-btn auth-close" onClick={onClose} aria-label="关闭"><X size={18} /></button>}
        {children}
      </div>
    </div>
  )
}

/** 欢迎页（未选择模式时显示）：登录 / 注册 / 本地模式 */
export function WelcomePage({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [showLogin, setShowLogin] = useState(false)
  const [showSignup, setShowSignup] = useState(false)
  const [showReset, setShowReset] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState('')
  // v1.4.4：邮件重置链接失效回跳时（#error=...otp_expired），直接打开「重置密码」并显示中文提示
  useEffect(() => {
    try {
      const e = sessionStorage.getItem('gk-auth-error')
      if (e) { sessionStorage.removeItem('gk-auth-error'); setMsg(e); setShowReset(true); return }
      const h = window.location.hash || ''
      if (/(?:^#|&)error_code=/.test(h) || /(?:^#|&)error=/.test(h)) {
        import('../lib/router').then((m) => {
          const m2 = m.authErrorHashMessage(h)
          if (m2) { setMsg(m2); setShowReset(true) }
        })
      }
    } catch { /* ignore */ }
  }, [])
  const questions = useLiveQuery(() => db.questions.count(), [], 0)
  const courses = useLiveQuery(() => db.courses.count(), [], 0)
  const mode = authMode()

  const enterLocal = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await saveProfile({ mode: 'local' })
      onDone()
    } catch (e) { setError(e instanceof Error ? e.message : '进入失败') } finally { setBusy(false) }
  }

  const doLogin = async () => {
    if (busy) return
    setBusy(true); setError(''); setMsg('')
    try {
      const acc = await signIn({ email, password })
      await saveProfile({ mode: 'account', nickname: acc.nickname, avatar: '🎓' })
      onDone()
    } catch (e) { setError(e instanceof Error ? e.message : '登录失败') } finally { setBusy(false) }
  }

  const doSignup = async () => {
    if (busy) return
    setBusy(true); setError(''); setMsg('')
    try {
      const r = await signUp({ email, password, nickname })
      if (r.needsEmailConfirm) {
        setMsg('注册成功！验证邮件已发送到你的邮箱，请先到邮箱点击验证链接，然后回到这里登录。')
        setShowSignup(false); setShowLogin(true)
        return
      }
      await saveProfile({ mode: 'account', nickname: r.account.nickname, avatar: '🎓' })
      onDone()
    } catch (e) { setError(e instanceof Error ? e.message : '注册失败') } finally { setBusy(false) }
  }

  const doReset = async () => {
    if (busy) return
    setBusy(true); setError(''); setMsg('')
    try {
      const r = await requestPasswordReset(email)
      setMsg(r.message)
      if (r.ok) setShowReset(false)
    } catch (e) { setError(e instanceof Error ? e.message : '发送失败') } finally { setBusy(false) }
  }

  // ---------- 登录 / 注册 / 重置 ----------
  if (showLogin || showSignup || showReset) {
    const isLogin = showLogin
    const isReset = showReset
    return (
      <AuthShell onClose={() => { setShowLogin(false); setShowSignup(false); setShowReset(false); setError(''); setMsg('') }}>
        <div className="auth-logo"><img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" /></div>
        <h1 className="auth-title">{isReset ? '重置密码' : isLogin ? '登录账号' : '注册账号'}</h1>
        <p className="auth-sub">{isReset ? '输入注册邮箱，我们会发送密码重置链接' : isLogin ? '使用邮箱和密码登录，登录后可跨设备同步学习数据' : '用邮箱注册账号；本地模式的数据会保留在本机'}</p>

        {msg && <div className="auth-msg" role="status">{msg}</div>}
        {error && <div className="form-error" role="alert">{error}</div>}

        <div className="auth-field">
          <label htmlFor="auth-email"><Mail size={14} /> 邮箱</label>
          <input id="auth-email" className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </div>
        {!isReset && (
          <div className="auth-field">
            <label htmlFor="auth-pw"><Lock size={14} /> 密码</label>
            <div className="auth-pw-wrap">
              <input id="auth-pw" className="input" type={showPw ? 'text' : 'password'} autoComplete={isLogin ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={isLogin ? '输入密码' : '至少 8 位，包含字母和数字'} />
              <button type="button" className="icon-btn auth-pw-eye" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? '隐藏密码' : '显示密码'}>{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
          </div>
        )}
        {showSignup && (
          <div className="auth-field">
            <label htmlFor="auth-nick">昵称（可选）</label>
            <input id="auth-nick" className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="怎么称呼你" maxLength={20} />
          </div>
        )}

        <button className="btn btn-primary btn-block auth-submit" onClick={isReset ? doReset : isLogin ? doLogin : doSignup} disabled={busy || !email.trim() || (!isReset && !password)}>
          {busy ? <Loader2 size={16} className="spin" /> : isReset ? <Mail size={16} /> : isLogin ? <LogIn size={16} /> : <UserPlus size={16} />}
          {busy ? '请稍候…' : isReset ? '发送重置邮件' : isLogin ? '登录' : '注册'}
        </button>

        <div className="auth-links">
          {isLogin && <button className="link-btn" onClick={() => { setShowReset(true); setShowLogin(false); setError('') }}>忘记密码？</button>}
          {!isReset && <button className="link-btn" onClick={() => { if (isLogin) { setShowLogin(false); setShowSignup(true) } else { setShowSignup(false); setShowLogin(true) } setError(''); setMsg('') }}>{isLogin ? '没有账号？去注册' : '已有账号？去登录'}</button>}
          <button className="link-btn" onClick={() => { setShowLogin(false); setShowSignup(false); setShowReset(false); setError(''); setMsg('') }}>返回</button>
        </div>
        <p className="auth-note">
          {mode === 'cloud'
            ? `当前使用云端账号（Supabase）。${isReset ? '重置邮件由云端发送。' : '登录后可在「我的 → 云端同步」同步学习数据。'}`
            : '当前为本地账号模式（云端服务未配置）：注册和登录只在本机校验，学习数据保存在本机 IndexedDB。配置云端服务后同一账号可跨设备同步。'}
        </p>
      </AuthShell>
    )
  }

  // ---------- 欢迎页 ----------
  return (
    <div className="welcome-page">
      <div className="welcome-glow" />
      <div className="welcome-inner">
        <div className="welcome-logo"><img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="广开智能答题助手" /></div>
        <h1 className="welcome-title">广开智能答题助手</h1>
        <p className="welcome-sub">广东开放大学 · 你的个人学习平台</p>
        <p className="welcome-hello">欢迎回来，今天也一起把题刷明白。</p>

        <div className="welcome-stats">
          {/* v1.2.4：不再使用写死的兜底数字（10 / 3164），只显示本地库真实统计；空库显示「—」 */}
          <div><b>{courses > 0 ? courses : '—'}</b><span>门课程</span></div>
          <div><b>{questions > 0 ? questions : '—'}</b><span>道题目</span></div>
          <div><b>离线</b><span>可用</span></div>
        </div>

        {error && <div className="form-error" role="alert" style={{ marginBottom: 10 }}>{error}</div>}
        {msg && <div className="auth-msg" role="status" style={{ marginBottom: 10 }}>{msg}</div>}

        <div className="welcome-actions">
          <button className="btn btn-primary btn-block welcome-btn" onClick={() => { setShowLogin(true); setMsg('') }}><LogIn size={18} /> 登录账号</button>
          <button className="btn btn-secondary btn-block welcome-btn" onClick={() => { setShowSignup(true); setMsg('') }}><UserPlus size={18} /> 注册账号</button>
          <button className="btn btn-ghost btn-block welcome-btn welcome-local" onClick={enterLocal} disabled={busy}><Smartphone size={18} /> {busy ? '进入中…' : '先直接体验（本地模式）'}</button>
        </div>

        <p className="welcome-note">
          <ShieldCheck size={13} /> 本地模式不需要登录即可使用全部功能，数据只保存在这台设备上；之后可在「我的」里随时绑定账号。
        </p>
        <p className="welcome-ver">v{APP_VERSION} · 本地优先 · {mode === 'cloud' ? '已配置云端账号' : '本地账号模式'}</p>
      </div>
    </div>
  )
}

/** 登录/注册/重置独立页面版本（供导航到 login/signup 时使用） */
export function AuthPage({ onDone, onCancel }: { onDone?: () => void; onCancel?: () => void }) {
  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onCancel ?? (() => navigate('me'))}><ChevronLeftIcon /> 返回</button>
      </div>
      <WelcomePage onDone={() => { onDone?.(); navigate('home') }} />
    </div>
  )
}

function ChevronLeftIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
}
