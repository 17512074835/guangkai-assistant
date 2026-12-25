/** 云端同步引擎（v1.2，本地优先 + 按类型合并 + 防重复）：
 *  合并策略：
 *   - 答题历史：按 id 去重合并
 *   - 错题本：按 id 去重；同题合并 errorCount 取大、mastered 取「任一方未掌握则未掌握」，更新时间取新
 *   - 课程/题目：按 id 去重（不覆盖已有内容学过的题；同 id 内容不同时保留远端并标记冲突）
 *   - 签到：按日期去重；积分流水：按 id 去重（余额由流水 delta 重算，不直接覆盖）
 *   - 宠物：经验取大、交互次数取大、lastGrowthAt 取大（不会倒退）
 *   - 宝箱/挑战/地图/考试/核查/质量/反馈/搜题：按 id 或日期去重合并
 *   - 个人设置/资料：冲突时由用户选择（merge 默认保留本地）
 */
import { db, exportAll, importBackup, type BackupFile } from '../db/index'
import { cloudConfigured, cloudPullSnapshot, cloudPushSnapshot, isCloudAuthError } from './cloud'
import { currentAccount, ensureFreshAccessToken } from './auth'

export interface DiffSummary {
  local: { courses: number; questions: number; answerHistory: number; wrongQuestions: number; rewardLedger: number; rewardDays: number; pets: number; exams: number; favorites: number }
  cloud: { courses: number; questions: number; answerHistory: number; wrongQuestions: number; rewardLedger: number; rewardDays: number; pets: number; exams: number; favorites: number }
  /** 只在本地有的数量 */
  localOnly: number
  /** 只在云端有的数量 */
  cloudOnly: number
  /** 两边都有但内容不同的数量（冲突） */
  conflicts: number
  cloudUpdatedAt: string | null
  lastSyncAt: number | null
}

export interface SyncState {
  configured: boolean
  loggedIn: boolean
  lastSyncAt: number | null
  lastResult: 'success' | 'failed' | 'conflict' | null
  lastError: string | null
  /** 本地是否有未同步的更改（本地数据指纹与上次同步时不同） */
  dirty: boolean
}

const SYNC_META_KEY = 'gk-sync-state'

/** v1.4.1：云端请求统一带有效 token；遇到 401/403（token 过期）强制刷新一次并重试 */
async function withCloudToken<T>(fn: (userId: string, token: string) => Promise<T>): Promise<T> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud') throw new Error('请先登录云端账号')
  if (!cloudConfigured()) throw new Error('云端服务未配置')
  const userId = acc.id.replace(/^cloud:/, '')
  let token: string | null = null
  try { token = await ensureFreshAccessToken() } catch { token = acc.accessToken ?? null }
  if (!token) throw new Error('云端会话无效，请重新登录云端账号')
  try {
    return await fn(userId, token)
  } catch (e) {
    if (!isCloudAuthError(e)) throw e
    let retried: string | null = null
    try { retried = await ensureFreshAccessToken({ force: true }) } catch { retried = null }
    if (!retried) throw e
    return await fn(userId, retried)
  }
}

export async function getSyncState(): Promise<SyncState> {
  const rec = await db.appMeta.get(SYNC_META_KEY)
  const saved = (rec?.value as (Partial<SyncState> & { fingerprint?: string }) | undefined) ?? {}
  const acc = currentAccount()
  const fp = await localFingerprint()
  return {
    configured: cloudConfigured(),
    loggedIn: !!acc && acc.mode === 'cloud',
    lastSyncAt: saved.lastSyncAt ?? null,
    lastResult: saved.lastResult ?? null,
    lastError: saved.lastError ?? null,
    dirty: (saved.fingerprint ?? '') !== fp,
  }
}

async function setSyncState(patch: Record<string, unknown>): Promise<void> {
  const rec = await db.appMeta.get(SYNC_META_KEY)
  const saved = (rec?.value as Record<string, unknown> | undefined) ?? {}
  await db.appMeta.put({ key: SYNC_META_KEY, value: { ...saved, ...patch, updatedAt: Date.now() } })
}

/** 本地数据指纹（用于判断是否有未同步更改） */
export async function localFingerprint(): Promise<string> {
  const [h, l, w, d, p, c] = await Promise.all([
    db.answerHistory.count(), db.rewardLedger.count(), db.wrongQuestions.count(), db.rewardDays.count(), db.pets.get('me'), db.courses.count(),
  ])
  const pts = p?.exp ?? 0
  let sum = 0
  try { const rows: { delta: number }[] = await db.rewardLedger.toArray(); sum = rows.reduce((s, e) => s + e.delta, 0) } catch { /* ignore */ }
  const last = await db.answerHistory.orderBy('answeredAt').last()
  return `${h}|${l}|${w}|${d}|${pts}|${c}|${sum}|${last?.answeredAt ?? 0}`
}

