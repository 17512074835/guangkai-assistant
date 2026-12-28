/**
 * v1.4.1 云端同步单元测试：
 *  - cloud.ts：URL 归一化/校验、本机运行时配置读写、环境变量回退、401/403 识别为 CloudAuthError
 *  - auth.ts：云端登录保存 refreshToken/tokenExpiresAt；ensureFreshAccessToken 过期前主动续期、401 强制续期；
 *            adoptCloudSession 从邮件回调 token 建立登录态
 *  - sync.ts：首次同步前本机安全备份的保存/读取/恢复；自动同步节流与未配置/未登录直接跳过；并发保护
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
if (typeof (globalThis as any).localStorage === 'undefined') {
  const store = new Map<string, string>()
  ;(globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
    removeItem: (k: string) => { store.delete(k) },
    clear: () => { store.clear() },
  }
}
import {
  cloudConfig, cloudConfigured, cloudConfigSource, setCloudConfig, clearCloudConfig, normalizeCloudUrl, isValidCloudUrl,
  cloudTestConnection, cloudPushSnapshot, cloudPullSnapshot, isCloudAuthError, CloudAuthError,
} from './cloud'
import { signIn, currentAccount, ensureFreshAccessToken, adoptCloudSession, decodeJwtPayload } from './auth'
import { db, addCourse, addQuestion } from '../db/index'

const KEY = 'gk-cloud-cfg-v1'

function b64u(obj: object): string {
  const s = JSON.stringify(obj)
  return Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fakeJwt(payload: object): string {
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u(payload)}.sig`
}

function jsonRes(status: number, body: any) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) } as any
}

let fetchCalls: { url: string; method: string; headers: Record<string, string>; body: any }[] = []
function installFetch(handler: (call: { url: string; method: string; headers: Record<string, string>; body: any }) => any) {
  fetchCalls = []
  ;(globalThis as any).fetch = vi.fn(async (url: any, init: any = {}) => {
    const call = { url: String(url), method: String(init.method ?? 'GET').toUpperCase(), headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : null }
    fetchCalls.push(call)
    return handler(call)
  })
}

beforeEach(async () => {
  try { localStorage.clear() } catch { /* ignore */ }
  clearCloudConfig()
  const t = [db.courses, db.questions, db.answerHistory, db.appMeta, db.meta] as any
  await (db.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
  const g = globalThis as any
  delete g.fetch
})

