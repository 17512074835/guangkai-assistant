/** 云端账号/同步后端适配（v1.4.1 云端同步：Supabase 或任意兼容 Supabase REST/Auth 协议的自建后端）
 *  - 配置来源（按优先级）：
 *      1) 本机设置（SyncPage「云端服务设置」写入 localStorage `gk-cloud-cfg-v1`，即时生效、无需重新构建，适合个人自建/临时切换项目）
 *      2) 构建环境变量 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY（GitHub Actions Secrets，随站点发给所有访问者）
 *  - 未配置：应用使用「本地账户」（密码只在本机以 PBKDF2 哈希保存），云端同步入口明确说明未配置，不伪造成功。
 *  - 发布前端只使用 anon key（公开级别），受后端 RLS 保护；service_role 密钥绝不进入前端。
 *  - v1.4.1：支持 refresh_token 续期（access token 过期后由 sync 层自动刷新并重试一次）。
 */

const env = (import.meta as any).env ?? {}

export interface CloudConfig {
  url: string
  anonKey: string
}

export type CloudConfigSource = 'runtime' | 'env'

const CFG_KEY = 'gk-cloud-cfg-v1'

/** 归一化后端地址：去尾部斜杠；误填了 /rest/v1 或 /auth/v1 后缀时自动去掉 */
export function normalizeCloudUrl(raw: string): string {
  let u = String(raw ?? '').trim().replace(/\/+$/, '')
  u = u.replace(/\/rest\/v1$/i, '').replace(/\/auth\/v1$/i, '')
  return u
}

/** 只接受 http(s) 地址，避免误填或危险 scheme 被拿去做请求 */
export function isValidCloudUrl(raw: string): boolean {
  try {
    const u = new URL(normalizeCloudUrl(raw))
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch { return false }
}

function readRuntimeConfig(): CloudConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(CFG_KEY)
    if (!raw) return null
    const j = JSON.parse(raw) as Partial<CloudConfig>
    const url = normalizeCloudUrl(j.url ?? '')
    const anonKey = String(j.anonKey ?? '').trim()
    if (!url || !anonKey || !isValidCloudUrl(url)) return null
    return { url, anonKey }
  } catch { return null }
}

export function cloudConfig(): CloudConfig | null {
  const rt = readRuntimeConfig()
  if (rt) return rt
  const url = normalizeCloudUrl(env.VITE_SUPABASE_URL ?? '')
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (!url || !anonKey || !isValidCloudUrl(url)) return null
  return { url, anonKey }
}

export function cloudConfigured(): boolean {
  return cloudConfig() !== null
}

/** 当前配置来源：本机设置 / 构建环境变量 / 未配置 */
export function cloudConfigSource(): CloudConfigSource | null {
  if (readRuntimeConfig()) return 'runtime'
  if (cloudConfigured()) return 'env'
  return null
}

/** 保存本机云端配置（即时生效；主题/资料等本地数据不受影响） */
export function setCloudConfig(input: { url: string; anonKey: string }): CloudConfig {
  const url = normalizeCloudUrl(input.url)
  const anonKey = String(input.anonKey ?? '').trim()
  if (!url || !anonKey) throw new Error('请填写完整的项目地址（URL）与 anon key')
  if (!isValidCloudUrl(url)) throw new Error('项目地址需以 https:// 或 http:// 开头')
  if (/\s/.test(anonKey)) throw new Error('anon key 中间不能有空格或换行')
  const cfg: CloudConfig = { url, anonKey }
  if (typeof localStorage !== 'undefined') localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
  return cfg
}

export function clearCloudConfig(): void {
  try { if (typeof localStorage !== 'undefined') localStorage.removeItem(CFG_KEY) } catch { /* ignore */ }
}

/** 后端返回 401/403 鉴权失败（access token 过期或无效）时抛出，供上层刷新 token 后重试 */
export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudAuthError'
  }
}

export function isCloudAuthError(e: unknown): e is CloudAuthError {
  return e instanceof CloudAuthError || (!!e && (e as any).name === 'CloudAuthError')
}

function headers(cfg: CloudConfig, accessToken?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', apikey: cfg.anonKey }
  if (accessToken) h.Authorization = `Bearer ${accessToken}`
  return h
}

async function req(path: string, init: RequestInit, cfg: CloudConfig, token?: string, opts: { authFailureAsAuthError?: boolean } = {}): Promise<any> {
  let res: Response
  try {
    res = await fetch(`${cfg.url}${path}`, { ...init, headers: { ...headers(cfg, token), ...(init.headers as Record<string, string> | undefined) } })
  } catch (e) {
    throw new Error(`无法连接云端服务（${e instanceof Error ? e.message : '网络错误'}）`)
  }
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  if (!res.ok) {
    const msg = data?.msg || data?.error_description || data?.message || data?.error || data?.hint || `HTTP ${res.status}`
    if (opts.authFailureAsAuthError && (res.status === 401 || res.status === 403)) throw new CloudAuthError(`云端服务：${msg}`)
    throw new Error(`云端服务：${msg}`)
  }
  return data
}