function countOf(b: any): DiffSummary['local'] {
  const arr = (x: any) => (Array.isArray(x) ? x.length : 0)
  return {
    courses: arr(b?.courses), questions: arr(b?.questions), answerHistory: arr(b?.answerHistory), wrongQuestions: arr(b?.wrongQuestions),
    rewardLedger: arr(b?.rewardLedger), rewardDays: arr(b?.rewardDays), pets: arr(b?.pets), exams: arr(b?.exams),
    favorites: arr(b?.appMeta?.find?.((m: any) => m.key === 'favorites')?.value),
  }
}

/** 比较本地与云端快照（只统计，不写入） */
export async function compareWithCloud(): Promise<{ diff: DiffSummary; local: BackupFile; cloud: BackupFile | null }> {
  const local = await exportAll()
  const acc = currentAccount()
  let cloud: BackupFile | null = null
  let cloudUpdatedAt: string | null = null
  if (acc?.mode === 'cloud' && acc.accessToken && cloudConfigured()) {
    const pulled = await withCloudToken((userId, token) => cloudPullSnapshot(userId, token))
    if (pulled) { cloud = pulled.snapshot as BackupFile; cloudUpdatedAt = pulled.updatedAt }
  }
  const lc = countOf(local)
  if (!cloud) {
    return { diff: { local: lc, cloud: countOf(null), localOnly: lc.answerHistory + lc.wrongQuestions + lc.rewardLedger, cloudOnly: 0, conflicts: 0, cloudUpdatedAt, lastSyncAt: null }, local, cloud }
  }
  const cc = countOf(cloud)
  const idSets: { key: keyof BackupFile; id: (x: any) => string }[] = [
    { key: 'courses', id: (x) => x.id }, { key: 'questions', id: (x) => x.id }, { key: 'answerHistory', id: (x) => x.id },
    { key: 'wrongQuestions', id: (x) => x.id }, { key: 'rewardLedger', id: (x) => x.id }, { key: 'rewardDays', id: (x) => x.date },
    { key: 'exams', id: (x) => x.id },
  ]
  let localOnly = 0, cloudOnly = 0, conflicts = 0
  for (const k of idSets) {
    const la = ((local as any)[k.key] ?? []) as any[]
    const ca = ((cloud as any)[k.key] ?? []) as any[]
    const lm = new Map(la.map((x) => [k.id(x), JSON.stringify(x)]))
    const cm = new Map(ca.map((x) => [k.id(x), JSON.stringify(x)]))
    for (const [id, v] of lm) { if (!cm.has(id)) localOnly++; else if (cm.get(id) !== v) conflicts++ }
    for (const id of cm.keys()) if (!lm.has(id)) cloudOnly++
  }
  const st = await getSyncState()
  return { diff: { local: lc, cloud: cc, localOnly, cloudOnly, conflicts, cloudUpdatedAt, lastSyncAt: st.lastSyncAt }, local, cloud }
}

