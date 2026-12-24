/** 每日打卡与奖励系统：本地日期、积分明细、等级、成就（全部存 IndexedDB，可纳入备份） */
import { db, newId } from './index'
import {
  ACHIEVEMENTS, REWARD_DAILY_CAP, REWARD_RULES, STREAK_BONUSES, LEVELS,
  type AchievementRecord, type LedgerType, type RewardDay, type RewardLedgerEntry, type RewardTaskId,
} from './types'

// ---------------- 日期工具（一律按本地日期，避免 UTC 时区把深夜算到前一天/后一天） ----------------

export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function addDaysStr(s: string, n: number): string {
  const d = parseDateStr(s)
  d.setDate(d.getDate() + n)
  return localDateStr(d)
}

/** a → b 相差的天数（b - a） */
export function diffDays(a: string, b: string): number {
  return Math.round((parseDateStr(b).getTime() - parseDateStr(a).getTime()) / 86400000)
}

/** 由签到日期集合计算「截至 today 的连续签到天数」：今天没签但昨天签了仍算连续（今天还有机会补上） */
export function computeStreak(dates: Iterable<string>, today: string): number {
  const set = new Set(dates)
  let cur = set.has(today) ? today : addDaysStr(today, -1)
  if (!set.has(cur)) return 0
  let n = 0
  while (set.has(cur)) {
    n++
    cur = addDaysStr(cur, -1)
  }
  return n
}

// ---------------- 等级 ----------------

export interface LevelInfo {
  index: number
  name: string
  min: number
  nextName: string | null
  nextMin: number | null
  /** 距离下一级还差多少分（已满级为 null） */
  toNext: number | null
  /** 当前等级内的进度 0~1（已满级为 1） */
  progress: number
}

export function levelOf(totalEarned: number): LevelInfo {
  let idx = 0
  for (let i = 0; i < LEVELS.length; i++) if (totalEarned >= LEVELS[i].minPoints) idx = i
  const cur = LEVELS[idx]
  const next = LEVELS[idx + 1]
  if (!next) return { index: idx, name: cur.name, min: cur.minPoints, nextName: null, nextMin: null, toNext: null, progress: 1 }
  const span = next.minPoints - cur.minPoints
  return {
    index: idx, name: cur.name, min: cur.minPoints, nextName: next.name, nextMin: next.minPoints,
    toNext: Math.max(0, next.minPoints - totalEarned),
    progress: Math.min(1, Math.max(0, (totalEarned - cur.minPoints) / span)),
  }
}

// ---------------- 防时钟回拨 ----------------

const CLOCK_KEY = 'reward-clock'

async function readFloor(): Promise<number> {
  const rec = await db.meta.get(CLOCK_KEY)
  const v = rec?.value as { floor?: number } | undefined
  return typeof v?.floor === 'number' ? v.floor : 0
}

/** 若当前时间早于上次记录（最多容忍 5 分钟误差）→ 视为系统时间被调早，拒绝发奖 */
function assertClock(now: number, floor: number): void {
  if (floor > 0 && now + 5 * 60 * 1000 < floor) {
    throw new Error('检测到设备时间被调早，暂时不能签到或领取奖励。请把时间改回正确时间后再试。')
  }
}

async function bumpFloor(now: number): Promise<void> {
  const floor = await readFloor()
  if (now > floor) await db.meta.put({ key: CLOCK_KEY, value: { floor: now } })
}

// ---------------- 读数据 ----------------

function emptyDay(date: string): RewardDay {
  return { date, answerIds: [], reviewedIds: [], claimed: {}, streakMilestones: [], earned: 0, updatedAt: Date.now() }
}

async function ensureDay(date: string): Promise<RewardDay> {
  const cur = await db.rewardDays.get(date)
  return cur ?? emptyDay(date)
}

export interface RewardSummary {
  today: string
  day: RewardDay
  checkedInToday: boolean
  streak: number
  bestStreak: number
  totalCheckins: number
  /** 积分余额（累计获得 − 累计消耗；目前只有获得，二者相等） */
  totalPoints: number
  totalEarned: number
  level: LevelInfo
  dailyCap: number
  days: RewardDay[]
  ledger: RewardLedgerEntry[]
  achievements: AchievementRecord[]
  clockWarning: boolean
}

