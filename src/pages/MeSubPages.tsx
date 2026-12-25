/** v1.2 个人中心子页面：个人资料 / 账号与安全 / 云端同步 / 我的收藏 / 消息中心 / 最近访问 / 学习历史 / 关于 */
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowLeft, User, Mail, LogIn, LogOut, ShieldCheck, RefreshCw, Star, Bell, History, Clock, Trash2, CheckCircle2, XCircle,
  Cloud, Download, Upload, ChevronRight, Info, Search as SearchIcon, MessageCircle, X, RotateCcw,
} from 'lucide-react'
import { db } from '../db'
import { back, navigate } from '../lib/router'
import { APP_VERSION } from '../version'
import { CHANGELOG } from '../lib/changelog'
import { currentAccount, signOut, authMode, signIn, signUp, requestPasswordReset, changePassword, passwordStrength, listAccounts } from '../lib/auth'
import { cloudConfigured, cloudConfig, cloudConfigSource } from '../lib/cloud'
import {
  getProfile, saveProfile, listFavorites, removeFavorite, listMessages, markMessageRead, markAllMessagesRead,
  clearMessages, listRecentVisits, clearRecentVisits, checkIntegrity,
} from '../db/appdata'
import type { Favorite, UserProfile } from '../db/appdata'

function SubTop({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <div className="sub-top">
      <button className="back-btn" onClick={() => back()} aria-label="返回上一页"><ArrowLeft size={17} /> 返回</button>
      <div className="grow"><h1>{title}</h1>{desc && <p className="subtitle">{desc}</p>}</div>
      {right}
    </div>
  )
}

function fmtDateTime(t: number): string { return new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }

// ================= 个人资料 =================

export function ProfilePage({ notify }: { notify: (m: string) => void }) {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [editing, setEditing] = useState(false)
  const [avatar, setAvatar] = useState('🎓')
  const [nickname, setNickname] = useState('')
  const [bio, setBio] = useState('')
  useEffect(() => { void (async () => { const p = await getProfile(); setProfile(p); setAvatar(p.avatar); setNickname(p.nickname); setBio(p.bio) })() }, [])
  const save = async () => {
    const p = await saveProfile({ avatar, nickname: nickname.trim() || '学习者', bio: bio.trim() })
    setProfile(p); setEditing(false); notify('个人资料已保存')
  }
  const AVATARS = ['🎓', '🐣', '🐉', '🐦', '📚', '🧠', '🌟', '🐱', '🐰', '🦊', '🌙', '🍀']
  if (!profile) return <div className="page"><SubTop title="个人资料" /><div className="card muted center">加载中…</div></div>
  const acc = currentAccount()
  return (
    <div className="page">
      <SubTop title="个人资料" desc="修改头像、昵称、个人简介" />
      <div className="card profile-card">
        <div className="profile-avatar-big">{editing ? avatar : profile.avatar}</div>
        {editing ? (
          <>
            <div className="avatar-grid">{AVATARS.map((a) => <button key={a} className={`avatar-opt ${avatar === a ? 'active' : ''}`} onClick={() => setAvatar(a)}>{a}</button>)}</div>
            <label className="field-label" htmlFor="profile-nick">昵称</label>
            <input id="profile-nick" className="input" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={20} />
            <label className="field-label" htmlFor="profile-bio">个人简介</label>
            <textarea id="profile-bio" className="textarea" rows={2} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={120} placeholder="写一句话介绍自己" />
            <div className="sheet-actions">
              <button className="btn btn-secondary" onClick={() => { setEditing(false); setAvatar(profile.avatar); setNickname(profile.nickname); setBio(profile.bio) }}>取消</button>
              <button className="btn btn-primary" onClick={save}>保存</button>
            </div>
          </>
        ) : (
          <>
            <div className="profile-name">{profile.nickname}</div>
            <div className="profile-bio">{profile.bio || '还没有简介'}</div>
            <button className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>编辑资料</button>
            <button className="btn btn-secondary btn-sm" style={{ marginLeft: 8 }} onClick={() => navigate('me/customize')}>头像与背景</button>
          </>
        )}
      </div>
      <div className="list" style={{ marginTop: 12 }}>
        <div className="list-row">
          <User size={17} />
          <div className="grow"><div className="title">账号</div><div className="sub">{acc ? `${acc.mode === 'cloud' ? '云端账号（Supabase）' : '本地账号（仅本机）'} · ${acc.email}` : '本地模式 · 未登录账号'}</div></div>
          <button className="link-btn" onClick={() => navigate('me/account')}>账号与安全</button>
        </div>
        <div className="list-row">
          <Clock size={17} />
          <div className="grow"><div className="title">本地身份</div><div className="sub">{profile.localUserId} · 创建于 {new Date(profile.createdAt).toLocaleDateString('zh-CN')}</div></div>
        </div>
      </div>
    </div>
  )
}

// ================= 账号与安全 =================

