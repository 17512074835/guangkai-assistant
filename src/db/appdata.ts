/** 个人资料 / 收藏 / 最近访问 / 消息中心 / 数据完整性检查（v1.2）：全部存本地 IndexedDB（appMeta 表） */
import { db } from './index'

// ---------------- 个人资料 ----------------

export interface ProfileBackground {
  type: 'default' | 'builtin' | 'image' | 'gradient' | 'solid'
  value: string
}

export interface UserProfile {
  /** 本地用户 id（固定 'local'，未来绑定账号后可换成云端账号 id） */
  localUserId: string
  avatar: string
  /** v1.2.2 自定义头像图片（dataURL，裁剪后的正方形头像）；优先于 emoji 头像显示 */
  avatarImage?: string
  /** v1.2.2 个人中心背景（内置素材 / 上传图片 / 渐变 / 纯色）；默认只影响「我的」页面 */
  centerBackground?: ProfileBackground
  /** v1.4.0 五个一级页面背景（首页/学习/冒险/成长/我的；可统一或逐页单独设置） */
  pageBackgrounds?: import('../lib/pageBackgrounds').PageBackgrounds
  nickname: string
  bio: string
  /** 是否已完成欢迎页选择（local = 本地模式，account = 已登录） */
  mode: 'none' | 'local' | 'account'
  createdAt: number
  updatedAt: number
}

const PROFILE_KEY = 'profile'

export function defaultProfile(now: number = Date.now()): UserProfile {
  return { localUserId: 'local', avatar: '🎓', nickname: '学习者', bio: '', mode: 'none', createdAt: now, updatedAt: now }
}

export async function getProfile(): Promise<UserProfile> {
  const rec = await db.appMeta.get(PROFILE_KEY)
  const p = (rec?.value as UserProfile | undefined) ?? defaultProfile()
  return { ...defaultProfile(), ...p }
}

export async function saveProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
  const cur = await getProfile()
  const next: UserProfile = { ...cur, ...patch, updatedAt: Date.now() }
  await db.appMeta.put({ key: PROFILE_KEY, value: next })
  try { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('gk-profile-saved', { detail: next })) } catch { /* ignore */ }
  return next
}

// ---------------- 最近访问 ----------------

export interface RecentVisit {
  path: string
  title: string
  at: number
  /** 附加参数（课程 id 等） */
  params?: Record<string, any>
}

const RECENT_KEY = 'recent-visits'
const RECENT_MAX = 30

export async function listRecentVisits(): Promise<RecentVisit[]> {
  const rec = await db.appMeta.get(RECENT_KEY)
  return ((rec?.value as RecentVisit[] | undefined) ?? []).slice()
}

export async function recordVisit(v: { path: string; title: string; params?: Record<string, any> }, now: number = Date.now()): Promise<void> {
  const list = await listRecentVisits()
  const key = (x: { path: string; params?: Record<string, any> }) => x.path + '?' + JSON.stringify(x.params ?? {})
  const filtered = list.filter((x) => key(x) !== key(v))
  filtered.unshift({ ...v, at: now })
  await db.appMeta.put({ key: RECENT_KEY, value: filtered.slice(0, RECENT_MAX) })
}

export async function clearRecentVisits(): Promise<void> {
  await db.appMeta.put({ key: RECENT_KEY, value: [] })
}

// ---------------- 收藏（功能 / 题目 / 知识点） ----------------

export type FavKind = 'feature' | 'question' | 'knowledge'

export interface Favorite {
  id: string
  kind: FavKind
  /** feature: 导航 path；question: 题目 id；knowledge: 知识点名 */
  refId: string
  title: string
  /** 附加信息：courseId / knowledgePoint / questionId */
  meta?: Record<string, any>
  createdAt: number
}

const FAV_KEY = 'favorites'

export async function listFavorites(): Promise<Favorite[]> {
  const rec = await db.appMeta.get(FAV_KEY)
  return ((rec?.value as Favorite[] | undefined) ?? []).slice()
}