export async function getRewardSummary(today?: string): Promise<RewardSummary> {
  const now = Date.now()
  const dateToday = today ?? localDateStr(new Date(now))
  const [days, ledger, achievements, floor] = await Promise.all([
    db.rewardDays.toArray(), db.rewardLedger.toArray(), db.rewardAchievements.toArray(), readFloor(),
  ])
  const day = days.find((d) => d.date === dateToday) ?? emptyDay(dateToday)
  const checkedDates = days.filter((d) => d.checkedInAt).map((d) => d.date)
  const streak = computeStreak(checkedDates, dateToday)
  // 历史最长连续
  let best = 0
  const sorted = checkedDates.slice().sort()
  let run = 0
  for (let i = 0; i < sorted.length; i++) {
    run = i > 0 && diffDays(sorted[i - 1], sorted[i]) === 1 ? run + 1 : 1
    if (run > best) best = run
  }
  const totalEarned = ledger.reduce((s, e) => s + (e.delta > 0 ? e.delta : 0), 0)
  const totalPoints = ledger.reduce((s, e) => s + e.delta, 0)
  return {
    today: dateToday, day, checkedInToday: !!day.checkedInAt, streak, bestStreak: best,
    totalCheckins: checkedDates.length, totalPoints, totalEarned, level: levelOf(totalEarned), dailyCap: REWARD_DAILY_CAP,
    days: days.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    ledger: ledger.slice().sort((a, b) => b.at - a.at),
    achievements: achievements.slice().sort((a, b) => b.unlockedAt - a.unlockedAt),
    clockWarning: floor > 0 && now + 5 * 60 * 1000 < floor,
  }
}

// ---------------- 写数据（都在事务里，逐笔记流水） ----------------

export interface RewardActionResult {
  ok: boolean
  /** 本次新到账的积分（可能为 0：重复/已达上限） */
  awarded: number
  /** 简要说明 */
  message: string
  /** 本次新解锁的成就 */
  unlocked: AchievementRecord[]
  /** 说明本次是否被每日上限截断 */
  capped?: boolean
  /** 内部用：本次是否属于错题复习（用于宠物经验类型） */
  isReview?: boolean
}

interface Ctx {
  now: number
  date: string
  day: RewardDay
  ledger: RewardLedgerEntry[]
  achievements: Map<string, AchievementRecord>
  floor: number
}

const REWARD_TABLES = (): any[] => [db.rewardDays, db.rewardLedger, db.rewardAchievements, db.meta, db.answerHistory, db.questions, db.wrongQuestions, db.exams]

function ledgerBalance(ctx: Ctx): number {
  return ctx.ledger.reduce((s, e) => s + e.delta, 0)
}

/** 发一笔积分（受每日上限约束）并写流水；不修改 day.earned 之外的业务状态 */
function pay(ctx: Ctx, type: LedgerType, points: number, note: string): { awarded: number; capped: boolean } {
  const room = Math.max(0, REWARD_DAILY_CAP - ctx.day.earned)
  const delta = Math.min(points, room)
  const capped = delta < points
  ctx.day.earned += delta
  const balanceAfter = ledgerBalance(ctx) + delta
  const entry: RewardLedgerEntry = {
    id: newId('pt'), date: ctx.date, at: ctx.now, type, delta, balanceAfter,
    note: capped ? `${note}（每日上限 ${REWARD_DAILY_CAP} 分，本次到账 ${delta} 分）` : note,
  }
  ctx.ledger.push(entry)
  return { awarded: delta, capped }
}

function unlock(ctx: Ctx, id: string): AchievementRecord | null {
  if (ctx.achievements.has(id)) return null
  const def = ACHIEVEMENTS.find((a) => a.id === id)
  if (!def) return null
  const rec: AchievementRecord = { id, title: def.title, unlockedAt: ctx.now }
  ctx.achievements.set(id, rec)
  return rec
}