/** 测试连接：用 anon key 请求 GoTrue 设置端点（不要求登录），返回是否为有效 Supabase 兼容后端 */
export async function cloudTestConnection(cfg: CloudConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`${cfg.url}/auth/v1/settings`, { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}` } })
    if (res.ok) return { ok: true, message: '连接成功：后端响应正常' }
    if (res.status === 401 || res.status === 403) return { ok: false, message: `后端可达，但 anon key 被拒绝（HTTP ${res.status}）` }
    return { ok: false, message: `后端响应异常（HTTP ${res.status}）` }
  } catch (e) {
    return { ok: false, message: `连接失败：${e instanceof Error ? e.message : '网络错误'}` }
  }
}

export interface CloudAuthResult {
  userId: string
  accessToken: string | null
  refreshToken: string | null
  /** access token 有效期（秒），未知为 null */
  expiresIn: number | null
  needsEmailConfirm: boolean
}

function authResult(data: any, fallbackNeedsConfirm: boolean): CloudAuthResult {
  const access = data?.access_token ?? data?.session?.access_token ?? null
  const refresh = data?.refresh_token ?? data?.session?.refresh_token ?? null
  return {
    userId: String(data?.user?.id ?? data?.session?.user?.id ?? ''),
    accessToken: access,
    refreshToken: refresh,
    expiresIn: typeof data?.expires_in === 'number' ? data.expires_in : (typeof data?.session?.expires_in === 'number' ? data.session.expires_in : (access ? 3600 : null)),
    needsEmailConfirm: fallbackNeedsConfirm && !access,
  }
}

export async function cloudSignUp(email: string, password: string): Promise<CloudAuthResult> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const data = await req('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) }, cfg)
  return authResult(data, true)
}

export async function cloudSignIn(email: string, password: string): Promise<CloudAuthResult> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const data = await req('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, cfg)
  const r = authResult(data, false)
  if (!r.accessToken) throw new Error('云端服务：登录失败（未返回访问令牌，可能是邮箱尚未验证）')
  return r
}

/** 用 refresh_token 换新 access token（Supabase /auth/v1/token?grant_type=refresh_token） */
export async function cloudRefreshToken(refreshToken: string): Promise<CloudAuthResult> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const data = await req('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }) }, cfg)
  const r = authResult(data, false)
  if (!r.accessToken) throw new Error('云端服务：刷新登录状态失败（未返回访问令牌）')
  return r
}

export async function cloudSignOut(accessToken: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg || !accessToken) return
  try { await req('/auth/v1/logout', { method: 'POST' }, cfg, accessToken) } catch { /* 本地仍会退出 */ }
}

export async function cloudRecover(email: string, redirectTo?: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  // v1.4.4：显式带上回跳地址（站点根 + BASE_URL），避免邮件链接回到裸域名/被 Site URL 改掉
  const fallback = typeof location !== 'undefined'
    ? `${location.origin}${import.meta.env.BASE_URL || '/'}`
    : undefined
  const target = (redirectTo || fallback || '').trim()
  const body: Record<string, string> = { email }
  if (target && /^https?:\/\//.test(target)) body.redirect_to = target
  await req('/auth/v1/recover', { method: 'POST', body: JSON.stringify(body) }, cfg)
}

export async function cloudUpdatePassword(accessToken: string, newPassword: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  await req('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password: newPassword }) }, cfg, accessToken)
}

/** 上传/下载同步快照（表 gk_sync，行级安全按 user_id 隔离）
 *  authFailureAsAuthError：401/403 抛 CloudAuthError，让调用方刷新 token 后重试 */
export async function cloudPushSnapshot(userId: string, accessToken: string, snapshot: unknown): Promise<string> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const now = new Date().toISOString()
  await req('/rest/v1/gk_sync?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: userId, data: snapshot, updated_at: now }),
  }, cfg, accessToken, { authFailureAsAuthError: true })
  return now
}

export async function cloudPullSnapshot(userId: string, accessToken: string): Promise<{ snapshot: unknown; updatedAt: string } | null> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const rows = await req(`/rest/v1/gk_sync?user_id=eq.${encodeURIComponent(userId)}&select=user_id,data,updated_at`, { method: 'GET' }, cfg, accessToken, { authFailureAsAuthError: true })
  const row = Array.isArray(rows) ? rows[0] : null
  if (!row) return null
  return { snapshot: row.data, updatedAt: row.updated_at }
}