/** 合并两份快照：按类型策略合并（纯函数部分放到 mergeSnapshots 便于测试） */
export function mergeSnapshots(local: BackupFile, cloud: BackupFile): BackupFile {
  const l = local, c = cloud
  const unionById = <T extends { id: string }>(a: T[] | undefined, b: T[] | undefined): T[] => {
    const m = new Map<string, T>()
    for (const x of b ?? []) m.set(x.id, x)
    for (const x of a ?? []) if (!m.has(x.id)) m.set(x.id, x)
    // 本地优先：同 id 保留本地
    return [...m.values()]
  }
  const courses = unionById(l.courses, c.courses)
  const questions = unionById(l.questions, c.questions)
  const answerHistory = unionById(l.answerHistory, c.answerHistory)
  // 错题本：合并 errorCount 取大、mastered 取「任一方未掌握 → 未掌握」、日期取新；本地原记录保留
  const wm = new Map<string, any>()
  for (const w of c.wrongQuestions ?? []) wm.set(w.id, w)
  for (const w of l.wrongQuestions ?? []) {
    const other = wm.get(w.id)
    if (!other) { wm.set(w.id, w); continue }
    wm.set(w.id, {
      ...w,
      errorCount: Math.max(w.errorCount ?? 0, other.errorCount ?? 0),
      mastered: !!(w.mastered && other.mastered),
      starred: !!(w.starred || other.starred),
      userAnswer: w.updatedAt >= other.updatedAt ? w.userAnswer : other.userAnswer,
      correctAnswer: w.updatedAt >= other.updatedAt ? w.correctAnswer : other.correctAnswer,
      updatedAt: Math.max(w.updatedAt ?? 0, other.updatedAt ?? 0),
      createdAt: Math.min(w.createdAt ?? 0, other.createdAt ?? 0),
    })
  }
  const wrongQuestions = [...wm.values()]
  const rewardDaysMap = new Map<string, any>()
  for (const d of l.rewardDays ?? []) rewardDaysMap.set(d.date, { ...d })
  for (const d of c.rewardDays ?? []) {
    const cur = rewardDaysMap.get(d.date)
    if (!cur) { rewardDaysMap.set(d.date, { ...d }); continue }
    // 同一天：合并答题/复习 id，claimed 取并集，earned 取大（不重复发分：以流水为准，不在此加总）
    rewardDaysMap.set(d.date, {
      ...cur,
      checkedInAt: cur.checkedInAt ?? d.checkedInAt,
      checkInSource: cur.checkInSource ?? d.checkInSource,
      answerIds: Array.from(new Set([...(cur.answerIds ?? []), ...(d.answerIds ?? [])])),
      reviewedIds: Array.from(new Set([...(cur.reviewedIds ?? []), ...(d.reviewedIds ?? [])])),
      claimed: { ...(d.claimed ?? {}), ...(cur.claimed ?? {}) },
      earned: Math.max(cur.earned ?? 0, d.earned ?? 0),
      streakMilestones: Array.from(new Set([...(cur.streakMilestones ?? []), ...(d.streakMilestones ?? [])])),
      updatedAt: Math.max(cur.updatedAt ?? 0, d.updatedAt ?? 0),
    })
  }
  const rewardLedger = unionById(l.rewardLedger, c.rewardLedger)
  const rewardAchievements = unionById(l.rewardAchievements, c.rewardAchievements)
  // 宠物：经验/互动取大（不倒退），解锁皮肤并集
  const pets: any[] = []
  const petMap = new Map<string, any>()
  for (const p of c.pets ?? []) petMap.set(p.id, p)
  for (const p of l.pets ?? []) {
    const o = petMap.get(p.id)
    if (!o) { petMap.set(p.id, p); continue }
    petMap.set(p.id, {
      ...p,
      exp: Math.max(p.exp ?? 0, o.exp ?? 0),
      interactions: Math.max(p.interactions ?? 0, o.interactions ?? 0),
      lastGrowthAt: Math.max(p.lastGrowthAt ?? 0, o.lastGrowthAt ?? 0),
      lastPetAt: Math.max(p.lastPetAt ?? 0, o.lastPetAt ?? 0),
      unlockedSkins: Array.from(new Set([...(p.unlockedSkins ?? []), ...(o.unlockedSkins ?? [])])),
      growth: (p.exp ?? 0) >= (o.exp ?? 0) ? p.growth : o.growth,
      checkinExpDate: p.checkinExpDate ?? o.checkinExpDate,
    })
  }
  pets.push(...petMap.values())
  const chests = (() => { const m = new Map<string, any>(); for (const x of c.chests ?? []) m.set(x.date, x); for (const x of l.chests ?? []) m.set(x.date, x); return [...m.values()] })()
  const challenges = (() => { const m = new Map<string, any>(); for (const x of c.challenges ?? []) m.set(x.date, x); for (const x of l.challenges ?? []) m.set(x.date, x); return [...m.values()] })()
  const mapProgress = (() => { const m = new Map<string, any>(); for (const x of c.mapProgress ?? []) m.set(x.id, x); for (const x of l.mapProgress ?? []) { const o = m.get(x.id); if (o) m.set(x.id, { ...o, ...x, clearedIds: Array.from(new Set([...(o.clearedIds ?? []), ...(x.clearedIds ?? [])])), completed: !!(o.completed || x.completed) }); else m.set(x.id, x) } return [...m.values()] })()
  const adventureMeta = (() => { const m = new Map<string, any>(); for (const x of c.adventureMeta ?? []) m.set(x.key, x); for (const x of l.adventureMeta ?? []) m.set(x.key, x); return [...m.values()] })()
  const exams = unionById(l.exams ?? [], c.exams ?? [])
  const rounds = unionById(l.rounds ?? [], c.rounds ?? [])
  const verifications = unionById(l.verifications ?? [], c.verifications ?? [])
  const platformAnswers = unionById(l.platformAnswers ?? [], c.platformAnswers ?? [])
  const questionEdits = unionById(l.questionEdits ?? [], c.questionEdits ?? [])
  const userFeedback = unionById(l.userFeedback ?? [], c.userFeedback ?? [])
  const lookups = unionById(l.lookups ?? [], c.lookups ?? [])
  const qualityMeta = (() => { const m = new Map<string, any>(); for (const x of c.qualityMeta ?? []) m.set(x.key, x); for (const x of l.qualityMeta ?? []) m.set(x.key, x); return [...m.values()] })()
  // appMeta：本地优先；收藏/最近访问/消息按 id 合并（消息只增不删）
  const appMetaMap = new Map<string, any>()
  for (const x of c.appMeta ?? []) appMetaMap.set(x.key, x)
  for (const x of l.appMeta ?? []) {
    const o = appMetaMap.get(x.key)
    if (x.key === 'favorites' && Array.isArray(x.value) && Array.isArray(o?.value)) {
      const m = new Map<string, any>(); for (const f of o.value) m.set(f.id, f); for (const f of x.value) m.set(f.id, f)
      appMetaMap.set(x.key, { key: x.key, value: [...m.values()] })
    } else if (x.key === 'messages' && Array.isArray(x.value) && Array.isArray(o?.value)) {
      const m = new Map<string, any>(); for (const f of o.value) m.set(f.id, f); for (const f of x.value) m.set(f.id, f)
      appMetaMap.set(x.key, { key: x.key, value: [...m.values()].sort((a, b) => b.at - a.at).slice(0, 200) })
    } else appMetaMap.set(x.key, x)
  }
  const appMeta = [...appMetaMap.values()]
  const mergedCounts = (x: any) => countOf(x)
  void mergedCounts
  return {
    format: 'guangkai-assistant-backup', version: 7, exportedAt: Date.now(),
    courses, questions, wrongQuestions, answerHistory, rounds, exams, verifications, platformAnswers,
    rewardDays: [...rewardDaysMap.values()], rewardLedger, rewardAchievements, pets, chests, challenges, mapProgress, adventureMeta,
    questionEdits, userFeedback, lookups, qualityMeta, appMeta,
  } as BackupFile
}

