/** 学习数据统计 + 全局题目搜索（v1.0）：所有数字都由真实记录算出，不造假数据 */
import { db } from '../db'
import { localDateStr, getRewardSummary } from '../db/reward'
import { inferKnowledgePoint } from './knowledge'
import type { Question, WrongQuestion } from '../db/types'

const questionTypeLabel = (t: Question['type']) => (({ single: '单选题', multiple: '多选题', judge: '判断题', fill: '填空题', short: '简答题' } as Record<string, string>)[t] ?? t)

// ---------------- 全局题目搜索 ----------------

export interface SearchFilters {
  query: string
  courseId: string | 'all'
  type: Question['type'] | 'all'
  /** 答案核实状态 */
  verify: 'all' | 'verified' | 'pending'
  /** 掌握状态（基于错题本 + 是否答对过） */
  mastery: 'all' | 'mastered' | 'unmastered'
  /** 排序 */
  sort: 'relevance' | 'errors' | 'newest'
}

export const DEFAULT_SEARCH: SearchFilters = {
  query: '', courseId: 'all', type: 'all', verify: 'all', mastery: 'all', sort: 'relevance',
}

export interface SearchItem {
  q: Question
  courseName: string
  typeLabel: string
  pending: boolean
  errorCount: number
  mastered: boolean
  answered: number
  correct: number
}

export interface SearchResult {
  items: SearchItem[]
  total: number
  /** 是否被截断（只返回前 LIMIT 条） */
  truncated: boolean
}

const SEARCH_LIMIT = 200

/** 关键字打分：命中题干 / 选项 / 解析 / 知识点分别计分 */
function scoreOf(q: Question, kw: string[]): number {
  if (!kw.length) return 0
  const hay = `${q.content}\n${(q.options ?? []).join('\n')}\n${q.explanation ?? ''}\n${q.knowledgePoint ?? ''}\n${inferKnowledgePoint(q)}`.toLowerCase()
  let s = 0
  for (const k of kw) {
    if (!k) continue
    let idx = hay.indexOf(k)
    let count = 0
    while (idx >= 0 && count < 5) { count++; idx = hay.indexOf(k, idx + k.length) }
    if (count > 0) s += count * (q.content.toLowerCase().includes(k) ? 3 : 1)
  }
  return s
}

/**
 * 全局题目搜索：支持课程、题型、答案核实状态、掌握状态筛选；支持按错误次数排序；显示题目来源。
 * 纯内存计算（题目在本地 IndexedDB，量级几千题），带防抖由调用方负责。
 */
export async function searchQuestions(filters: SearchFilters): Promise<SearchResult> {
  const [questions, courses, wrongs, history] = await Promise.all([
    db.questions.toArray(), db.courses.toArray(), db.wrongQuestions.toArray(), db.answerHistory.toArray(),
  ])
  const courseName = new Map(courses.map((c) => [c.id, c.name]))
  const wrongByQ = new Map<string, WrongQuestion>()
  for (const w of wrongs) wrongByQ.set(w.questionId, w)
  const statMap = new Map<string, { answered: number; correct: number }>()
  for (const a of history) {
    const s = statMap.get(a.questionId) ?? { answered: 0, correct: 0 }
    s.answered += 1
    if (!a.pending && a.isCorrect) s.correct += 1
    statMap.set(a.questionId, s)
  }
  const kw = filters.query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const out: SearchItem[] = []
  for (const q of questions) {
    if (filters.courseId !== 'all' && q.courseId !== filters.courseId) continue
    if (filters.type !== 'all' && q.type !== filters.type) continue
    const pending = q.verificationStatus === 'unverified' || !q.correctAnswer.trim()
    if (filters.verify === 'verified' && pending) continue
    if (filters.verify === 'pending' && !pending) continue
    const w = wrongByQ.get(q.id)
    const st = statMap.get(q.id)
    // 掌握：不在错题本（或已掌握）且 曾答对过；未掌握：错题本里未掌握 或 从未答对
    const mastered = w ? w.mastered : !!(st && st.correct > 0)
    if (filters.mastery === 'mastered' && !mastered) continue
    if (filters.mastery === 'unmastered' && mastered) continue
    const sc = scoreOf(q, kw)
    if (kw.length && sc === 0) continue
    out.push({
      q, courseName: courseName.get(q.courseId) ?? '已删除课程', typeLabel: questionTypeLabel(q.type),
      pending, errorCount: w?.errorCount ?? 0, mastered, answered: st?.answered ?? 0, correct: st?.correct ?? 0,
    })
  }
  out.sort((a, b) => {
    if (filters.sort === 'errors') return b.errorCount - a.errorCount || b.answered - a.answered
    if (filters.sort === 'newest') return (b.q.updatedAt ?? 0) - (a.q.updatedAt ?? 0)
    if (kw.length) {
      const sa = scoreOf(a.q, kw), sb = scoreOf(b.q, kw)
      if (sb !== sa) return sb - sa
    }
    return (b.q.updatedAt ?? 0) - (a.q.updatedAt ?? 0)
  })
  return { items: out.slice(0, SEARCH_LIMIT), total: out.length, truncated: out.length > SEARCH_LIMIT }
}