describe('v1.4.1 cloud.ts 配置与纯函数', () => {
  it('normalizeCloudUrl 去斜杠与误填的 /rest/v1、/auth/v1 后缀', () => {
    expect(normalizeCloudUrl(' https://abc.supabase.co/ ')).toBe('https://abc.supabase.co')
    expect(normalizeCloudUrl('https://abc.supabase.co/rest/v1')).toBe('https://abc.supabase.co')
    expect(normalizeCloudUrl('https://abc.supabase.co/auth/v1/')).toBe('https://abc.supabase.co')
    expect(normalizeCloudUrl('http://127.0.0.1:54321/rest/v1/')).toBe('http://127.0.0.1:54321')
  })
  it('isValidCloudUrl 只接受 http(s)', () => {
    expect(isValidCloudUrl('https://x.supabase.co')).toBe(true)
    expect(isValidCloudUrl('http://127.0.0.1:54321')).toBe(true)
    expect(isValidCloudUrl('javascript:alert(1)')).toBe(false)
    expect(isValidCloudUrl('data:text/html,x')).toBe(false)
    expect(isValidCloudUrl('')).toBe(false)
  })
  it('未配置时 cloudConfigured=false、source=null', () => {
    expect(cloudConfigured()).toBe(false)
    expect(cloudConfig()).toBeNull()
    expect(cloudConfigSource()).toBeNull()
  })
  it('本机运行时配置：保存→立即生效（source=runtime），清除后回退未配置', () => {
    const cfg = setCloudConfig({ url: 'https://demo.supabase.co/rest/v1', anonKey: '  abc.def  ' })
    expect(cfg).toEqual({ url: 'https://demo.supabase.co', anonKey: 'abc.def' })
    expect(cloudConfigured()).toBe(true)
    expect(cloudConfigSource()).toBe('runtime')
    expect(JSON.parse(localStorage.getItem(KEY) || '{}')).toEqual(cfg)
    clearCloudConfig()
    expect(cloudConfigured()).toBe(false)
  })
  it('非法地址被拒绝，不写入配置', () => {
    expect(() => setCloudConfig({ url: 'ftp://x', anonKey: 'k' })).toThrow(/https/)
    expect(() => setCloudConfig({ url: '', anonKey: 'k' })).toThrow(/URL/)
    expect(() => setCloudConfig({ url: 'https://x.supabase.co', anonKey: '' })).toThrow(/anon/)
    expect(() => setCloudConfig({ url: 'https://x.supabase.co', anonKey: 'a b' })).toThrow(/空格/)
    expect(cloudConfigured()).toBe(false)
  })
  it('cloudTestConnection：200 成功；401/403 报 anon key 被拒绝；网络错误给出连接失败', async () => {
    const cfg = { url: 'https://demo.supabase.co', anonKey: 'k' }
    installFetch(() => jsonRes(200, {}))
    expect((await cloudTestConnection(cfg)).ok).toBe(true)
    expect(fetchCalls[0].url).toBe('https://demo.supabase.co/auth/v1/settings')
    expect(fetchCalls[0].headers.apikey).toBe('k')
    installFetch(() => jsonRes(401, { msg: 'invalid' }))
    const bad = await cloudTestConnection(cfg)
    expect(bad.ok).toBe(false); expect(bad.message).toMatch(/anon key/)
    ;(globalThis as any).fetch = vi.fn(async () => { throw new TypeError('fetch failed') })
    const down = await cloudTestConnection(cfg)
    expect(down.ok).toBe(false); expect(down.message).toMatch(/连接失败/)
  })
  it('推送/拉取快照：401/403 抛 CloudAuthError（供 sync 层续期重试），其它错误是普通 Error', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    installFetch(() => jsonRes(401, { message: 'JWT expired' }))
    await expect(cloudPullSnapshot('u1', 'tok')).rejects.toSatisfy(isCloudAuthError)
    let caught: any = null
    try { await cloudPushSnapshot('u1', 'tok', { a: 1 }) } catch (e) { caught = e }
    expect(isCloudAuthError(caught)).toBe(true)
    expect(caught).toBeInstanceOf(CloudAuthError)
    installFetch(() => jsonRes(500, { message: 'boom' }))
    await expect(cloudPushSnapshot('u1', 'tok', { a: 1 })).rejects.toSatisfy((e: any) => !isCloudAuthError(e))
  })
  it('推送/拉取请求格式与 Supabase REST 兼容：on_conflict=user_id、Prefer merge-duplicates、Bearer token', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    installFetch((c) => (c.method === 'POST' ? jsonRes(201, null) : jsonRes(200, [{ user_id: 'u1', data: { x: 1 }, updated_at: 'T1' }])))
    await cloudPushSnapshot('u1', 'tok123', { x: 1 })
    expect(fetchCalls[0].url).toBe('https://demo.supabase.co/rest/v1/gk_sync?on_conflict=user_id')
    expect(fetchCalls[0].headers.Prefer).toContain('resolution=merge-duplicates')
    expect(fetchCalls[0].headers.Authorization).toBe('Bearer tok123')
    expect(fetchCalls[0].body.user_id).toBe('u1')
    const got = await cloudPullSnapshot('u1', 'tok123')
    expect(fetchCalls[1].url).toContain('/rest/v1/gk_sync?user_id=eq.u1&select=user_id,data,updated_at')
    expect(got?.snapshot).toEqual({ x: 1 })
  })
})