async function openCtx(now: number, allowFutureDate?: string): Promise<Ctx> {
  const floor = await readFloor()
  assertClock(now, floor)
  const date = allowFutureDate ?? localDateStr(new Date(now))
  const [day, ledger, achievements] = await Promise.all([
    ensureDay(date), db.rewardLedger.toArray(), db.rewardAchievements.toArray(),
  ])
  const map = new Map(achievements.map((a) => [a.id, a]))
  return { now, date, day, ledger, achievements: map, floor }
}

async function commitCtx(ctx: Ctx): Promise<void> {
  ctx.day.updatedAt = ctx.now
  await db.rewardDays.put(ctx.day)
  for (const e of ctx.ledger) {
    const exists = await db.rewardLedger.get(e.id)
    if (!exists) await db.rewardLedger.add(e)
  }
  for (const a of ctx.achievements.values()) {
    const exists = await db.rewardAchievements.get(a.id)
    if (!exists) await db.rewardAchievements.add(a)
  }
  await bumpFloor(ctx.now)
}

/** 是否有未完成的单题待自评等，不影响；这里只统计已判分（pending=false）的答题 */
function isJudged(a: { pending?: boolean }): boolean {
  return !a.pending
}

async function distinctJudgedAnswers(): Promise<{ total: number; perCourse: Map<string, Set<string>> }> {
  const history = await db.answerHistory.toArray()
  const all = new Set<string>()
  const perCourse = new Map<string, Set<string>>()
  for (const a of history) {
    if (!isJudged(a)) continue
    all.add(a.questionId)
    if (!perCourse.has(a.courseId)) perCourse.set(a.courseId, new Set())
    perCourse.get(a.courseId)!.add(a.questionId)
  }
  return { total: all.size, perCourse }
}

/** 检查累计答题 / 课程完成 类成就 */
async function checkProgressAchievements(ctx: Ctx): Promise<AchievementRecord[]> {
  const newly: AchievementRecord[] = []
  const { total, perCourse } = await distinctJudgedAnswers()
  for (const [id, n] of [['answers-100', 100], ['answers-500', 500], ['answers-1000', 1000]] as [string, number][]) {
    if (total >= n) { const u = unlock(ctx, id); if (u) newly.push(u) }
  }
  if (!ctx.achievements.has('course-complete')) {
    const questions = await db.questions.toArray()
    const countByCourse = new Map<string, number>()
    for (const q of questions) countByCourse.set(q.courseId, (countByCourse.get(q.courseId) ?? 0) + 1)
    for (const [cid, count] of countByCourse) {
      if (count > 0 && (perCourse.get(cid)?.size ?? 0) >= count) {
        const u = unlock(ctx, 'course-complete')
        if (u) {
          newly.push(u)
          // 学习解锁装扮：称号「课程通关王」
          try { const { grantDressItem } = await import('./adventure'); await grantDressItem('title-course') } catch { /* ignore */ }
        }
        break
      }
    }
  }
  return newly
}

