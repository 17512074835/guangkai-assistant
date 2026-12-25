/** v1.2 账号系统：本地账号模式（无云端也可注册/登录，密码 PBKDF2 哈希保存在本机）
 *  + 云端账号（Supabase，配置了 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 时启用：真实注册/登录/邮箱验证/重置密码/修改密码）
 *  统一接口：auth.signUp / signIn / signOut / recover / changePassword / status
 */
import { cloudConfigured, cloudSignUp, cloudSignIn, cloudRefreshToken, cloudSignOut, cloudRecover, cloudUpdatePassword } from './cloud'

export type AuthMode = 'local' | 'cloud'

export interface Account {
  id: string
  email: string
  nickname: string
  mode: AuthMode
  /** 云端：access token（仅本机保存）；本地：空 */
  accessToken?: string
  /** v1.4.1 云端：refresh token（仅本机保存，用于 access token 过期后自动续期） */
  refreshToken?: string
  /** v1.4.1 云端：access token 预计过期时间戳（毫秒） */
  tokenExpiresAt?: number
  /** 云端邮箱是否已验证（本地账号视为已验证） */
  emailVerified: boolean
  /** 本地账号的密码哈希（仅本地模式） */
  passwordHash?: string
  passwordSalt?: string
  createdAt: number
  lastLoginAt: number
}

export interface AuthState {
  account: Account | null
  /** 所有已注册的本地账号（邮箱 → 账号），用于登录校验 */
  accounts: Account[]
}

const AUTH_KEY = 'gk-auth-v12'
const CURRENT_KEY = 'gk-auth-current-v12'

function loadAll(): Account[] {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || '[]') as Account[] } catch { return [] }
}
function saveAll(list: Account[]): void {
  try { localStorage.setItem(AUTH_KEY, JSON.stringify(list)) } catch { /* ignore */ }
}
function loadCurrentId(): string | null {
  try { return localStorage.getItem(CURRENT_KEY) } catch { return null }
}
function saveCurrentId(id: string | null): void {
  try { if (id) localStorage.setItem(CURRENT_KEY, id); else localStorage.removeItem(CURRENT_KEY) } catch { /* ignore */ }
}

// ---------- 密码哈希（PBKDF2-SHA256，本地账号用；不是加密安全替代品，但避免明文保存） ----------

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const salt = new Uint8Array(saltHex.match(/.{1,2}/g)?.map((h) => parseInt(h, 16)) ?? [])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' }, key, 256)
  return toHex(bits)
}

function randomSalt(): string {
  const a = new Uint8Array(16)
  crypto.getRandomValues(a)
  return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------- 校验 ----------

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email ?? '').trim())
}

export function passwordStrength(pw: string): { ok: boolean; message: string; score: 0 | 1 | 2 | 3 } {
  const p = pw ?? ''
  if (p.length < 8) return { ok: false, message: '密码至少 8 位', score: 0 }
  let score = 0
  if (/[a-z]/.test(p)) score++
  if (/[A-Z]/.test(p)) score++
  if (/\d/.test(p)) score++
  if (/[^A-Za-z0-9]/.test(p)) score++
  if (score < 2) return { ok: false, message: '密码需包含字母和数字，或更长的混合字符', score: score as 1 }
  return { ok: true, message: score >= 3 ? '密码强度良好' : '密码可用', score: Math.min(3, score) as 2 | 3 }
}

// ---------- 对外 API ----------

export function authMode(): AuthMode {
  return cloudConfigured() ? 'cloud' : 'local'
}

export function currentAccount(): Account | null {
  const id = loadCurrentId()
  if (!id) return null
  return loadAll().find((a) => a.id === id) ?? null
}

export function listAccounts(): Account[] {
  return loadAll()
}