export async function isFavorite(kind: FavKind, refId: string): Promise<boolean> {
  return (await listFavorites()).some((f) => f.kind === kind && f.refId === refId)
}

export async function addFavorite(f: { kind: FavKind; refId: string; title: string; meta?: Record<string, any> }, now: number = Date.now()): Promise<Favorite> {
  const list = await listFavorites()
  const ex = list.find((x) => x.kind === f.kind && x.refId === f.refId)
  if (ex) return ex
  const rec: Favorite = { id: `fav_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`, kind: f.kind, refId: f.refId, title: f.title, meta: f.meta, createdAt: now }
  await db.appMeta.put({ key: FAV_KEY, value: [rec, ...list].slice(0, 200) })
  return rec
}

export async function removeFavorite(kind: FavKind, refId: string): Promise<void> {
  const list = await listFavorites()
  await db.appMeta.put({ key: FAV_KEY, value: list.filter((x) => !(x.kind === kind && x.refId === refId)) })
}

export async function toggleFavorite(f: { kind: FavKind; refId: string; title: string; meta?: Record<string, any> }): Promise<boolean> {
  if (await isFavorite(f.kind, f.refId)) { await removeFavorite(f.kind, f.refId); return false }
  await addFavorite(f)
  return true
}

// ---------------- 首页常用功能（快捷入口自定义） ----------------

const QUICK_KEY = 'home-quick-actions'
const DEFAULT_QUICK = ['practice', 'wrong', 'review', 'exam']

export async function getQuickActions(): Promise<string[]> {
  const rec = await db.appMeta.get(QUICK_KEY)
  const v = rec?.value as string[] | undefined
  return v && Array.isArray(v) && v.length ? v : DEFAULT_QUICK.slice()
}

export async function setQuickActions(ids: string[]): Promise<void> {
  await db.appMeta.put({ key: QUICK_KEY, value: Array.from(new Set(ids)).slice(0, 8) })
}

// ---------------- 消息中心 ----------------

export type MessageKind = 'review' | 'task' | 'checkin' | 'points' | 'level' | 'pet' | 'medal' | 'review-result' | 'sync' | 'update' | 'system'

export const MESSAGE_KIND_LABELS: Record<MessageKind, string> = {
  review: '复习提醒', task: '每日任务', checkin: '签到奖励', points: '积分变化', level: '等级升级', pet: '宠物成长', medal: '勋章解锁',
  'review-result': '答案审核', sync: '数据同步', update: '软件更新', system: '系统',
}

export interface AppMessage {
  id: string
  kind: MessageKind
  title: string
  body: string
  at: number
  read: boolean
  /** 可点击跳转的路径 */
  path?: string
  params?: Record<string, any>
}

const MSG_KEY = 'messages'
const MSG_MAX = 200

export async function listMessages(): Promise<AppMessage[]> {
  const rec = await db.appMeta.get(MSG_KEY)
  return ((rec?.value as AppMessage[] | undefined) ?? []).slice().sort((a, b) => b.at - a.at)
}

/** 追加一条消息（同 kind+title+body 的当天重复不重复添加） */
export async function pushMessage(m: Omit<AppMessage, 'id' | 'at' | 'read'> & { at?: number }, now: number = Date.now()): Promise<AppMessage | null> {
  const list = await listMessages()
  const at = m.at ?? now
  const dup = list.find((x) => x.kind === m.kind && x.title === m.title && x.body === m.body && Math.abs(x.at - at) < 60000)
  if (dup) return null
  const rec: AppMessage = { id: `msg_${at.toString(36)}_${Math.random().toString(36).slice(2, 7)}`, kind: m.kind, title: m.title, body: m.body, at, read: false, path: m.path, params: m.params }
  await db.appMeta.put({ key: MSG_KEY, value: [rec, ...list].slice(0, MSG_MAX) })
  return rec
}