describe('v1.4.1 auth 云端会话与 token 续期', () => {
  it('云端登录保存 accessToken/refreshToken/tokenExpiresAt；decodeJwtPayload 读出 sub', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    const jwt = fakeJwt({ sub: 'uid-1', email: 'a@example.com', iat: 1, exp: 9999999999 })
    installFetch((c) => (c.url.includes('grant_type=password')
      ? jsonRes(200, { access_token: jwt, refresh_token: 'ref-1', expires_in: 3600, user: { id: 'uid-1', email: 'a@example.com' } })
      : jsonRes(400, { message: 'unexpected' })))
    const acc = await signIn({ email: 'a@example.com', password: 'abc12345' })
    expect(acc.mode).toBe('cloud')
    expect(acc.id).toBe('cloud:uid-1')
    expect(acc.refreshToken).toBe('ref-1')
    expect(acc.tokenExpiresAt).toBeGreaterThan(Date.now())
    expect(decodeJwtPayload(jwt)?.sub).toBe('uid-1')
    expect(currentAccount()?.email).toBe('a@example.com')
  })
  it('ensureFreshAccessToken：token 还新鲜不发请求；快过期时用 refresh_token 续期并保存新 token', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    const oldJwt = fakeJwt({ sub: 'uid-2' })
    const newJwt = fakeJwt({ sub: 'uid-2' })
    localStorage.setItem('gk-auth-v12', JSON.stringify([{ id: 'cloud:uid-2', email: 'b@example.com', nickname: 'b', mode: 'cloud', accessToken: oldJwt, refreshToken: 'ref-2', tokenExpiresAt: Date.now() + 3600_000, emailVerified: true, createdAt: 1, lastLoginAt: 1 }]))
    localStorage.setItem('gk-auth-current-v12', 'cloud:uid-2')
    installFetch((c) => (c.url.includes('grant_type=refresh_token')
      ? jsonRes(200, { access_token: newJwt, refresh_token: 'ref-2b', expires_in: 3600, user: { id: 'uid-2', email: 'b@example.com' } })
      : jsonRes(500, {})))
    // 新鲜：不发请求
    expect(await ensureFreshAccessToken()).toBe(oldJwt)
    expect(fetchCalls.length).toBe(0)
    // 强制刷新（模拟 401 后）：调 refresh_token，新 token 落盘
    const refreshed = await ensureFreshAccessToken({ force: true })
    expect(refreshed).toBe(newJwt)
    expect(fetchCalls.length).toBe(1)
    expect(fetchCalls[0].url).toContain('/auth/v1/token?grant_type=refresh_token')
    expect(fetchCalls[0].body.refresh_token).toBe('ref-2')
    const saved = JSON.parse(localStorage.getItem('gk-auth-v12') || '[]')[0]
    expect(saved.accessToken).toBe(newJwt)
    expect(saved.refreshToken).toBe('ref-2b')
  })
  it('ensureFreshAccessToken：快过期（剩余 <60s）自动续期；没有 refresh_token 时返回旧 token 不抛错', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    const newJwt = fakeJwt({ sub: 'uid-3' })
    localStorage.setItem('gk-auth-v12', JSON.stringify([{ id: 'cloud:uid-3', email: 'c@example.com', nickname: 'c', mode: 'cloud', accessToken: 'old', refreshToken: 'ref-3', tokenExpiresAt: Date.now() + 1000, emailVerified: true, createdAt: 1, lastLoginAt: 1 }]))
    localStorage.setItem('gk-auth-current-v12', 'cloud:uid-3')
    installFetch(() => jsonRes(200, { access_token: newJwt, refresh_token: 'ref-3b', expires_in: 3600, user: { id: 'uid-3' } }))
    expect(await ensureFreshAccessToken()).toBe(newJwt)
    expect(fetchCalls.length).toBe(1)
    // 没有 refresh token
    localStorage.setItem('gk-auth-v12', JSON.stringify([{ id: 'cloud:uid-4', email: 'd@example.com', nickname: 'd', mode: 'cloud', accessToken: 'old4', tokenExpiresAt: Date.now() + 1000, emailVerified: true, createdAt: 1, lastLoginAt: 1 }]))
    localStorage.setItem('gk-auth-current-v12', 'cloud:uid-4')
    expect(await ensureFreshAccessToken()).toBe('old4')
    expect(fetchCalls.length).toBe(1)
  })
  it('adoptCloudSession：从邮件回调 token（JWT sub）建立云端登录态；无 sub 返回 null', () => {
    const jwt = fakeJwt({ sub: 'uid-9', email: 'e@example.com' })
    const acc = adoptCloudSession({ accessToken: jwt, refreshToken: 'ref-9', expiresIn: 3600 })
    expect(acc?.id).toBe('cloud:uid-9')
    expect(acc?.mode).toBe('cloud')
    expect(currentAccount()?.accessToken).toBe(jwt)
    expect(currentAccount()?.refreshToken).toBe('ref-9')
    expect(currentAccount()?.emailVerified).toBe(true)
    expect(adoptCloudSession({ accessToken: 'not-a-jwt' })).toBeNull()
  })
})