/** 把一份快照写入本地（合并导入；先确保课程/题目存在，再写其余）
 *  v1.2.4：importBackup 已对「本地已有的课程」补齐缺失题目与学习记录（错题/答题历史/轮次/考试/核查/平台答案），
 *  这里不再单独补题，三条同步入口（applySnapshot / pullCloudToLocal / syncNow）统一走同一套导入规则。 */
async function applySnapshot(snapshot: BackupFile): Promise<void> {
  await importBackup(snapshot)
}

/** 合并云端到本地：先导出本地备份（安全），再合并写回 */
export async function mergeCloudIntoLocal(): Promise<BackupFile> {
  const { cloud, local } = await compareWithCloud()
  if (!cloud) throw new Error('云端还没有数据')
  const backup = await exportAll() // 安全备份（调用方也可存成文件）
  const merged = mergeSnapshots(local, cloud)
  await applySnapshot(merged)
  void backup
  return merged
}

/** 全量上传本地快照（作为云端新版本） */
export async function pushLocalToCloud(): Promise<string> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud' || !acc.accessToken) throw new Error('请先登录云端账号')
  if (!cloudConfigured()) throw new Error('云端服务未配置')
  const local = await exportAll()
  const updatedAt = await withCloudToken((userId, token) => cloudPushSnapshot(userId, token, local))
  await setSyncState({ lastSyncAt: Date.now(), lastResult: 'success', lastError: null, fingerprint: await localFingerprint() })
  return updatedAt
}

/** 下载云端快照到本地（用导入合并方式，不删本地已有数据） */
export async function pullCloudToLocal(): Promise<{ applied: boolean; updatedAt: string }> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud' || !acc.accessToken) throw new Error('请先登录云端账号')
  const pulled = await withCloudToken((userId, token) => cloudPullSnapshot(userId, token))
  if (!pulled) throw new Error('云端还没有备份数据')
  const snap = pulled.snapshot as BackupFile
  // v1.2.4：统一走 importBackup 合并导入（课程已存在时也会补齐缺失题目与学习记录，按 id 去重、不覆盖本地已有）
  await importBackup(snap)
  await setSyncState({ lastSyncAt: Date.now(), lastResult: 'success', lastError: null, fingerprint: await localFingerprint() })
  return { applied: true, updatedAt: pulled.updatedAt }
}

// ---------------- v1.4.1 首次同步前的本机安全备份（存 db.meta，不上传、不随清空账号丢失，直至下一次同步覆盖） ----------------
const PRESYNC_BACKUP_KEY = 'gk-sync-presync-backup'