export async function signUp(input: { email: string; password: string; nickname?: string }): Promise<{ account: Account; needsEmailConfirm: boolean }> {
  const email = input.email.trim().toLowerCase()
  if (!isValidEmail(email)) throw new Error('邮箱格式不正确')
  const pw = passwordStrength(input.password)
  if (!pw.ok) throw new Error(pw.message)
  const nickname = (input.nickname ?? '').trim() || email.split('@')[0]
  if (cloudConfigured()) {
    let r: Awaited<ReturnType<typeof cloudSignUp>>
    try { r = await cloudSignUp(email, input.password) } catch (e) {
      const m = e instanceof Error ? e.message : ''
      if (/already registered|already exists|user_already_exists/i.test(m)) throw new Error('这个邮箱已经在云端注册过了。请直接点「登录」；忘记密码可以点「忘记密码」用邮箱重设。')
      if (/password should be|password.*least|weak password/i.test(m)) throw new Error('密码不符合要求：至少 8 位，且同时包含字母和数字。')
      throw e
    }
    const acc: Account = { id: 'cloud:' + r.userId, email, nickname, mode: 'cloud', accessToken: r.accessToken ?? undefined, refreshToken: r.refreshToken ?? undefined, tokenExpiresAt: r.accessToken && r.expiresIn ? Date.now() + r.expiresIn * 1000 : undefined, emailVerified: !r.needsEmailConfirm, createdAt: Date.now(), lastLoginAt: r.needsEmailConfirm ? 0 : Date.now() }
    const all = loadAll().filter((a) => a.id !== acc.id)
    saveAll([acc, ...all])
    if (r.accessToken) saveCurrentId(acc.id)
    return { account: acc, needsEmailConfirm: r.needsEmailConfirm }
  }
  // 本地账号
  const all = loadAll()
  if (all.some((a) => a.email === email && a.mode === 'local')) throw new Error('该邮箱已注册（本地账号），请直接登录')
  const salt = randomSalt()
  const hash = await hashPassword(input.password, salt)
  const acc: Account = { id: 'local:' + email, email, nickname, mode: 'local', emailVerified: true, passwordHash: hash, passwordSalt: salt, createdAt: Date.now(), lastLoginAt: Date.now() }
  saveAll([acc, ...all])
  saveCurrentId(acc.id)
  return { account: acc, needsEmailConfirm: false }
}

export async function signIn(input: { email: string; password: string }): Promise<Account> {
  const email = input.email.trim().toLowerCase()
  if (!isValidEmail(email)) throw new Error('邮箱格式不正确')
  if (cloudConfigured()) {
    let r: Awaited<ReturnType<typeof cloudSignIn>>
    try { r = await cloudSignIn(email, input.password) } catch (e) {
      const m = e instanceof Error ? e.message : ''
      if (/invalid login credentials|invalid_credentials/i.test(m)) throw new Error('邮箱或密码不正确。请检查密码大小写和空格；忘记密码可点「忘记密码」用邮箱重设，或换一个邮箱重新注册。')
      if (/email not confirmed|email_not_confirmed/i.test(m)) throw new Error('这个邮箱还没验证：请到邮箱点确认链接后再回来登录。')
      throw e
    }
    const existing = loadAll().find((a) => a.id === 'cloud:' + r.userId)
    const acc: Account = { id: 'cloud:' + r.userId, email, nickname: existing?.nickname ?? email.split('@')[0], mode: 'cloud', accessToken: r.accessToken ?? undefined, refreshToken: r.refreshToken ?? existing?.refreshToken, tokenExpiresAt: r.expiresIn ? Date.now() + r.expiresIn * 1000 : undefined, emailVerified: true, createdAt: existing?.createdAt ?? Date.now(), lastLoginAt: Date.now() }
    saveAll([acc, ...loadAll().filter((a) => a.id !== acc.id)])
    saveCurrentId(acc.id)
    return acc
  }
  const acc = loadAll().find((a) => a.email === email && a.mode === 'local')
  if (!acc) throw new Error('没有找到这个邮箱的本地账号，请先注册')
  const hash = await hashPassword(input.password, acc.passwordSalt ?? '')
  if (hash !== acc.passwordHash) throw new Error('密码不正确')
  saveCurrentId(acc.id)
  saveAll(loadAll().map((a) => (a.id === acc.id ? { ...a, lastLoginAt: Date.now() } : a)))
  return { ...acc, lastLoginAt: Date.now() }
}

/** 退出登录：只清当前登录状态，不动本地数据 */
export function signOut(): void {
  const acc = currentAccount()
  if (acc?.mode === 'cloud' && acc.accessToken) { void cloudSignOut(acc.accessToken) }
  saveCurrentId(null)
}