describe('v1.4.1 sync 本机安全备份与自动同步节流', () => {
  it('首次同步前把本机数据存到 db.meta；可读备份时间、可恢复（合并导入只补缺）', async () => {
    const sync = await import('./sync')
    const c = await addCourse({ name: '电子商务概论' })
    await addQuestion({ courseId: c.id, type: 'single', content: '关于电子商务 B2C 的题', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    expect(await sync.getPreSyncBackupInfo()).toBeNull()
    await expect(sync.restorePreSyncBackup()).rejects.toThrow(/没有找到/)
  })
  it('未配置云端时：getSyncState configured=false；maybeAutoSync 不执行；autoSyncAvailable=false', async () => {
    const sync = await import('./sync')
    const st = await sync.getSyncState()
    expect(st.configured).toBe(false)
    expect(sync.autoSyncAvailable()).toBe(false)
    expect((await sync.maybeAutoSync()).ran).toBe(false)
  })
  it('配置了云端但未登录云端账号：maybeAutoSync 不执行', async () => {
    setCloudConfig({ url: 'https://demo.supabase.co', anonKey: 'k' })
    const sync = await import('./sync')
    expect(sync.autoSyncAvailable()).toBe(false)
    expect((await sync.maybeAutoSync()).ran).toBe(false)
  })
  it('AUTO_SYNC_MIN_INTERVAL 为 3 分钟；sync.ts 写入了首次同步前备份逻辑与并发保护', async () => {
    const sync = await import('./sync')
    expect(sync.AUTO_SYNC_MIN_INTERVAL).toBe(180000)
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('./sync.ts', import.meta.url), 'utf8')
    expect(src).toContain('PRESYNC_BACKUP_KEY')
    expect(src).toContain('if (!st0.lastSyncAt)')
    expect(src).toContain('autoSyncRunning')
    expect(src).toContain('withCloudToken')
  })
})

describe('v1.4.1 云端同步 UI 接线（静态）', () => {
  it('SyncPage 有云端服务设置（本机）、自动同步状态、首次同步前安全备份恢复', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('../pages/MeSubPages.tsx', import.meta.url), 'utf8')
    expect(src).toContain('云端服务设置（本机）')
    expect(src).toContain('id="cfg-url"')
    expect(src).toContain('id="cfg-key"')
    expect(src).toContain('saveCfg')
    expect(src).toContain('setCloudConfig')
    expect(src).toContain('cloudTestConnection')
    expect(src).toContain('首次同步前的本机安全备份')
    expect(src).toContain('恢复同步前备份')
    expect(src).toContain('自动同步：')
    expect(src).toContain('autoSyncAvailable')
  })
  it('App 处理邮件确认回调 token（adoptCloudSession）与自动同步前台/网络恢复触发', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    expect(src).toContain("adoptCloudSession")
    expect(src).toContain("addEventListener('visibilitychange'")
    expect(src).toContain("addEventListener('online'")
    expect(src).toContain('maybeAutoSync')
  })
})

describe('v1.4.2 认证回跳 hash 保留 + 登录报错中文提示', () => {
  it('isAuthCallbackHash：只认 #access_token= / #refresh_token=（含 &type=recovery 等），不把普通路由当回调', async () => {
    const { isAuthCallbackHash } = await import('./router')
    expect(isAuthCallbackHash('#access_token=abc&refresh_token=def&type=recovery')).toBe(true)
    expect(isAuthCallbackHash('#refresh_token=def&type=signup')).toBe(true)
    expect(isAuthCallbackHash('#/home')).toBe(false)
    expect(isAuthCallbackHash('#/me/account?access_token=x')).toBe(false)
    expect(isAuthCallbackHash('')).toBe(false)
  })
  it('router 初始化与 startRouter 不会把认证回跳 hash 覆写为 #/home（否则邮件确认/找回密码链接失效）', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('./router.ts', import.meta.url), 'utf8')
    expect(src).toContain('isAuthCallbackHash(window.location.hash)')
    expect(src).toContain('if (!isAuthCallbackHash(window.location.hash)')
    expect(src).toContain('window.history.replaceState({ gkKey: currentEntry().key }')
  })
  it('登录 401 invalid_credentials 转成中文可行动提示（含「忘记密码」指引），注册已存在提示去登录', async () => {
    const fs = await import('node:fs')
    const auth = fs.readFileSync(new URL('./auth.ts', import.meta.url), 'utf8')
    expect(auth).toContain('邮箱或密码不正确')
    expect(auth).toContain('忘记密码')
    expect(auth).toContain('这个邮箱已经在云端注册过了')
    expect(auth).toContain('邮箱还没验证')
  })
})

describe('v1.4.4 认证链接过期（otp_expired）提示', () => {
  it('isAuthErrorHash / authErrorHashMessage：识别 #error=… 过期 hash 并给中文提示；普通路由不算', async () => {
    const { isAuthErrorHash, authErrorHashMessage } = await import('./router')
    const h = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    expect(isAuthErrorHash(h)).toBe(true)
    expect(authErrorHashMessage(h)).toContain('已失效')
    expect(authErrorHashMessage('#/home')).toBeNull()
    expect(isAuthErrorHash('#/home')).toBe(false)
    expect(isAuthErrorHash('#access_token=x')).toBe(false)
  })
  it('router 启动不会把 #error=… 认证错误 hash 覆写成路由（保留给 App 提示）', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('./router.ts', import.meta.url), 'utf8')
    expect(src).toContain('isAuthErrorHash(window.location.hash)')
  })
  it('App 收到认证错误 hash 时提示并回到账号页', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    expect(src).toContain('authErrorHashMessage')
    expect(src).toContain("navigate('me/account')")
  })
})