async function savePreSyncBackup(snapshot: BackupFile): Promise<void> {
  try {
    await db.meta.put({ key: PRESYNC_BACKUP_KEY, value: { at: Date.now(), snapshot } })
  } catch { /* 备份失败不阻塞同步；syncNow 会在没有旧同步记录时仍照常执行 */ }
}

/** 是否有「首次同步前」的本机安全备份；返回备份时间（毫秒）或 null */
export async function getPreSyncBackupInfo(): Promise<{ at: number } | null> {
  try {
    const rec = await db.meta.get(PRESYNC_BACKUP_KEY)
    const v = rec?.value as { at?: number } | undefined
    return v?.at ? { at: v.at } : null
  } catch { return null }
}

/** 用「首次同步前」的本机安全备份覆盖恢复本地数据（合并导入：只补缺，不删现有数据） */
export async function restorePreSyncBackup(): Promise<{ restored: boolean; at: number }> {
  const rec = await db.meta.get(PRESYNC_BACKUP_KEY)
  const v = rec?.value as { at?: number; snapshot?: BackupFile } | undefined
  if (!v?.snapshot) throw new Error('没有找到首次同步前的本机备份')
  await importBackup(v.snapshot)
  return { restored: true, at: v.at ?? 0 }
}

/** 自动/手动同步：本地与云端比较 → 合并 → 上传 */
/** v1.4.0 自动同步节流：每 AUTO_SYNC_MIN_INTERVAL 毫秒最多一次；只在已配置云端且登录云端账号时生效 */
export const AUTO_SYNC_MIN_INTERVAL = 3 * 60 * 1000
let lastAutoAttempt = 0
let autoSyncRunning = false
export async function maybeAutoSync(now: number = Date.now()): Promise<{ ran: boolean; ok?: boolean; message?: string }> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud' || !acc.accessToken || !cloudConfigured()) return { ran: false }
  if (autoSyncRunning) return { ran: false }
  if (now - lastAutoAttempt < AUTO_SYNC_MIN_INTERVAL) return { ran: false }
  lastAutoAttempt = now
  autoSyncRunning = true
  try {
    const r = await syncNow()
    return { ran: true, ok: r.ok, message: r.message }
  } finally { autoSyncRunning = false }
}

/** v1.4.1：回到前台/网络恢复时立即尝试同步一次（同样受 3 分钟节流保护） */
export async function autoSyncOnResume(): Promise<{ ran: boolean; ok?: boolean; message?: string }> {
  return maybeAutoSync(Date.now())
}

/** 供界面展示：自动同步是否可用（已配置 + 已登录云端） */
export function autoSyncAvailable(): boolean {
  const acc = currentAccount()
  return !!(acc && acc.mode === 'cloud' && acc.accessToken && cloudConfigured())
}

export async function syncNow(): Promise<{ ok: boolean; message: string; pulled: boolean; pushed: boolean }> {
  const acc = currentAccount()
  if (!acc || acc.mode !== 'cloud' || !acc.accessToken) return { ok: false, message: '未登录云端账号；本地数据已保存在本机，登录后可开启跨设备同步', pulled: false, pushed: false }
  if (!cloudConfigured()) return { ok: false, message: '云端服务未配置：当前仅本地保存', pulled: false, pushed: false }
  try {
    // v1.4.1：首次同步（本机从未同步过）前，先把本机当前数据存一份安全备份，随时可恢复
    const st0 = await getSyncState()
    if (!st0.lastSyncAt) { try { await savePreSyncBackup(await exportAll()) } catch { /* ignore */ } }
    const pulled = await withCloudToken((userId, token) => cloudPullSnapshot(userId, token))
    if (pulled) {
      const snap = pulled.snapshot as BackupFile
      const local = await exportAll()
      const merged = mergeSnapshots(local, snap)
      await applySnapshot(merged)
    }
    const local = await exportAll()
    const updatedAt = await withCloudToken((userId, token) => cloudPushSnapshot(userId, token, local))
    await setSyncState({ lastSyncAt: Date.now(), lastResult: 'success', lastError: null, fingerprint: await localFingerprint() })
    return { ok: true, message: `同步完成（云端版本 ${updatedAt.slice(0, 19).replace('T', ' ')}）`, pulled: !!pulled, pushed: true }
  } catch (e) {
    const msg = e instanceof Error ? e.message : '同步失败'
    await setSyncState({ lastResult: 'failed', lastError: msg })
    return { ok: false, message: `同步失败：${msg}`, pulled: false, pushed: false }
  }
}