// ---------------- 学习统计（真实数据） ----------------

export interface DayPoint { date: string; label: string; answers: number; correct: number; wrong: number; rate: number | null }

export interface CourseMastery { id: string; name: string; total: number; answeredDistinct: number; correctDistinct: number; wrongOpen: number; mastery: number }

export interface StatsData {
  /** 近 7 天 / 近 30 天 */
  days7: DayPoint[]
  days30: DayPoint[]
  /** 正确率变化：按天（已判分）近 30 天 */
  accuracy: { label: string; rate: number | null }[]
  /** 错题变化：每日新增错题数（按错题 createdAt 日期）近 30 天 */
  wrongTrend: { label: string; count: number }[]
  /** 各课程掌握程度 */
  mastery: CourseMastery[]
  /** 今日复习完成率（今日已复习过的错题 / 今日应复习(未掌握错题或今日已复习)） */
  reviewToday: { done: number; due: number; rate: number | null }
  streak: number
  /** 积分成长曲线（按日累计积分，近 30 天） */
  pointsCurve: { label: string; total: number }[]
  /** 宠物成长记录：每日成长经验（来自宠物 growth 只能拿今天；用 rewardDays 与答题记录重建是不准的——改为累计经验与每个阶段达成） */
  pet: { name: string; exp: number; stage: string; evolvedAt: { label: string; exp: number }[] } | null
  totalAnswers: number
  totalDays: number
}

function dayKey(d: Date): string { return localDateStr(d) }

/** 最近 n 天的日期（含今天），从早到晚 */
export function lastNDates(n: number, now: Date = new Date()): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    out.push(dayKey(d))
  }
  return out
}

