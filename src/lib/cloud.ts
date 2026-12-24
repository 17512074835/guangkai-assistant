/** 云端账号/同步后端适配（v1.2）：优先 Supabase（免费额度足够个人使用）。
 *  - 配置方式：构建时设置环境变量 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY（写入 GitHub Actions Secrets，不进仓库/源码）。
 *  - 未配置：应用使用「本地账户」（密码只在本机以 PBKDF2 哈希保存），云端同步入口会明确说明未配置，不伪造成功。
 *  - 发布前端只使用 anon key（公开级别），受 Supabase RLS 保护；service_role 密钥绝不进入前端。
 */

const env = (import.meta as any).env ?? {}

export interface CloudConfig {
  url: string
  anonKey: string
}

export function cloudConfig(): CloudConfig | null {
  const url = String(env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (!url || !anonKey) return null
  return { url, anonKey }
}

export function cloudConfigured(): boolean {
  return cloudConfig() !== null
}

function headers(cfg: CloudConfig, accessToken?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', apikey: cfg.anonKey }
  if (accessToken) h.Authorization = `Bearer ${accessToken}`
  return h
}

async function req(path: string, init: RequestInit, cfg: CloudConfig, token?: string): Promise<any> {
  const res = await fetch(`${cfg.url}${path}`, { ...init, headers: { ...headers(cfg, token), ...(init.headers as Record<string, string> | undefined) } })
  const text = await res.text()
  let data: any = null
  try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
  if (!res.ok) {
    const msg = data?.msg || data?.error_description || data?.message || data?.error || `HTTP ${res.status}`
    throw new Error(`云端服务：${msg}`)
  }
  return data
}

export async function cloudSignUp(email: string, password: string): Promise<{ userId: string; accessToken: string | null; needsEmailConfirm: boolean }> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const data = await req('/auth/v1/signup', { method: 'POST', body: JSON.stringify({ email, password }) }, cfg)
  return { userId: data?.user?.id ?? '', accessToken: data?.access_token ?? data?.session?.access_token ?? null, needsEmailConfirm: !(data?.access_token ?? data?.session?.access_token) }
}

export async function cloudSignIn(email: string, password: string): Promise<{ userId: string; accessToken: string }> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const data = await req('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, cfg)
  if (!data?.access_token) throw new Error('云端服务：登录失败（未返回访问令牌，可能是邮箱尚未验证）')
  return { userId: data?.user?.id ?? '', accessToken: data.access_token }
}

export async function cloudSignOut(accessToken: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg || !accessToken) return
  try { await req('/auth/v1/logout', { method: 'POST' }, cfg, accessToken) } catch { /* 本地仍会退出 */ }
}

export async function cloudRecover(email: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  await req('/auth/v1/recover', { method: 'POST', body: JSON.stringify({ email }) }, cfg)
}

export async function cloudUpdatePassword(accessToken: string, newPassword: string): Promise<void> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  await req('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ password: newPassword }) }, cfg, accessToken)
}

/** 上传/下载同步快照（表 gk_sync，行级安全按 user_id 隔离） */
export async function cloudPushSnapshot(userId: string, accessToken: string, snapshot: unknown): Promise<string> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const now = new Date().toISOString()
  await req('/rest/v1/gk_sync?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ user_id: userId, data: snapshot, updated_at: now }),
  }, cfg, accessToken)
  return now
}

export async function cloudPullSnapshot(userId: string, accessToken: string): Promise<{ snapshot: unknown; updatedAt: string } | null> {
  const cfg = cloudConfig()
  if (!cfg) throw new Error('云端服务未配置')
  const rows = await req(`/rest/v1/gk_sync?user_id=eq.${encodeURIComponent(userId)}&select=user_id,data,updated_at`, { method: 'GET' }, cfg, accessToken)
  const row = Array.isArray(rows) ? rows[0] : null
  if (!row) return null
  return { snapshot: row.data, updatedAt: row.updated_at }
}