/** 连续签到里程碑奖励：同一段连续签到里每个里程碑只发一次 */
async function applyStreakAndAchievements(ctx: Ctx): Promise<{ awarded: number; capped: boolean; unlocked: AchievementRecord[]; notes: string[] }> {
  let awarded = 0
  let capped = false
  const unlocked: AchievementRecord[] = []
  const notes: string[] = []
  const days = await db.rewardDays.toArray()
  // 把当前 ctx.day 合并进集合（尚未写入数据库）
  const map = new Map(days.map((d) => [d.date, d]))
  map.set(ctx.day.date, ctx.day)
  const checkedDates = Array.from(map.values()).filter((d) => d.checkedInAt).map((d) => d.date)
  const streak = computeStreak(checkedDates, ctx.date)

  // 连续签到奖励（里程碑）
  for (const b of STREAK_BONUSES) {
    if (streak < b.days) continue
    // 当前连续链上的日期
    let cur = ctx.day.checkedInAt ? ctx.date : addDaysStr(ctx.date, -1)
    const chain: RewardDay[] = []
    for (let i = 0; i < streak; i++) {
      const d = map.get(cur)
      if (!d) break
      chain.push(d)
      cur = addDaysStr(cur, -1)
    }
    const already = chain.some((d) => d.streakMilestones.includes(b.days))
    if (!already) {
      ctx.day.streakMilestones = [...ctx.day.streakMilestones, b.days]
      const r = pay(ctx, `streak${b.days}` as LedgerType, b.points, `连续签到 ${b.days} 天奖励`)
      awarded += r.awarded
      if (r.capped) capped = true
      notes.push(`连续签到 ${b.days} 天 +${r.awarded}`)
    }
  }

  // 成就：打卡与连续签到
  if (ctx.day.checkedInAt) {
    const u = unlock(ctx, 'first-checkin'); if (u) unlocked.push(u)
    if (streak >= 3) { const u = unlock(ctx, 'streak-3'); if (u) unlocked.push(u) }
    if (streak >= 7) { const u = unlock(ctx, 'streak-7'); if (u) unlocked.push(u) }
    if (streak >= 30) { const u = unlock(ctx, 'streak-30'); if (u) unlocked.push(u) }
  }
  const prog = await checkProgressAchievements(ctx)
  unlocked.push(...prog)
  return { awarded, capped, unlocked, notes }
}

/** 任务是否满足领取条件（错题是否全部掌握由调用方查询后传入） */
function taskEligible(day: RewardDay, taskId: RewardTaskId, unmasteredWrong: number): boolean {
  switch (taskId) {
    case 'checkin': return !!day.checkedInAt
    case 'answer10': return day.answerIds.length >= 10
    case 'answer50': return day.answerIds.length >= 50
    case 'review': return day.reviewedIds.length > 0 && unmasteredWrong === 0
  }
  return false
}

async function countUnmasteredWrong(): Promise<number> {
  const wrongs = await db.wrongQuestions.toArray()
  return wrongs.filter((w) => !w.mastered).length
}

/** 自动/手动领取所有已达成且未领取的每日任务（不含签到本身） */
async function claimEligibleTasks(ctx: Ctx, forceTask?: RewardTaskId): Promise<{ awarded: number; capped: boolean; messages: string[] }> {
  let awarded = 0
  let capped = false
  const messages: string[] = []
  const unmastered = await countUnmasteredWrong()
  for (const rule of REWARD_RULES) {
    if (rule.id === 'checkin') continue
    if (forceTask && rule.id !== forceTask) continue
    if (ctx.day.claimed[rule.id]) continue
    if (!taskEligible(ctx.day, rule.id, unmastered)) continue
    ctx.day.claimed[rule.id] = ctx.now
    const r = pay(ctx, rule.id as LedgerType, rule.points, rule.label)
    awarded += r.awarded
    if (r.capped) capped = true
    messages.push(`${rule.label} +${r.awarded}`)
  }
  return { awarded, capped, messages }
}

// ---------------- 对外动作 ----------------

/**
 * 手动签到：同一天只能一次；返回 awarded=0 且 ok=false 表示今天已签到。
 * 签到成功会同时结算连续签到奖励与相关成就。
 */
export async function manualCheckIn(now: number = Date.now()): Promise<RewardActionResult> {
  let out: RewardActionResult = { ok: false, awarded: 0, message: '', unlocked: [] }
  await (db.transaction as any)('rw', REWARD_TABLES(), async () => {
    const ctx = await openCtx(now)
    if (ctx.day.checkedInAt) {
      out = { ok: false, awarded: 0, message: '今天已经签到过了，明天再来', unlocked: [] }
      return
    }
    ctx.day.checkedInAt = now
    ctx.day.checkInSource = 'manual'
    const r = pay(ctx, 'checkin', 5, '每日签到')
    ctx.day.claimed.checkin = now
    let total = r.awarded
    let capped = r.capped
    const s = await applyStreakAndAchievements(ctx)
    total += s.awarded
    if (s.capped) capped = true
    const t = await claimEligibleTasks(ctx)
    total += t.awarded
    if (t.capped) capped = true
    await commitCtx(ctx)
    out = {
      ok: true, awarded: total, capped, unlocked: s.unlocked,
      message: `签到成功 +${r.awarded} 分` + (s.notes.length ? `，${s.notes.join('，')}` : '') + (t.messages.length ? `，${t.messages.join('，')}` : ''),
    }
  })
  // 签到给宠物加成长经验（每日一次；宠物系统异常不影响签到）
  try {
    const { petOnCheckin, getPetView } = await import('./adventure')
    const pr = await petOnCheckin(now)
    if (pr.evolved && out.ok) {
      const pv = await getPetView(now)
      out.message += ` · 宠物进化到「${pv.stage.name}」`
    }
  } catch { /* ignore */ }
  return out
}