export async function markMessageRead(id: string): Promise<void> {
  const list = await listMessages()
  const next = list.map((m) => (m.id === id ? { ...m, read: true } : m))
  await db.appMeta.put({ key: MSG_KEY, value: next })
}

export async function markAllMessagesRead(): Promise<void> {
  const list = await listMessages()
  await db.appMeta.put({ key: MSG_KEY, value: list.map((m) => ({ ...m, read: true })) })
}

export async function clearMessages(): Promise<void> {
  await db.appMeta.put({ key: MSG_KEY, value: [] })
}

export async function unreadMessageCount(): Promise<number> {
  return (await listMessages()).filter((m) => !m.read).length
}

// ---------------- 数据完整性检查 ----------------

export interface IntegrityIssue { type: string; detail: string; count: number }

export interface IntegrityResult {
  ok: boolean
  checkedAt: number
  counts: Record<string, number>
  issues: IntegrityIssue[]
}

/** 检查本地数据完整性：孤儿引用、重复 id、奖励余额与流水一致性等（只读，不修改） */
export async function checkIntegrity(): Promise<IntegrityResult> {
  const [courses, questions, wrongs, history, exams, rewardDays, ledger, pets, fav] = await Promise.all([
    db.courses.toArray(), db.questions.toArray(), db.wrongQuestions.toArray(), db.answerHistory.toArray(), db.exams.toArray(),
    db.rewardDays.toArray(), db.rewardLedger.toArray(), db.pets.get('me'), listFavorites(),
  ])
  const courseIds = new Set(courses.map((c) => c.id))
  const questionIds = new Set(questions.map((q) => q.id))
  const issues: IntegrityIssue[] = []

  const orphanCourses = [...wrongs, ...history].filter((x: any) => !courseIds.has(x.courseId)).length
  if (orphanCourses > 0) issues.push({ type: 'orphan-ref', detail: '错题或答题历史引用了不存在的课程', count: orphanCourses })
  const orphanQ = questions.filter((q) => !courseIds.has(q.courseId)).length
  if (orphanQ > 0) issues.push({ type: 'orphan-question', detail: '题目引用了不存在的课程', count: orphanQ })
  const orphanWrongQ = wrongs.filter((w) => !questionIds.has(w.questionId)).length
  if (orphanWrongQ > 0) issues.push({ type: 'orphan-wrong', detail: '错题引用了不存在的题目', count: orphanWrongQ })
  const dupQIds = questions.length - new Set(questions.map((q) => q.id)).size
  if (dupQIds > 0) issues.push({ type: 'dup-id', detail: '题目 id 重复', count: dupQIds })
  // 积分流水余额一致性：最后一条 balanceAfter 应等于 delta 之和
  const sum = ledger.reduce((s, e) => s + e.delta, 0)
  const last = [...ledger].sort((a, b) => a.at - b.at).at(-1)
  if (last && typeof last.balanceAfter === 'number' && last.balanceAfter !== sum) {
    issues.push({ type: 'reward-balance', detail: `积分流水合计 ${sum} 与最后余额 ${last.balanceAfter} 不一致（历史数据可能存在人工导入/旧版本）`, count: 1 })
  }
  const dayDates = rewardDays.map((d) => d.date)
  const dupDays = dayDates.length - new Set(dayDates).size
  if (dupDays > 0) issues.push({ type: 'dup-checkin', detail: '同一天存在多条签到记录', count: dupDays })
  const badExams = exams.filter((e) => e.status === 'finished' && !e.results).length
  if (badExams > 0) issues.push({ type: 'exam-missing-result', detail: '已交卷的模拟考试缺少判分结果', count: badExams })
  void fav; void pets

  return {
    ok: issues.length === 0, checkedAt: Date.now(),
    counts: { courses: courses.length, questions: questions.length, wrongQuestions: wrongs.length, answerHistory: history.length, exams: exams.length, rewardDays: rewardDays.length, rewardLedger: ledger.length, favorites: fav.length },
    issues,
  }
}