/** v1.4.1：拿到可用的云端 access token——快过期（或 force）且手里有 refresh token 时先续期一次 */
export async function ensureFreshAccessToken(opts: { force?: boolean; skewMs?: number } = {}): Promise<string | null> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud') return null
  const skew = opts.skewMs ?? 60 * 1000
  const fresh = !!acc.accessToken && !opts.force && (!acc.tokenExpiresAt || Date.now() + skew < acc.tokenExpiresAt)
  if (fresh) return acc.accessToken!
  if (!acc.refreshToken || !cloudConfigured()) return acc.accessToken ?? null
  const r = await cloudRefreshToken(acc.refreshToken)
  const all = loadAll()
  const updated: Account = { ...acc, accessToken: r.accessToken ?? acc.accessToken, refreshToken: r.refreshToken ?? acc.refreshToken, tokenExpiresAt: r.expiresIn ? Date.now() + r.expiresIn * 1000 : acc.tokenExpiresAt }
  saveAll(all.map((a) => (a.id === acc.id ? updated : a)))
  return updated.accessToken ?? null
}

/** v1.4.1：邮件确认/魔法链接回到站点后，用回调里的 tokens 建立云端登录态（user id 从 access token 的 JWT 载荷解析） */
export function adoptCloudSession(input: { accessToken: string; refreshToken?: string | null; expiresIn?: number | null; email?: string }): Account | null {
  const payload = decodeJwtPayload(input.accessToken)
  const userId = String(payload?.sub ?? '')
  if (!userId) return null
  const email = (input.email || String(payload?.email ?? '')).toLowerCase()
  const all = loadAll()
  const existing = all.find((a) => a.id === 'cloud:' + userId)
  const acc: Account = {
    ...(existing ?? { createdAt: Date.now() }),
    id: 'cloud:' + userId,
    email: email || existing?.email || '',
    nickname: existing?.nickname || (email ? email.split('@')[0] : '学习者'),
    mode: 'cloud',
    accessToken: input.accessToken,
    refreshToken: input.refreshToken ?? existing?.refreshToken,
    tokenExpiresAt: typeof input.expiresIn === 'number' ? Date.now() + input.expiresIn * 1000 : undefined,
    emailVerified: true,
    lastLoginAt: Date.now(),
  } as Account
  saveAll([acc, ...all.filter((a) => a.id !== acc.id)])
  saveCurrentId(acc.id)
  return acc
}

/** 解析 JWT 的 payload 段（不校验签名：仅用于本地读取 sub/email；鉴权仍以服务端为准） */
export function decodeJwtPayload(token: string): Record<string, any> | null {
  try {
    const part = String(token).split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const json = decodeURIComponent(Array.from(atob(pad)).map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''))
    return JSON.parse(json)
  } catch { return null }
}

/** 密码重置：云端走 Supabase 邮件；本地账号返回明确提示（无邮箱服务） */
export async function requestPasswordReset(email: string): Promise<{ ok: boolean; message: string }> {
  if (!isValidEmail(email)) throw new Error('邮箱格式不正确')
  if (cloudConfigured()) {
    await cloudRecover(email.trim().toLowerCase())
    return { ok: true, message: '密码重置邮件已发送，请查收邮箱并按链接设置新密码。' }
  }
  return { ok: false, message: '当前为本地账号模式（未配置云端服务），无法发送重置邮件。可用注册时使用的邮箱与密码继续登录；若忘记密码，可在登录页用同一邮箱重新注册一个新的本地账号（不会影响已有本地学习数据）。' }
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  const acc = currentAccount()
  if (!acc) throw new Error('请先登录')
  const pw = passwordStrength(newPassword)
  if (!pw.ok) throw new Error(pw.message)
  if (acc.mode === 'cloud') {
    if (!acc.accessToken) throw new Error('云端会话已失效，请重新登录')
    await cloudUpdatePassword(acc.accessToken, newPassword)
    return
  }
  const hash = await hashPassword(oldPassword, acc.passwordSalt ?? '')
  if (hash !== acc.passwordHash) throw new Error('原密码不正确')
  const salt = randomSalt()
  const newHash = await hashPassword(newPassword, salt)
  saveAll(loadAll().map((a) => (a.id === acc.id ? { ...a, passwordHash: newHash, passwordSalt: salt } : a)))
}

/** 重新发送验证邮件（云端：通过重新注册同邮箱触发；本地：无需验证） */
export async function resendVerification(email: string, password: string): Promise<string> {
  if (!cloudConfigured()) return '本地账号无需邮箱验证。'
  await cloudSignUp(email.trim().toLowerCase(), password)
  return '如果该邮箱尚未验证，验证邮件已重新发送。'
}

/** 更新昵称 */
export function updateAccountNickname(nickname: string): void {
  const acc = currentAccount()
  if (!acc) return
  saveAll(loadAll().map((a) => (a.id === acc.id ? { ...a, nickname: nickname.trim() || a.nickname } : a)))
}