/** 领取某项每日任务奖励（按钮点击 / 或条件刚满足时调用） */
export async function claimTask(taskId: RewardTaskId, now: number = Date.now()): Promise<RewardActionResult> {
  let out: RewardActionResult = { ok: false, awarded: 0, message: '', unlocked: [] }
  await (db.transaction as any)('rw', REWARD_TABLES(), async () => {
    const ctx = await openCtx(now)
    const rule = REWARD_RULES.find((r) => r.id === taskId)
    if (!rule) { out = { ok: false, awarded: 0, message: '未知任务', unlocked: [] }; return }
    if (taskId === 'checkin') {
      if (ctx.day.checkedInAt) { out = { ok: false, awarded: 0, message: '今天已经签到过了', unlocked: [] }; return }
      out = { ok: false, awarded: 0, message: '请先签到', unlocked: [] }; return
    }
    if (ctx.day.claimed[taskId]) { out = { ok: false, awarded: 0, message: '今天这项奖励已经领过了', unlocked: [] }; return }
    const unmastered = await countUnmasteredWrong()
    if (!taskEligible(ctx.day, taskId, unmastered)) {
      out = { ok: false, awarded: 0, message: `还未满足「${rule.label}」的条件`, unlocked: [] }; return
    }
    const t = await claimEligibleTasks(ctx, taskId)
    const s = await applyStreakAndAchievements(ctx)
    await commitCtx(ctx)
    out = { ok: true, awarded: t.awarded + s.awarded, capped: t.capped || s.capped, unlocked: s.unlocked, message: `${rule.label} +${t.awarded} 分` }
  })
  return out
}

/**
 * 记录一道「有效答题」后的奖励结算（由数据层在已判分答题写入后自动调用）：
 * - 当天不同题目才计数；同一题重复做不重复计数
 * - 当天第一次有效答题自动完成签到（与手动签到共用同一份奖励，每天只发一次）
 * - 触发 10 / 50 题任务、复习任务、成就检查
 */