export function AccountPage({ notify }: { notify: (m: string) => void }) {
  const [acc, setAcc] = useState<any>(() => currentAccount())
  const [mode, setMode] = useState<'idle' | 'login' | 'signup' | 'reset'>('idle')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [confirmLogout, setConfirmLogout] = useState(false)
  const cloudMode = authMode()
  const pwCheck = password ? passwordStrength(password) : null

  const doAuth = async () => {
    if (busy) return
    setBusy(true); setError(''); setMsg('')
    try {
      if (mode === 'login') {
        const a = await signIn({ email, password }); setAcc(a); notify('登录成功')
        const p = await getProfile(); await saveProfile({ mode: 'account', nickname: a.nickname, avatar: p.avatar || '🎓' })
        setMode('idle')
      } else if (mode === 'signup') {
        const r = await signUp({ email, password })
        if (r.needsEmailConfirm) { setMsg('注册成功！验证邮件已发送，请先到邮箱点击验证链接，再回来登录。'); setMode('login'); setPassword(''); return }
        setAcc(r.account); notify('注册成功并已登录')
        const p = await getProfile(); await saveProfile({ mode: 'account', nickname: r.account.nickname, avatar: p.avatar || '🎓' })
        setMode('idle')
      } else if (mode === 'reset') {
        const r = await requestPasswordReset(email); setMsg(r.message); if (r.ok) setMode('idle')
      }
      setPassword('')
    } catch (e) { setError(e instanceof Error ? e.message : '操作失败') } finally { setBusy(false) }
  }

  const doLogout = () => {
    signOut(); setAcc(null); setConfirmLogout(false); notify('已退出登录；本地学习数据保留')
  }

  const doChangePw = async () => {
    if (busy) return
    setBusy(true); setError(''); setMsg('')
    try { await changePassword(oldPw, newPw); setMsg('密码已修改'); setOldPw(''); setNewPw('') }
    catch (e) { setError(e instanceof Error ? e.message : '修改失败') } finally { setBusy(false) }
  }

  const localAccounts = cloudMode === 'local' ? listAccounts().filter((a) => a.mode === 'local').length : 0

  return (
    <div className="page">
      <SubTop title="账号与安全" desc="登录 · 注册 · 邮箱验证 · 修改密码 · 退出登录" />
      {msg && <div className="card ok-box" role="status">{msg}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}

      {acc ? (
        <>
          <div className="card">
            <div className="acc-line"><ShieldCheck size={18} style={{ color: 'var(--green)' }} /><div><b>{acc.nickname}</b><div className="sub">{acc.email}</div></div></div>
            <div className="acc-meta">
              <span className="chip green">已登录</span>
              <span className="chip">{acc.mode === 'cloud' ? '云端账号（Supabase）' : '本地账号（仅本机）'}</span>
              <span className="chip">{acc.emailVerified ? '邮箱已验证' : '邮箱待验证'}</span>
            </div>
          </div>
          <div className="section-title">修改密码</div>
          <div className="card">
            <label className="field-label" htmlFor="old-pw">{acc.mode === 'cloud' ? '当前密码（云端用已登录令牌校验）' : '原密码'}</label>
            <input id="old-pw" className="input" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoComplete="current-password" />
            <label className="field-label" htmlFor="new-pw">新密码</label>
            <input id="new-pw" className="input" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="至少 8 位，包含字母和数字" autoComplete="new-password" />
            {newPw && <div className="permission-hint">{passwordStrength(newPw).message}</div>}
            <div className="sheet-actions"><button className="btn btn-primary" disabled={busy || !newPw || !passwordStrength(newPw).ok} onClick={doChangePw}>{busy ? '请稍候…' : '修改密码'}</button></div>
          </div>
          <div className="section-title">登录状态管理</div>
          <div className="list">
            <button className="list-row" onClick={() => setConfirmLogout(true)}><LogOut size={17} /><div className="grow"><div className="title" style={{ color: 'var(--red)' }}>退出登录</div><div className="sub">只清除登录状态，学习数据保留在本机</div></div></button>
          </div>
          {confirmLogout && (
            <div className="confirm-box">
              <div><b>退出登录？</b> 本机的课程、题库、答题记录、积分与宠物都会保留；云端数据也保留。</div>
              <div className="sheet-actions"><button className="btn btn-secondary btn-sm" onClick={() => setConfirmLogout(false)}>取消</button><button className="btn btn-danger btn-sm" onClick={doLogout}>确认退出</button></div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="card">
            <div className="acc-line"><User size={18} /><div><b>未登录</b><div className="sub">当前是本地模式：全部功能可用，数据只保存在本机。登录或注册后可跨设备同步。</div></div></div>
            <div className="sheet-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" onClick={() => { setMode('login'); setMsg(''); setError('') }}><LogIn size={15} /> 登录</button>
              <button className="btn btn-secondary btn-sm" onClick={() => { setMode('signup'); setMsg(''); setError('') }}><User size={15} /> 注册</button>
              <button className="btn btn-secondary btn-sm" onClick={() => { setMode('reset'); setMsg(''); setError('') }}><Mail size={15} /> 重置密码</button>
            </div>
            <p className="permission-hint" style={{ marginTop: 8 }}>{cloudMode === 'cloud' ? '云端账号已配置：注册/登录/验证/重置由 Supabase 提供；邮箱验证邮件会发送到你的邮箱。' : '本地账号模式：注册和登录只在这台设备校验（密码以 PBKDF2 哈希保存在本机），不发送邮件。配置云端服务后可跨设备同步同一账号。'}</p>
          </div>
          {mode !== 'idle' && (
            <div className="card" style={{ marginTop: 10 }}>
              <div className="section-title" style={{ margin: '0 0 8px' }}>{mode === 'login' ? '登录' : mode === 'signup' ? '注册' : '重置密码'}</div>
              <label className="field-label" htmlFor="acc-email">邮箱</label>
              <input id="acc-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
              {mode !== 'reset' && (<><label className="field-label" htmlFor="acc-pw">密码</label><input id="acc-pw" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder={mode === 'login' ? '输入密码' : '至少 8 位，包含字母和数字'} /></>)}
              {pwCheck && mode === 'signup' && <div className="permission-hint">{pwCheck.message}</div>}
              <div className="sheet-actions">
                <button className="btn btn-secondary btn-sm" onClick={() => { setMode('idle'); setError(''); setMsg('') }}>取消</button>
                <button className="btn btn-primary btn-sm" disabled={busy || !email || (mode !== 'reset' && !password)} onClick={doAuth}>{busy ? '请稍候…' : mode === 'login' ? '登录' : mode === 'signup' ? '注册' : '发送重置邮件'}</button>
              </div>
            </div>
          )}
        </>
      )}
      {localAccounts > 0 && <p className="permission-hint" style={{ marginTop: 10 }}>本机已有 {localAccounts} 个本地账号；登录其他邮箱不会动本地学习数据。</p>}
      <p className="permission-hint" style={{ marginTop: 10 }}>安全说明：登录不会删除或覆盖本地数据；登录失败不影响本地。当前账号模式：{cloudMode === 'cloud' ? '云端账号（Supabase）' : '本地账号（未配置云端）'}。</p>
    </div>
  )
}

// ================= 云端同步 =================

export function SyncPage({ notify }: { notify: (m: string) => void }) {
  const [st, setSt] = useState<any>(null)
  const [diff, setDiff] = useState<any>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [cfgUrl, setCfgUrl] = useState('')
  const [cfgKey, setCfgKey] = useState('')
  const [cfgMsg, setCfgMsg] = useState('')
  const [cfgErr, setCfgErr] = useState('')
  const [cfgBusy, setCfgBusy] = useState('')
  const [preBackupAt, setPreBackupAt] = useState<number | null>(null)
  const [showCfg, setShowCfg] = useState(false)
  const [stamp, setStamp] = useState(0)
  const acc = currentAccount()
  const configured = cloudConfigured()
  const source = cloudConfigSource()
  const cfg = cloudConfig()

  const load = async () => {
    const { getSyncState, compareWithCloud, getPreSyncBackupInfo, autoSyncAvailable } = await import('../lib/sync')
    const s = await getSyncState()
    setSt({ ...s, autoAvailable: autoSyncAvailable() })
    const pb = await getPreSyncBackupInfo(); setPreBackupAt(pb?.at ?? null)
    if (cloudConfigured() && currentAccount()?.mode === 'cloud') { try { setDiff((await compareWithCloud()).diff) } catch (e) { setError(e instanceof Error ? e.message : '读取云端失败') } }
    else setDiff(null)
  }
  useEffect(() => { void load() }, [stamp])
  useEffect(() => { const t = window.setInterval(() => setStamp((x) => x + 1), 30000); return () => window.clearInterval(t) }, [])
  useEffect(() => { setCfgUrl(cfg?.url ?? ''); setCfgKey('') }, [showCfg, stamp])

  const run = async (kind: 'sync' | 'push' | 'pull' | 'merge' | 'restore') => {
    if (busy) return
    setBusy(kind); setError(''); setMsg('')
    try {
      const sync = await import('../lib/sync')
      if (kind === 'sync') { const r = await sync.syncNow(); setMsg(r.message); notify(r.message) }
      else if (kind === 'push') { await sync.pushLocalToCloud(); setMsg('已把本机数据上传到云端'); notify('上传完成') }
      else if (kind === 'pull') { await sync.pullCloudToLocal(); setMsg('已把云端数据下载并合并到本机（本地已有的数据不会丢）'); notify('下载完成') }
      else if (kind === 'merge') { await sync.mergeCloudIntoLocal(); setMsg('已合并两边数据（按 id/日期去重，不重复发奖）'); notify('合并完成') }
      else if (kind === 'restore') { const r = await sync.restorePreSyncBackup(); setMsg(`已用首次同步前的本机备份恢复（备份时间 ${fmtDateTime(r.at)}，只补缺不删现有数据）`); notify('已恢复同步前备份') }
      await load()
    } catch (e) { const m = e instanceof Error ? e.message : '操作失败'; setError(m); notify(m) } finally { setBusy('') }
  }

  const saveCfg = async () => {
    if (cfgBusy) return
    setCfgBusy('save'); setCfgErr(''); setCfgMsg('')
    try {
      const { setCloudConfig, cloudTestConnection } = await import('../lib/cloud')
      const next = setCloudConfig({ url: cfgUrl, anonKey: cfgKey })
      const t = await cloudTestConnection(next)
      setCfgUrl(next.url); setCfgKey('')
      setCfgMsg(t.ok ? `已保存并生效（${next.url}）· ${t.message}` : `已保存，但${t.message}——请核对 URL 与 anon key`)
      notify(t.ok ? '云端配置已保存' : '云端配置已保存，连接校验未通过')
      setStamp((x) => x + 1)
    } catch (e) { setCfgErr(e instanceof Error ? e.message : '保存失败') } finally { setCfgBusy('') }
  }
  const testCfg = async () => {
    if (cfgBusy) return
    setCfgBusy('test'); setCfgErr(''); setCfgMsg('')
    try {
      const { cloudTestConnection } = await import('../lib/cloud')
      const cfg2 = cfg ?? (cfgUrl && cfgKey ? { url: cfgUrl, anonKey: cfgKey } : null)
      if (!cfg2) throw new Error('先填写并保存项目地址与 anon key')
      const t = await cloudTestConnection(cfg2)
      setCfgMsg(t.message)
      if (!t.ok) setCfgErr(t.message)
    } catch (e) { setCfgErr(e instanceof Error ? e.message : '测试失败') } finally { setCfgBusy('') }
  }
  const clearCfg = async () => {
    const { clearCloudConfig } = await import('../lib/cloud')
    clearCloudConfig(); setCfgUrl(''); setCfgKey(''); setCfgMsg(''); setCfgErr('')
    notify('已清除本机云端配置（如果构建期还配置了 VITE_SUPABASE_* 则仍生效）')
    setStamp((x) => x + 1)
  }

  if (!st) return <div className="page"><SubTop title="云端同步" /><div className="card muted center">加载中…</div></div>
  const autoAvailable = !!st.autoAvailable
  return (
    <div className="page">
      <SubTop title="云端同步" desc="本地优先 · 按类型合并 · 防重复 · 离线补传" />
      {msg && <div className="card ok-box" role="status">{msg}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="card">
        <div className="sync-status-row"><Cloud size={18} /><b>{configured ? (acc?.mode === 'cloud' ? '云端已配置 · 已登录云端账号' : '云端已配置 · 未登录云端账号') : '云端服务未配置（仅本地保存）'}</b></div>
        {configured && cfg && <p className="permission-hint">后端：{cfg.url} · 来源：{source === 'runtime' ? '本机设置' : '构建环境变量'}</p>}
        {configured && acc?.mode !== 'cloud' && <p className="permission-hint">云端已可用，但还没登录云端账号：到「我的 → 账号与安全」注册或登录云端账号（若项目开启了邮箱确认，注册后按邮件里的链接验证；已关闭时注册即登录）。</p>}
        <p className="permission-hint">同步状态：{st.lastResult === 'success' ? '上次同步成功' : st.lastResult === 'failed' ? '上次同步失败' : '还没有同步过'} · 最近同步时间：{st.lastSyncAt ? fmtDateTime(st.lastSyncAt) : '—'}{st.lastError ? `（${st.lastError}）` : ''}{st.dirty ? ' · 本地有尚未同步的更改' : ' · 本地与上次同步一致'}</p>
        <p className="permission-hint">自动同步：{autoAvailable ? '已开启（每 3 分钟最多一次；切回前台、网络恢复时也会尝试）' : (configured ? '登录云端账号后自动开启' : '未配置后端')}</p>
        {!configured && <p className="permission-hint">要开启跨设备同步：在 Supabase 建项目，把 URL 与 anon key 配到构建环境变量或下面「云端服务设置」，并执行 README 里的建表和 RLS 语句。未配置时应用照常本地使用，登录为本地账号模式。</p>}
        <div className="sheet-actions" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" disabled={!!busy || !configured || acc?.mode !== 'cloud'} onClick={() => run('sync')}><RefreshCw size={14} /> {busy === 'sync' ? '同步中…' : '立即同步'}</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy || !configured || acc?.mode !== 'cloud'} onClick={() => run('push')}><Upload size={14} /> 上传本机 → 云端</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy || !configured || acc?.mode !== 'cloud'} onClick={() => run('pull')}><Download size={14} /> 下载云端 → 本地</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy || !configured || acc?.mode !== 'cloud'} onClick={() => run('merge')}><Cloud size={14} /> 合并两边</button>
          <button className="btn btn-secondary btn-sm" onClick={() => { setStamp((x) => x + 1) }}>刷新对比</button>
        </div>
      </div>

      {/* v1.4.1 云端服务设置（本机即时生效，不必重新构建站点） */}
      <div className="section-title"><span>云端服务设置（本机）</span><span className="set-tag">{source === 'runtime' ? '本机设置生效中' : source === 'env' ? '构建期配置生效中' : '未配置'}</span></div>
      <div className="card">
        <p className="permission-hint" style={{ marginBottom: 6 }}>在 Supabase → Project Settings → API 里复制「Project URL」和「anon public key」填到下面，保存后本机立即生效（存在这台设备的浏览器里，不上传）。不想手动填也可用仓库 Secrets（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）随站点发布。</p>
        <button className="btn btn-secondary btn-sm" onClick={() => setShowCfg((v) => !v)}>{showCfg ? '收起设置' : '填写 / 修改云端配置'}</button>
        {showCfg && (
          <div style={{ marginTop: 10 }}>
            {cfgErr && <div className="form-error" role="alert">{cfgErr}</div>}
            {cfgMsg && <div className="ok-box" role="status">{cfgMsg}</div>}
            <label className="field-label" htmlFor="cfg-url">Project URL</label>
            <input id="cfg-url" className="input" type="url" value={cfgUrl} onChange={(e) => setCfgUrl(e.target.value)} placeholder="https://xxxxx.supabase.co" autoComplete="off" spellCheck={false} />
            <label className="field-label" htmlFor="cfg-key" style={{ marginTop: 8 }}>anon public key（公开级别，受 RLS 保护；不要填 service_role）</label>
            <textarea id="cfg-key" className="textarea" rows={3} value={cfgKey} onChange={(e) => setCfgKey(e.target.value)} placeholder="eyJhbGciOi... 或 sb_publishable_..." autoComplete="off" spellCheck={false} />
            <div className="sheet-actions" style={{ flexWrap: 'wrap', marginTop: 8 }}>
              <button className="btn btn-primary btn-sm" disabled={!!cfgBusy || !cfgUrl || !cfgKey} onClick={saveCfg}>{cfgBusy === 'save' ? '保存中…' : '保存并测试'}</button>
              <button className="btn btn-secondary btn-sm" disabled={!!cfgBusy || (!cfg && !(cfgUrl && cfgKey))} onClick={testCfg}>{cfgBusy === 'test' ? '测试中…' : '测试连接'}</button>
              {source === 'runtime' && <button className="btn btn-secondary btn-sm" onClick={clearCfg}>清除本机配置</button>}
            </div>
            <p className="permission-hint" style={{ marginTop: 8 }}>提示：anon key 只用于公开客户端请求；登录后的数据访问由 Supabase 行级安全（RLS）按你的账号 uid 隔离。保存后如需切换账号，到「账号与安全」退出再登录。</p>
          </div>
        )}
      </div>

      {diff && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="sync-diff">
            <div className="sync-diff-col"><b>本机</b><span>课程 {diff.local.courses} · 题目 {diff.local.questions} · 答题 {diff.local.answerHistory}</span><span>错题 {diff.local.wrongQuestions} · 积分流水 {diff.local.rewardLedger} · 签到 {diff.local.rewardDays}</span><span>宠物 {diff.local.pets} · 考试 {diff.local.exams}</span></div>
            <div className="sync-diff-col"><b>云端</b><span>课程 {diff.cloud.courses} · 题目 {diff.cloud.questions} · 答题 {diff.cloud.answerHistory}</span><span>错题 {diff.cloud.wrongQuestions} · 积分流水 {diff.cloud.rewardLedger} · 签到 {diff.cloud.rewardDays}</span><span>宠物 {diff.cloud.pets} · 考试 {diff.cloud.exams}</span></div>
            <div className="sync-diff-sum">仅本地有 {diff.localOnly} 条 · 仅云端有 {diff.cloudOnly} 条 · 内容不同的冲突 {diff.conflicts} 条{diff.cloudUpdatedAt ? ` · 云端更新于 ${String(diff.cloudUpdatedAt).slice(0, 19).replace('T', ' ')}` : ''}</div>
          </div>
        </div>
      )}

      {preBackupAt && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="sync-status-row"><ShieldCheck size={18} /><b>首次同步前的本机安全备份</b></div>
          <p className="permission-hint">已在本机保存了一份同步前的数据快照（{fmtDateTime(preBackupAt)}）。如果同步结果不符合预期，可一键恢复（合并导入，只补缺不删现有数据）。</p>
          <div className="sheet-actions"><button className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => run('restore')}><RotateCcw size={14} /> {busy === 'restore' ? '恢复中…' : '恢复同步前备份'}</button></div>
        </div>
      )}

      <p className="permission-hint" style={{ marginTop: 12 }}>合并规则：答题历史/错题/课程/题目/流水/考试/核查按唯一 id 去重；签到与宝箱按日期去重；错题次数取大、掌握取「任一未掌握则未掌握」；宠物经验取大不倒退；积分余额由流水重算不重复发放；首次同步前先在本机存一份备份，不默认用云端空数据覆盖本地。</p>
    </div>
  )
}