export async function loadStats(now: Date = new Date()): Promise<StatsData> {
  const [courses, questions, history, wrongs, days, ledger, pet, reward] = await Promise.all([
    db.courses.toArray(), db.questions.toArray(), db.answerHistory.toArray(), db.wrongQuestions.toArray(),
    db.rewardDays.toArray(), db.rewardLedger.toArray(), db.pets.get('me'), getRewardSummary(localDateStr(now)),
  ])
  const byDay = new Map<string, { answers: number; correct: number; wrong: number }>()
  for (const a of history) {
    const d = localDateStr(new Date(a.answeredAt))
    const cur = byDay.get(d) ?? { answers: 0, correct: 0, wrong: 0 }
    cur.answers += 1
    if (a.pending) { /* 待核实不判分 */ } else if (a.isCorrect) { cur.correct += 1 } else { cur.wrong += 1 }
    byDay.set(d, cur)
  }
  const makeDays = (n: number): DayPoint[] => lastNDates(n, now).map((date) => {
    const s = byDay.get(date) ?? { answers: 0, correct: 0, wrong: 0 }
    const judged = s.correct + s.wrong
    return {
      date, label: date.slice(5), answers: s.answers, correct: s.correct, wrong: s.wrong,
      rate: judged ? Math.round((s.correct / judged) * 100) : null,
    }
  })
  const days30 = makeDays(30)
  const days7 = days30.slice(-7)

  const accuracy = days30.map((d) => ({ label: d.label, rate: d.rate }))
  // 错题变化：每天新增错题（用错题记录的 createdAt）
  const wrongByDay = new Map<string, number>()
  for (const w of wrongs) {
    const d = localDateStr(new Date(w.createdAt))
    wrongByDay.set(d, (wrongByDay.get(d) ?? 0) + 1)
  }
  const wrongTrend = days30.map((d) => ({ label: d.label, count: wrongByDay.get(d.date) ?? 0 }))

  // 掌握程度：按课程
  const everCorrectByQ = new Set<string>()
  for (const a of history) if (!a.pending && a.isCorrect) everCorrectByQ.add(a.questionId)
  const openWrongByCourse = new Map<string, number>()
  for (const w of wrongs) if (!w.mastered) openWrongByCourse.set(w.courseId, (openWrongByCourse.get(w.courseId) ?? 0) + 1)
  const mastery: CourseMastery[] = courses.map((c) => {
    const qs = questions.filter((q) => q.courseId === c.id)
    const total = qs.length
    const answeredDistinct = qs.filter((q) => everCorrectByQ.has(q.id) || history.some((a) => a.questionId === q.id)).length
    const correctDistinct = qs.filter((q) => everCorrectByQ.has(q.id)).length
    return {
      id: c.id, name: c.name, total, answeredDistinct, correctDistinct,
      wrongOpen: openWrongByCourse.get(c.id) ?? 0,
      mastery: total ? Math.round((correctDistinct / total) * 100) : 0,
    }
  }).sort((a, b) => b.mastery - a.mastery)

  const today = localDateStr(now)
  const todayRec = days.find((d) => d.date === today)
  const reviewedToday = new Set(todayRec?.reviewedIds ?? [])
  const done = reviewedToday.size
  const openWrong = wrongs.filter((w) => !w.mastered).length
  // 「应复习」= 今日已复习 + 当前仍未掌握错题（Today 待完成的）
  const due = done + openWrong
  const reviewToday = { done, due, rate: due ? Math.round((done / due) * 100) : null }

  // 积分成长曲线：按日累计（包含所有正负变化）
  const ledgerByDay = new Map<string, number>()
  for (const e of ledger) ledgerByDay.set(e.date, (ledgerByDay.get(e.date) ?? 0) + e.delta)
  // 起始余额 = 30 天前之前的所有变化
  const firstDay = days30[0]?.date ?? today
  let acc = 0
  for (const e of ledger) if (e.date < firstDay) acc += e.delta
  const pointsCurve = days30.map((d) => {
    acc += ledgerByDay.get(d.date) ?? 0
    return { label: d.label, total: acc }
  })

  // 宠物成长记录：从 rewardDays 的持有时间无法还原历史经验，改为真实可得的：当前经验 + 阶段门槛达成记录（由 exp 推导）
  let petInfo: StatsData['pet'] = null
  if (pet) {
    const stages = [
      { name: '幼崽', exp: 0 }, { name: '少年', exp: 60 }, { name: '青年', exp: 180 }, { name: '成年', exp: 400 },
    ]
    const evolvedAt = stages.filter((s) => pet.exp >= s.exp).map((s) => ({ label: s.name, exp: s.exp }))
    petInfo = { name: pet.name, exp: pet.exp, stage: evolvedAt[evolvedAt.length - 1]?.label ?? '幼崽', evolvedAt }
  }

  const daysSet = new Set(byDay.keys())
  for (const d of days) if (d.checkedInAt) daysSet.add(d.date)

  return {
    days7, days30, accuracy, wrongTrend, mastery, reviewToday, streak: reward.streak,
    pointsCurve, pet: petInfo, totalAnswers: history.length, totalDays: daysSet.size,
  }
}

/** 今日待复习错题（未掌握错题，优先今天还没复习的） */
export async function getTodayReviewList(): Promise<{ courseId: string; questionId: string; courseName: string }[]> {
  const [wrongs, courses] = await Promise.all([db.wrongQuestions.toArray(), db.courses.toArray()])
  const cm = new Map(courses.map((c) => [c.id, c.name]))
  return wrongs.filter((w) => !w.mastered).map((w) => ({ courseId: w.courseId, questionId: w.questionId, courseName: cm.get(w.courseId) ?? '' }))
}