export async function rewardOnAnswer(courseId: string, questionId: string, opts: { wrongBookRedo?: boolean; now?: number } = {}): Promise<RewardActionResult> {
  const now = opts.now ?? Date.now()
  let out: RewardActionResult = { ok: false, awarded: 0, message: '', unlocked: [] }
  await (db.transaction as any)('rw', REWARD_TABLES(), async () => {
    const ctx = await openCtx(now)
    let changed = false
    if (!ctx.day.answerIds.includes(questionId)) { ctx.day.answerIds.push(questionId); changed = true }
    // 这道题在错题本里（曾经答错）→ 记入今天的复习
    const wrong = await db.wrongQuestions.where('[courseId+questionId]').equals([courseId, questionId]).first()
    const isReview = !!(wrong || opts.wrongBookRedo)
    if (isReview && !ctx.day.reviewedIds.includes(questionId)) { ctx.day.reviewedIds.push(questionId); changed = true }

    const msgs: string[] = []
    let total = 0
    let capped = false
    const unlocked: AchievementRecord[] = []

    // 当天首次有效答题 → 自动签到（若尚未签到）
    if (!ctx.day.checkedInAt) {
      ctx.day.checkedInAt = now
      ctx.day.checkInSource = 'auto'
      const r = pay(ctx, 'checkin', 5, '每日签到（完成有效答题自动签到）')
      ctx.day.claimed.checkin = now
      total += r.awarded; if (r.capped) capped = true
      msgs.push(`已自动完成今日签到 +${r.awarded}`)
      changed = true
    }
    const t = await claimEligibleTasks(ctx)
    if (t.messages.length) { total += t.awarded; if (t.capped) capped = true; msgs.push(...t.messages); changed = true }
    const s = await applyStreakAndAchievements(ctx)
    if (s.awarded > 0 || s.notes.length) { total += s.awarded; if (s.capped) capped = true; msgs.push(...s.notes) }
    unlocked.push(...s.unlocked)

    if (changed || total > 0 || unlocked.length > 0) await commitCtx(ctx)
    out = { ok: total > 0 || unlocked.length > 0, awarded: total, capped, unlocked, message: msgs.join('，'), isReview: opts.wrongBookRedo === true }  })
  // 宠物成长：同一题同一天只加一次经验（防刷），受每日经验上限约束
  try {
    const { petOnAnswer, getPetView } = await import('./adventure')
    const pr = await petOnAnswer(courseId, questionId, { review: out.isReview, now })
    if (pr.gained > 0) { out.message = (out.message ? out.message + '，' : '') + `宠物经验 +${pr.gained}`; out.ok = true }
    if (pr.evolved) {
      const pv = await getPetView(now)
      out.message += ` · 宠物进化到「${pv.stage.name}」`
    }
  } catch { /* 宠物系统异常不影响答题奖励 */ }
  return out
}

/** 模拟考试交卷后调用：判分过的题计入当日与累计答题，并解锁「首次完成一次模拟考试」 */
export async function rewardOnExamFinished(judgedQuestionIds: string[], now: number = Date.now()): Promise<RewardActionResult> {
  let out: RewardActionResult = { ok: false, awarded: 0, message: '', unlocked: [] }
  await (db.transaction as any)('rw', REWARD_TABLES(), async () => {
    const ctx = await openCtx(now)
    let changed = false
    for (const qid of judgedQuestionIds) {
      if (!ctx.day.answerIds.includes(qid)) { ctx.day.answerIds.push(qid); changed = true }
    }
    const msgs: string[] = []
    let total = 0
    let capped = false
    const unlocked: AchievementRecord[] = []
    if (!ctx.day.checkedInAt && ctx.day.answerIds.length > 0) {
      ctx.day.checkedInAt = now
      ctx.day.checkInSource = 'auto'
      const r = pay(ctx, 'checkin', 5, '每日签到（模拟考试交卷自动签到）')
      ctx.day.claimed.checkin = now
      total += r.awarded; if (r.capped) capped = true
      msgs.push(`已自动完成今日签到 +${r.awarded}`)
      changed = true
    }
    const t = await claimEligibleTasks(ctx)
    if (t.messages.length) { total += t.awarded; if (t.capped) capped = true; msgs.push(...t.messages); changed = true }
    const s = await applyStreakAndAchievements(ctx)
    total += s.awarded; if (s.capped) capped = true; msgs.push(...s.notes)
    unlocked.push(...s.unlocked)
    const u = unlock(ctx, 'exam-first')
    if (u) {
      unlocked.push(u); msgs.push('解锁成就「首次完成一次模拟考试」')
      // 学习解锁装扮：称号「一考就过」
      try { const { grantDressItem } = await import('./adventure'); await grantDressItem('title-exam') } catch { /* ignore */ }
    }
    if (changed || total > 0 || unlocked.length > 0) await commitCtx(ctx)
    out = { ok: true, awarded: total, capped, unlocked, message: msgs.join('，') }
  })
  return out
}

/** 错题重做/复习完成后调用（例如在错题本里答对或重做了一题）：记录今日复习，并重新评估「全部复习任务」 */
export async function rewardOnReview(courseId: string, questionId: string, now: number = Date.now()): Promise<RewardActionResult> {
  return rewardOnAnswer(courseId, questionId, { now, wrongBookRedo: true })
}