const FAV_KIND_LABEL: Record<string, string> = { feature: '功能', question: '题目', knowledge: '知识点' }

function favNavigate(f: Favorite) {
  if (f.kind === 'feature') { navigate(f.refId); return }
  if (f.kind === 'question') { navigate('learn/search', { q: f.title.slice(0, 20) }); return }
  if (f.kind === 'knowledge') { navigate('grow/weak', f.meta?.courseId ? { courseId: f.meta.courseId } : {}); return }
  navigate('home')
}

export function FavoritesPage({ notify }: { notify: (m: string) => void }) {
  const favs = useLiveQuery(() => listFavorites(), [], [] as Favorite[])
  const [kind, setKind] = useState<'all' | 'feature' | 'question' | 'knowledge'>('all')
  const list = (favs ?? []).filter((f) => kind === 'all' || f.kind === kind)
  return (
    <div className="page">
      <SubTop title="我的收藏" desc="收藏的功能、题目、知识点；点一条直接跳转" />
      <div className="seg-control">
        {(['all', 'feature', 'question', 'knowledge'] as const).map((k) => <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>{k === 'all' ? '全部' : FAV_KIND_LABEL[k]}</button>)}
      </div>
      {list.length === 0 ? (
        <div className="empty"><div className="empty-icon"><Star size={26} /></div><h3>还没有收藏</h3><p>在题目搜索里点题目的收藏按钮、在薄弱知识点里收藏知识点，或在「外观与个性化」里收藏常用功能，这里就会出现。</p></div>
      ) : (
        <div className="list">
          {list.map((f) => (
            <div key={f.id} className="list-row">
              <span className="icon-badge orange"><Star size={16} /></span>
              <button className="grow" style={{ textAlign: 'left' }} onClick={() => favNavigate(f)}>
                <div className="title">{f.title}</div>
                <div className="sub">{FAV_KIND_LABEL[f.kind]} · {new Date(f.createdAt).toLocaleDateString('zh-CN')}</div>
              </button>
              <button className="icon-btn" aria-label="取消收藏" onClick={async () => { await removeFavorite(f.kind, f.refId); notify('已取消收藏') }}><X size={15} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="sheet-actions" style={{ marginTop: 12 }}><button className="btn btn-secondary btn-sm" onClick={() => navigate('me/appearance')}>去设置首页常用功能</button></div>
    </div>
  )
}

// ================= 消息中心 =================

export function MessagesPage({ notify }: { notify: (m: string) => void }) {
  const msgs = useLiveQuery(() => listMessages(), [], [] as any[])
  const [kind, setKind] = useState<string>('all')
  const kinds = ['all', 'review', 'task', 'checkin', 'points', 'level', 'pet', 'medal', 'review-result', 'sync', 'update', 'system']
  const list = (msgs ?? []).filter((m) => kind === 'all' || m.kind === kind)
  const unread = (msgs ?? []).filter((m) => !m.read).length
  return (
    <div className="page">
      <SubTop title="消息中心" desc={`复习提醒 · 任务 · 签到 · 积分 · 升级 · 宠物 · 勋章 · 审核 · 同步${unread ? ` · ${unread} 条未读` : ''}`} right={<button className="btn btn-secondary btn-sm" disabled={unread === 0} onClick={async () => { await markAllMessagesRead(); notify('已全部标为已读') }}><CheckCircle2 size={14} /> 全部已读</button>} />
      <div className="seg-scroll">
        {kinds.map((k) => <button key={k} className={`seg-chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'all' ? '全部' : (({ review: '复习', task: '任务', checkin: '签到', points: '积分', level: '等级', pet: '宠物', medal: '勋章', 'review-result': '审核', sync: '同步', update: '更新', system: '系统' } as Record<string, string>)[k])}</button>)}
      </div>
      {list.length === 0 ? (
        <div className="empty"><div className="empty-icon"><Bell size={26} /></div><h3>暂无消息</h3><p>签到、完成任务、解锁勋章、积分变化、宠物成长、答案审核与同步结果会在这里留下提醒（不会频繁弹窗）。</p></div>
      ) : (
        <div className="list">
          {list.map((m) => (
            <div key={m.id} className={`list-row msg-row ${m.read ? '' : 'unread'}`}>
              <span className={`icon-badge ${m.read ? '' : 'blue'}`}><Bell size={16} /></span>
              <button className="grow" style={{ textAlign: 'left' }} onClick={async () => { await markMessageRead(m.id); if (m.path) navigate(m.path, m.params ?? {}); notify('已读') }}>
                <div className="title">{m.title} {!m.read && <span className="msg-dot" />}</div>
                <div className="sub">{m.body}</div>
                <div className="sub">{new Date(m.at).toLocaleString('zh-CN')}{m.path ? ' · 点击查看' : ''}</div>
              </button>
            </div>
          ))}
        </div>
      )}
      {(msgs ?? []).length > 0 && <div className="sheet-actions" style={{ marginTop: 10 }}><button className="btn btn-secondary btn-sm" onClick={async () => { await clearMessages(); notify('消息已清空') }}><Trash2 size={14} /> 清空消息</button></div>}
    </div>
  )
}

// ================= 最近访问 =================

export function RecentsPage({ notify }: { notify: (m: string) => void }) {
  const [list, setList] = useState<any[]>([])
  const load = async () => setList(await listRecentVisits())
  useEffect(() => { void load() }, [])
  return (
    <div className="page">
      <SubTop title="最近访问" desc="最近打开的页面，可一键继续" right={<button className="btn btn-secondary btn-sm" disabled={list.length === 0} onClick={async () => { await clearRecentVisits(); notify('最近访问已清空'); await load() }}><Trash2 size={14} /> 清除</button>} />
      {list.length === 0 ? <div className="empty"><div className="empty-icon"><History size={26} /></div><h3>还没有访问记录</h3><p>打开的页面会记录在这里（保存在本机）。</p></div> : (
        <div className="list">
          {list.map((v, i) => (
            <button key={i} className="list-row" onClick={() => navigate(v.path, v.params ?? {})}>
              <span className="icon-badge purple"><History size={16} /></span>
              <div className="grow"><div className="title">{v.title}</div><div className="sub">{v.path} · {fmtDateTime(v.at)}</div></div>
              <ChevronRight size={16} className="chevron" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ================= 学习历史 =================

export function LearningHistoryPage() {
  const rounds = useLiveQuery(() => db.rounds.orderBy('startedAt').reverse().limit(30).toArray(), [], [])
  const history = useLiveQuery(() => db.answerHistory.orderBy('answeredAt').reverse().limit(40).toArray(), [], [])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const cm = new Map(courses.map((c) => [c.id, c.name]))
  return (
    <div className="page">
      <SubTop title="学习历史" desc="最近刷题轮次与答题记录（真实记录）" />
      <div className="section-title"><span>刷题轮次（{rounds?.length ?? 0}）</span></div>
      {(rounds ?? []).length === 0 ? <div className="card muted center">还没有刷题轮次</div> : (
        <div className="list">
          {(rounds ?? []).map((r) => (
            <div key={r.id} className="list-row">
              <span className="icon-badge purple"><Clock size={16} /></span>
              <div className="grow"><div className="title">{cm.get(r.courseId) ?? '已删除课程'} · {r.mode === 'wrong' ? '错题练习' : '刷题'}</div><div className="sub">{new Date(r.startedAt).toLocaleString('zh-CN')} · 抽了 {r.questionIds.length} 题 · {r.status === 'finished' ? '已完成' : '进行中'}</div></div>
            </div>
          ))}
        </div>
      )}
      <div className="section-title"><span>最近答题（{history?.length ?? 0}）</span></div>
      {(history ?? []).length === 0 ? <div className="card muted center">还没有答题记录</div> : (
        <div className="list">
          {(history ?? []).map((a) => (
            <div key={a.id} className="list-row">
              <span className={`icon-badge ${a.pending ? 'orange' : a.isCorrect ? 'green' : 'red'}`}>{a.pending ? <Info size={15} /> : a.isCorrect ? <CheckCircle2 size={15} /> : <XCircle size={15} />}</span>
              <div className="grow"><div className="title">{cm.get(a.courseId) ?? '已删除课程'}</div><div className="sub">{new Date(a.answeredAt).toLocaleString('zh-CN')} · 作答「{a.userAnswer || '空'}」· {a.pending ? '待核实（不判分）' : a.isCorrect ? '答对' : '答错'} · 答案「{a.correctAnswer || '空'}」</div></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ================= 关于 =================

export function AboutPage({ notify }: { notify: (m: string) => void }) {
  const [integrity, setIntegrity] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const runCheck = async () => { setBusy(true); setIntegrity(await checkIntegrity()); setBusy(false) }
  return (
    <div className="page">
      <SubTop title="关于" desc="版本信息 · 更新日志 · 数据说明" />
      <div className="card about-hero">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
        <div><div className="about-name">广开智能答题助手</div><div className="about-ver">v{APP_VERSION} · PWA / iOS 离线可用</div></div>
      </div>
      {/* v1.4.0：更新日志只有一条入口，点进去按版本逐条列 */}
      <button className="list-row about-changelog-entry" onClick={() => navigate('me/changelog')}>
        <span className="icon-badge blue"><Info size={16} /></span>
        <div className="grow"><div className="title">更新日志</div><div className="sub">共 {CHANGELOG.length} 个版本 · 最新 v{APP_VERSION}「{CHANGELOG[0]?.title ?? ''}」</div></div>
        <ChevronRight size={16} className="chevron" />
      </button>
      <div className="section-title">数据说明</div>
      <div className="list">
        <div className="list-row"><span className="icon-badge green"><ShieldCheck size={16} /></span><div className="grow"><div className="title">数据只保存在本机 IndexedDB</div><div className="sub">课程/题库/错题/答题历史/积分/宠物/勋章/质量记录/审核记录均可导出 JSON 备份并恢复</div></div></div>
        <div className="list-row"><span className="icon-badge blue"><SearchIcon size={16} /></span><div className="grow"><div className="title">AI 与联网搜索</div><div className="sub">DeepSeek Key 与搜索 Key 只存本机；答案搜索只给建议，必须人工确认才写入题库</div></div></div>
      </div>
      <div className="sheet-actions" style={{ marginTop: 12 }}>
        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={runCheck}>{busy ? '检查中…' : '数据完整性检查'}</button>
        <button className="btn btn-secondary btn-sm" onClick={() => notify('反馈入口：刷题页「题目有问题？」')}><MessageCircle size={14} /> 意见反馈</button>
      </div>
      {integrity && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="section-title" style={{ margin: '0 0 6px' }}>{integrity.ok ? '✓ 数据完整性检查通过' : `发现 ${integrity.issues.length} 类问题（不影响使用）`}</div>
          <div className="permission-hint">课程 {integrity.counts.courses} · 题目 {integrity.counts.questions} · 错题 {integrity.counts.wrongQuestions} · 答题 {integrity.counts.answerHistory} · 考试 {integrity.counts.exams} · 积分流水 {integrity.counts.rewardLedger} · 签到 {integrity.counts.rewardDays} · 收藏 {integrity.counts.favorites}</div>
          {integrity.issues.map((it: any, i: number) => <div key={i} className="issue-row"><XCircle size={14} /> <b>{it.detail}</b>（{it.count}）</div>)}
        </div>
      )}
      <p className="permission-hint center" style={{ marginTop: 14 }}>v{APP_VERSION} · 固定地址 <a href="https://17512074835.github.io/guangkai-assistant/" target="_blank" rel="noreferrer">17512074835.github.io/guangkai-assistant</a></p>
    </div>
  )
}

/** v1.4.0 更新日志页：按版本逐条列（当前版本在最上面） */
export function ChangelogPage() {
  return (
    <div className="page">
      <SubTop title="更新日志" desc={`共 ${CHANGELOG.length} 个版本 · 当前 v${APP_VERSION}`} />
      {CHANGELOG.map((c) => (
        <div key={c.version} className="card changelog-card">
          <div className="changelog-head">
            <b>v{c.version} · {c.title}</b>
            {c.version === APP_VERSION && <span className="chip blue">当前版本</span>}
            <span className="changelog-date">{c.date}</span>
          </div>
          <ul className="adv-rule-list changelog-list">
            {c.items.map((it, i) => <li key={i}>{it}</li>)}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** 我的学习中心 */
export function LearningCenter() {
  return (
    <div className="page">
      <SubTop title="我的学习" desc="积分与等级 · 收藏 · 消息 · 最近访问 · 学习历史" />
      <div className="list">
        <button className="list-row" onClick={() => navigate('me/rewards')}><span className="icon-badge orange"><Star size={16} /></span><div className="grow"><div className="title">我的积分与等级</div><div className="sub">积分余额、获取明细、等级、成就勋章、签到日历</div></div><ChevronRight size={16} className="chevron" /></button>
        <button className="list-row" onClick={() => navigate('me/favorites')}><span className="icon-badge purple"><Star size={16} /></span><div className="grow"><div className="title">我的收藏</div><div className="sub">收藏的功能、题目、知识点</div></div><ChevronRight size={16} className="chevron" /></button>
        <button className="list-row" onClick={() => navigate('me/messages')}><span className="icon-badge blue"><Bell size={16} /></span><div className="grow"><div className="title">我的消息</div><div className="sub">提醒、奖励、审核、同步通知</div></div><ChevronRight size={16} className="chevron" /></button>
        <button className="list-row" onClick={() => navigate('me/recents')}><span className="icon-badge green"><History size={16} /></span><div className="grow"><div className="title">最近访问</div><div className="sub">最近打开的页面</div></div><ChevronRight size={16} className="chevron" /></button>
        <button className="list-row" onClick={() => navigate('me/history')}><span className="icon-badge orange"><Clock size={16} /></span><div className="grow"><div className="title">学习历史</div><div className="sub">刷题轮次与答题记录</div></div><ChevronRight size={16} className="chevron" /></button>
      </div>
    </div>
  )
}
