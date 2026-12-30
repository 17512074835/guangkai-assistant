import Dexie, { type Table } from 'dexie'
import { WRONG_MASTERED_STREAK } from './types'
import type {
  AnswerEdit, AnswerHistory, AchievementRecord, Course, Exam, ExamResultItem, PlatformAnswerRecord, Question, RewardDay, RewardLedgerEntry, Round, RoundMode, VerificationRecord, WrongQuestion,
} from './types'
import type { ChestRecord, DailyChallenge, PetState } from './adventure-types'
import type { LookupRecord, QuestionEdit, UserFeedback } from './quality-types'
import { isBlockedQuality, looksStructurallyBroken } from './quality-types'

export class GuangKaiDB extends Dexie {
  courses!: Table<Course, string>
  questions!: Table<Question, string>
  wrongQuestions!: Table<WrongQuestion, string>
  answerHistory!: Table<AnswerHistory, string>
  rounds!: Table<Round, string>
  exams!: Table<Exam, string>
  verifications!: Table<VerificationRecord, string>
  platformAnswers!: Table<PlatformAnswerRecord, string>
  rewardDays!: Table<RewardDay, string>
  rewardLedger!: Table<RewardLedgerEntry, string>
  rewardAchievements!: Table<AchievementRecord, string>
  pets!: Table<PetState, string>
  chests!: Table<ChestRecord, string>
  challenges!: Table<DailyChallenge, string>
  mapProgress!: Table<{ id: string; courseId: string; levelKey: string; kind: string; clearedIds: string[]; completed: boolean; completedAt?: number }, string>
  adventureMeta!: Table<{ key: string; value: unknown }, string>
  /** v6 题库质量管理 */
  questionEdits!: Table<QuestionEdit, string>
  userFeedback!: Table<UserFeedback, string>
  lookups!: Table<LookupRecord, string>
  qualityMeta!: Table<{ key: string; value: unknown }, string>
  /** v7 应用数据：个人资料、收藏、最近访问、消息中心（key-value） */
  appMeta!: Table<{ key: string; value: unknown }, string>
  meta!: Table<{ key: string; value: unknown }, string>

  constructor(name = 'guangkai-assistant') {
    super(name)
    // 版本升级：以后新增字段/索引时加 version(4)…，不要修改已有版本
    this.version(1).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered',
      answerHistory: '&id, courseId, questionId, answeredAt, [courseId+questionId]',
      meta: '&key',
    })
    // v2：新增刷题轮次表，答题历史增加 roundId
    this.version(2).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      meta: '&key',
    })
    // v3：新增模拟考试、答案核查表；错题收藏标记；答题历史增加 examId 索引（仅新增，不改动已有数据）
    this.version(3).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered, starred',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, examId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      exams: '&id, courseId, status, startedAt',
      verifications: '&id, questionId, courseId, checkedAt',
      platformAnswers: '&id, questionId, courseId',
      meta: '&key',
    })
    // v4：每日打卡与奖励系统（新增 rewardDays / rewardLedger / rewardAchievements 三张表；不改动已有数据）
    this.version(4).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered, starred',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, examId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      exams: '&id, courseId, status, startedAt',
      verifications: '&id, questionId, courseId, checkedAt',
      platformAnswers: '&id, questionId, courseId',
      rewardDays: '&date, checkedInAt',
      rewardLedger: '&id, date, at, type',
      rewardAchievements: '&id, unlockedAt',
      meta: '&key',
    })
    // v5：学习冒险乐园（宠物 / 每日宝箱 / 每日挑战 / 冒险地图进度 / 冒险元数据（装扮、AI 伙伴）；只新增表，不动旧数据）
    this.version(5).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered, starred',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, examId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      exams: '&id, courseId, status, startedAt',
      verifications: '&id, questionId, courseId, checkedAt',
      platformAnswers: '&id, questionId, courseId',
      rewardDays: '&date, checkedInAt',
      rewardLedger: '&id, date, at, type',
      rewardAchievements: '&id, unlockedAt',
      pets: '&id',
      chests: '&date, openedAt',
      challenges: '&date',
      mapProgress: '&id, courseId',
      adventureMeta: '&key',
      meta: '&key',
    })
    // v6：题库质量管理（题目质量状态 / 修改历史 / 用户纠错反馈 / 搜题与 AI 审核记录 / 质量巡检记录）；只新增表，questions 不加索引（沿用旧表结构，质量字段是可选属性）
    this.version(6).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered, starred',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, examId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      exams: '&id, courseId, status, startedAt',
      verifications: '&id, questionId, courseId, checkedAt',
      platformAnswers: '&id, questionId, courseId',
      rewardDays: '&date, checkedInAt',
      rewardLedger: '&id, date, at, type',
      rewardAchievements: '&id, unlockedAt',
      pets: '&id',
      chests: '&date, openedAt',
      challenges: '&date',
      mapProgress: '&id, courseId',
      adventureMeta: '&key',
      questionEdits: '&id, questionId, courseId, at',
      userFeedback: '&id, questionId, courseId, status, submittedAt',
      lookups: '&id, questionId, courseId, at',
      qualityMeta: '&key',
      appMeta: '&key',
      meta: '&key',
    })
  }
}

export const db = new GuangKaiDB()

export function newId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}_${rand}`
}

export class DuplicateNameError extends Error {
  constructor(name: string) {
    super(`已存在名为「${name}」的课程，课程名称不能重复`)
    this.name = 'DuplicateNameError'
  }
}

export class NotFoundError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'NotFoundError'
  }
}

function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ')
}

/** 检查课程名是否已被占用（排除 excludeId） */
export async function findCourseByName(name: string, excludeId?: string): Promise<Course | undefined> {
  const key = cleanName(name).toLowerCase()
  const all = await db.courses.toArray()
  return all.find((c) => c.id !== excludeId && c.name.toLowerCase() === key)
}

export async function addCourse(input: { name: string; description?: string }): Promise<Course> {
  const name = cleanName(input.name)
  if (!name) throw new Error('课程名称不能为空')
  if (await findCourseByName(name)) throw new DuplicateNameError(name)
  const now = Date.now()
  const course: Course = {
    id: newId('course'),
    name,
    description: (input.description ?? '').trim(),
    createdAt: now,
    updatedAt: now,
  }
  await db.courses.add(course)
  return course
}

export async function updateCourse(id: string, patch: { name?: string; description?: string }): Promise<Course> {
  const cur = await db.courses.get(id)
  if (!cur) throw new NotFoundError('课程不存在')
  let name = cur.name
  if (patch.name !== undefined) {
    name = cleanName(patch.name)
    if (!name) throw new Error('课程名称不能为空')
    if (await findCourseByName(name, id)) throw new DuplicateNameError(name)
  }
  const updated: Course = {
    ...cur,
    name,
    description: patch.description !== undefined ? patch.description.trim() : cur.description,
    updatedAt: Date.now(),
  }
  await db.courses.put(updated)
  return updated
}

/** v1.6.0：课程标星（重点课程）—— 课程中心/选科目页置顶显示 */
export async function toggleCourseStar(id: string): Promise<Course> {
  const cur = await db.courses.get(id)
  if (!cur) throw new NotFoundError('课程不存在')
  const updated: Course = { ...cur, starred: !cur.starred, updatedAt: Date.now() }
  await db.courses.put(updated)
  return updated
}

/** v1.6.0：按「重点课程」把三门重点课自动标星（只做一次，已有星标不覆盖） */
export async function seedDefaultStarredCourses(): Promise<number> {
  const names = ['客户服务管理', '财务管理', '人力资源']
  let n = 0
  for (const name of names) {
    const c = (await db.courses.toArray()).find((x) => x.name === name)
    if (c && !c.starred) { await db.courses.put({ ...c, starred: true, updatedAt: Date.now() }); n += 1 }
  }
  return n
}

/** 删除课程，并级联删除其题目、错题、答题记录、刷题轮次（单事务，保证不残留孤儿数据） */
export async function deleteCourse(id: string): Promise<void> {
  const tables = [db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, db.exams]
  await (db.transaction as any)('rw', tables, async () => {
    const cur = await db.courses.get(id)
    if (!cur) throw new NotFoundError('课程不存在')
    await db.questions.where('courseId').equals(id).delete()
    await db.wrongQuestions.where('courseId').equals(id).delete()
    await db.answerHistory.where('courseId').equals(id).delete()
    await db.rounds.where('courseId').equals(id).delete()
    await db.exams.where('courseId').equals(id).delete()
    await db.courses.delete(id)
  })
}

// ---------------- 题目 ----------------

export async function addQuestion(input: Omit<Question, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Question> {
  const now = Date.now()
  const q: Question = {
    ...input,
    id: input.id ?? newId('q'),
    createdAt: now,
    updatedAt: now,
  }
  await db.questions.add(q)
  return q
}

export async function updateQuestion(id: string, patch: Partial<Omit<Question, 'id' | 'courseId' | 'createdAt'>>): Promise<Question> {
  const cur = await db.questions.get(id)
  if (!cur) throw new NotFoundError('题目不存在')
  const updated: Question = { ...cur, ...patch, id: cur.id, courseId: cur.courseId, createdAt: cur.createdAt, updatedAt: Date.now() }
  if (patch.type || patch.correctAnswer !== undefined) {
    updated.correctAnswer = patch.correctAnswer ?? cur.correctAnswer
  }
  await db.questions.put(updated)
  return updated
}

/**
 * 修改题目答案并保留修改历史（原答案、初始答案都不丢）。
 * action 标明来源：manual-edit 人工编辑 / adopt-check 采用联网核查答案 / adopt-platform 采用平台截图答案
 */
export async function changeAnswer(
  id: string,
  input: { to: string; action: AnswerEdit['action']; note: string; verificationStatus?: Question['verificationStatus'] },
): Promise<Question> {
  const cur = await db.questions.get(id)
  if (!cur) throw new NotFoundError('题目不存在')
  const now = Date.now()
  const from = cur.correctAnswer
  if (from === input.to && !input.verificationStatus) return cur
  const history = [...(cur.answerHistory ?? [])]
  if (from !== input.to) {
    history.push({ at: now, from, to: input.to, action: input.action, note: input.note })
  }
  const updated: Question = {
    ...cur,
    originalAnswer: cur.originalAnswer ?? from,
    correctAnswer: input.to,
    answerHistory: history,
    verificationStatus: input.verificationStatus ?? cur.verificationStatus,
    updatedAt: now,
  }
  await db.questions.put(updated)
  return updated
}

export async function deleteQuestion(id: string): Promise<void> {
  await db.transaction('rw', db.questions, db.wrongQuestions, db.answerHistory, async () => {
    await db.wrongQuestions.where('questionId').equals(id).delete()
    await db.answerHistory.where('questionId').equals(id).delete()
    await db.questions.delete(id)
  })
}

/** 同一课程内按题干（去空白）判重 */
export async function findDuplicateQuestion(courseId: string, content: string, excludeId?: string): Promise<Question | undefined> {
  const key = content.replace(/\s+/g, '').toLowerCase()
  const list = await db.questions.where('courseId').equals(courseId).toArray()
  return list.find((q) => q.id !== excludeId && q.content.replace(/\s+/g, '').toLowerCase() === key)
}

// ---------------- 刷题轮次 / 判分 / 错题 ----------------

export const ROUND_SIZE = 50

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * 开始一轮刷题：只从当前课程题库抽题。
 * - normal：随机抽 50 题（不足 50 则全部），无重复；
 * - wrong：只从该课程未掌握的错题中随机抽 50 题（不足则全部）。
 */
/** v1.4.2：题库固定顺序（按录入时间、再按 id）——顺序刷题用，不再随机打乱 */
export function compareQuestionOrder(a: { createdAt: number; id: string }, b: { createdAt: number; id: string }): number {
  const d = (a.createdAt ?? 0) - (b.createdAt ?? 0)
  if (d !== 0) return d
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * v1.4.2：按科目顺序刷题（不再随机抽题）。
 *  - 普通刷题：按题库顺序（录入时间 → id）出题；先出这门课「还没做过」的题，没做过的出完了再按原顺序接着出做过的题（一轮接着一轮覆盖全题库）。
 *  - 错题复习：只出本课待复习错题，同样按题库顺序。
 *  - 永远只从传入的 courseId（这一门科目）里出题，不混其它科目。
 */
export async function startRound(courseId: string, mode: 'normal' | 'wrong' = 'normal'): Promise<{ round: Round; poolSize: number }> {
  const all = (await db.questions.where('courseId').equals(courseId).toArray()).filter((q) => !isBlockedQuality(q.qualityStatus) && !(q.qualityStatus ? false : looksStructurallyBroken(q)))
  let pool: Question[]
  if (mode === 'wrong') {
    const wrongs = await db.wrongQuestions.where('courseId').equals(courseId).filter((w) => !w.mastered).toArray()
    const ids = new Set(wrongs.map((w) => w.questionId))
    pool = all.filter((q) => ids.has(q.id)).sort(compareQuestionOrder)
  } else {
    const ordered = [...all].sort(compareQuestionOrder)
    // 已经做过的题（任意轮次/考试/挑战的作答都算）排到后面：本轮先把没做过的题按顺序刷完
    const answered = new Set((await db.answerHistory.where('courseId').equals(courseId).toArray()).map((a) => a.questionId))
    pool = [...ordered.filter((q) => !answered.has(q.id)), ...ordered.filter((q) => answered.has(q.id))]
  }
  // v1.6.0：正常刷题/错题复习 = 这门课的全部题（不再每轮切 50 题）；50 题只留给模拟考试与知识点专项
  const picked = pool
  const round: Round = {
    id: newId('round'),
    courseId,
    mode,
    questionIds: picked.map((q) => q.id),
    status: 'in_progress',
    startedAt: Date.now(),
    resumable: true,
  }
  await db.rounds.add(round)
  return { round, poolSize: pool.length }
}

/**
 * 按知识点开始一轮刷题（只从当前课程该知识点的题里随机抽 50 题）。
 * 知识点归类规则与 WeakAnalysisPage.inferKnowledgePoint 保持一致。
 */
export async function startKnowledgePointRound(
  courseId: string,
  knowledgePoint: string,
  classify: (q: Question) => string,
): Promise<{ round: Round; poolSize: number }> {
  const all = (await db.questions.where('courseId').equals(courseId).toArray()).filter((q) => !isBlockedQuality(q.qualityStatus) && !(q.qualityStatus ? false : looksStructurallyBroken(q)))
  const pool = all.filter((q) => classify(q) === knowledgePoint)
  const picked = shuffle(pool).slice(0, ROUND_SIZE)
  const round: Round = {
    id: newId('round'),
    courseId,
    mode: 'normal',
    questionIds: picked.map((q) => q.id),
    status: 'in_progress',
    startedAt: Date.now(),
  }
  await db.rounds.add(round)
  return { round, poolSize: pool.length }
}

export type JudgeResult = 'correct' | 'wrong' | 'pending'

/**
 * v1.4.3：错题「连续答对 5 次才移出待复习」。
 *  - 答对：correctStreak + 1（历史没有该字段的按 0 算，若是「刚被收进错题本」的题则 1），累计 correctCount + 1；达到 WRONG_MASTERED_STREAK 才把 mastered 置 true
 *  - 答错：correctStreak 归零，mastered 置 false，errorCount + 1
 * 返回更新后的错题记录（没有错题记录则返回 null）。
 */
export async function applyWrongAnswerResult(
  existing: WrongQuestion | undefined,
  opts: { isCorrect: boolean; userAnswer?: string; correctAnswer?: string; at: number },
): Promise<WrongQuestion | null> {
  if (!existing) return null
  const now = opts.at
  if (opts.isCorrect) {
    const streak = (existing.correctStreak ?? 0) + 1
    const next: WrongQuestion = {
      ...existing,
      correctStreak: streak,
      correctCount: (existing.correctCount ?? 0) + 1,
      mastered: streak >= WRONG_MASTERED_STREAK ? true : existing.mastered,
      ...(opts.userAnswer !== undefined ? { userAnswer: opts.userAnswer } : {}),
      ...(opts.correctAnswer !== undefined ? { correctAnswer: opts.correctAnswer } : {}),
      updatedAt: now,
    }
    await db.wrongQuestions.put(next)
    return next
  }
  const next: WrongQuestion = {
    ...existing,
    correctStreak: 0,
    ...(opts.userAnswer !== undefined ? { userAnswer: opts.userAnswer } : {}),
    ...(opts.correctAnswer !== undefined ? { correctAnswer: opts.correctAnswer } : {}),
    errorCount: existing.errorCount + 1,
    mastered: false,
    updatedAt: now,
  }
  await db.wrongQuestions.put(next)
  return next
}

/**
 * 提交一道题的答案：判分 + 写入答题历史 + 自动维护错题本。
 * 答案待核实的题目不判分（pending），并且不计入错题。
 */
export async function submitAnswer(input: {
  roundId?: string
  courseId: string
  questionId: string
  userAnswer: string
  /** 简答/填空题的自评结果（题目没有自动判分依据） */
  selfGrade?: 'correct' | 'wrong'
}): Promise<{ result: JudgeResult; correctAnswer: string; wrongCount: number; already?: boolean }> {
  const q = await db.questions.get(input.questionId)
  if (!q || q.courseId !== input.courseId) throw new NotFoundError('题目不存在或不属于当前课程')
  // 同一轮内同一题只记一次（来回翻页后再次提交，返回已有结果）
  if (input.roundId) {
    const prev = await db.answerHistory.where('roundId').equals(input.roundId).filter((a) => a.questionId === input.questionId).first()
    if (prev) {
      const w = await db.wrongQuestions.where('[courseId+questionId]').equals([input.courseId, input.questionId]).first()
      return {
        result: prev.pending ? 'pending' : prev.isCorrect ? 'correct' : 'wrong',
        correctAnswer: prev.correctAnswer,
        wrongCount: w?.errorCount ?? 0,
        already: true,
      }
    }
  }
  const pending = q.verificationStatus === 'unverified' || !q.correctAnswer.trim() || q.qualityStatus === 'pending-verify'
  const now = Date.now()
  const ua = input.userAnswer.trim()
  const ca = q.correctAnswer.trim()
  const selfGraded = q.type === 'short' || q.type === 'fill'
  const userNorm = q.type === 'judge' ? normalizeJudge(ua) : q.type === 'single' || q.type === 'multiple' ? normalizeMulti(ua) : ua
  const corrNorm = q.type === 'judge' ? normalizeJudge(ca) : q.type === 'single' || q.type === 'multiple' ? normalizeMulti(ca) : ca
  // 简答/填空：参考答案只用于对照，由用户自评对错；其余题型自动判分
  const isCorrect = !pending && (selfGraded && input.selfGrade ? input.selfGrade === 'correct' : userNorm === corrNorm)
  const result: JudgeResult = pending ? 'pending' : isCorrect ? 'correct' : 'wrong'

  let wrongCount = 0
  await db.transaction('rw', db.answerHistory, db.wrongQuestions, async () => {
    await db.answerHistory.add({
      id: newId('ans'),
      courseId: input.courseId,
      questionId: input.questionId,
      roundId: input.roundId,
      userAnswer: ua,
      correctAnswer: ca,
      isCorrect,
      pending,
      answeredAt: now,
    })
    const existing = await db.wrongQuestions
      .where('[courseId+questionId]')
      .equals([input.courseId, input.questionId])
      .first()
    if (!pending) {
      if (isCorrect) {
        // v1.4.3：错题要连续答对 5 次才移出待复习（之前是答对 1 次就 mastered）
        if (existing) {
          const updated = await applyWrongAnswerResult(existing, { isCorrect: true, userAnswer: ua, correctAnswer: ca, at: now })
          wrongCount = updated?.errorCount ?? existing.errorCount
        }
      } else {
        if (existing) {
          const updated = await applyWrongAnswerResult(existing, { isCorrect: false, userAnswer: ua, correctAnswer: ca, at: now })
          wrongCount = updated?.errorCount ?? existing.errorCount + 1
        } else {
          wrongCount = 1
          await db.wrongQuestions.add({
            id: newId('wrong'),
            courseId: input.courseId,
            questionId: input.questionId,
            userAnswer: ua,
            correctAnswer: ca,
            errorCount: 1,
            correctStreak: 0,
            correctCount: 0,
            mastered: false,
            createdAt: now,
            updatedAt: now,
          })
        }
      }
    }
  })
  // 有效答题奖励结算（已判分才算；待核实/未作答不触发；奖励出错不影响答题本身）
  // 注意：同一题同一天重复作答只会算一次（rewardOnAnswer 内按 questionId 去重），不会刷分
  if (!pending) {
    try {
      const { rewardOnAnswer } = await import('./reward')
      await rewardOnAnswer(input.courseId, input.questionId)
    } catch {
      /* 奖励系统异常（例如系统时间被调早）不阻塞正常刷题 */
    }
  }
  return { result, correctAnswer: ca, wrongCount }
}

function normalizeJudge(s: string): string {
  const t = s.trim()
  if (['对', '正确', '√', '✓', 'T', 'true', '是'].includes(t)) return '对'
  if (['错', '错误', '×', '✗', 'F', 'false', '否'].includes(t)) return '错'
  return t
}

function normalizeMulti(s: string): string {
  return Array.from(new Set((s.toUpperCase().match(/[A-H]/g) ?? []))).sort().join('')
}

/** 完成一轮：把轮次标记为 finished，并返回本轮统计（由真实答题记录计算） */
/** v1.6.0：取这门课「进行中」的可恢复轮次（按科目顺序刷题 / 错题复习）；没有则 null */
export async function getResumableRound(courseId: string, mode: RoundMode): Promise<Round | null> {
  const all = await db.rounds.where('courseId').equals(courseId).toArray()
  const open = all.filter((r) => r.status === 'in_progress' && r.resumable && r.mode === mode)
  if (open.length === 0) return null
  open.sort((a, b) => b.startedAt - a.startedAt)
  return open[0]
}

/** v1.6.0：放弃某个进行中的轮次（重新开始前用） */
export async function abandonRound(roundId: string): Promise<void> {
  const r = await db.rounds.get(roundId)
  if (!r) return
  await db.rounds.put({ ...r, status: 'finished', finishedAt: Date.now() })
}

/** v1.6.0：轮次里第一道还没作答的题的下标（都答完则 0） */
export async function firstUnansweredIndex(round: Round): Promise<number> {
  const hist = await db.answerHistory.where('roundId').equals(round.id).toArray()
  const done = new Set(hist.map((a) => a.questionId))
  const i = round.questionIds.findIndex((id) => !done.has(id))
  return i < 0 ? 0 : i
}

export async function finishRound(roundId: string): Promise<void> {
  const r = await db.rounds.get(roundId)
  if (!r) return
  await db.rounds.put({ ...r, status: 'finished', finishedAt: Date.now() })
}

// ---------------- 错题收藏 / 重测已掌握 ----------------

/** 收藏 / 取消收藏重点错题 */
export async function toggleWrongStar(id: string): Promise<WrongQuestion> {
  const cur = await db.wrongQuestions.get(id)
  if (!cur) throw new NotFoundError('错题不存在')
  const updated = { ...cur, starred: !cur.starred, updatedAt: Date.now() }
  await db.wrongQuestions.put(updated)
  return updated
}

/** 重新测试已经掌握的错题：把 mastered 置回 false，使其重新进入错题模式 */
export async function reopenWrongQuestion(id: string): Promise<void> {
  const cur = await db.wrongQuestions.get(id)
  if (!cur) throw new NotFoundError('错题不存在')
  // v1.4.3：重新测试从头开始计连续答对
  await db.wrongQuestions.put({ ...cur, mastered: false, correctStreak: 0, updatedAt: Date.now() })
}

/** 一道题的历史答题情况（时间倒序） */
export async function getQuestionAnswerHistory(courseId: string, questionId: string): Promise<AnswerHistory[]> {
  const list = await db.answerHistory.where('[courseId+questionId]').equals([courseId, questionId]).toArray()
  return list.sort((a, b) => b.answeredAt - a.answeredAt)
}

// ---------------- 模拟考试 ----------------

export interface ExamConfig {
  courseId: string
  durationMinutes?: number
  questionCount?: number
}

/**
 * 开始一场模拟考试：只从当前课程随机抽题（默认 50 题，不足则全部）。
 * 交卷前不判分，作答草稿保存在 exam 上。
 */
export async function startExam(cfg: ExamConfig): Promise<{ exam: Exam; poolSize: number }> {
  const { courseId } = cfg
  const durationMinutes = Math.max(1, Math.round(cfg.durationMinutes ?? 60))
  const count = Math.max(1, Math.min(200, Math.round(cfg.questionCount ?? ROUND_SIZE)))
  const pool = (await db.questions.where('courseId').equals(courseId).toArray()).filter((q) => !isBlockedQuality(q.qualityStatus) && !(q.qualityStatus ? false : looksStructurallyBroken(q)))
  const picked = shuffle(pool).slice(0, count)
  const now = Date.now()
  const exam: Exam = {
    id: newId('exam'),
    courseId,
    title: `模拟考试 ${new Date(now).toLocaleString('zh-CN')}`,
    durationMinutes,
    questionIds: picked.map((q) => q.id),
    status: 'in_progress',
    startedAt: now,
    answers: {},
  }
  await db.exams.add(exam)
  return { exam, poolSize: pool.length }
}

export async function saveExamAnswers(examId: string, answers: Record<string, { answer: string; flagged?: boolean }>): Promise<void> {
  const cur = await db.exams.get(examId)
  if (!cur || cur.status !== 'in_progress') return
  await db.exams.put({ ...cur, answers })
}

export async function getExam(examId: string): Promise<Exam | undefined> {
  return db.exams.get(examId)
}

export async function listExams(courseId?: string, limit = 50): Promise<Exam[]> {
  const all = courseId
    ? await db.exams.where('courseId').equals(courseId).toArray()
    : await db.exams.toArray()
  return all.sort((a, b) => b.startedAt - a.startedAt).slice(0, limit)
}

export interface ExamSubmitSummary {
  total: number
  answered: number
  correct: number
  wrong: number
  pending: number
  /** 需要人工自评的题数（简答/填空，有答案但未自评） */
  selfAssess: number
  rate: number
  elapsedMs: number
}

function judgeOf(q: Question, userAnswer: string): { correctAnswer: string; status: ExamResultItem['status']; pending: boolean } {
  const ca = q.correctAnswer.trim()
  const pending = q.verificationStatus === 'unverified' || !ca || isTextType(q) || q.qualityStatus === 'pending-verify'
  const ua = userAnswer.trim()
  if (q.type === 'judge') {
    return { correctAnswer: ca, status: pending ? 'pending' : normalizeJudge(ua) === normalizeJudge(ca) ? 'correct' : 'wrong', pending }
  }
  if (q.type === 'single' || q.type === 'multiple') {
    return { correctAnswer: ca, status: pending ? 'pending' : normalizeMulti(ua) === normalizeMulti(ca) ? 'correct' : 'wrong', pending }
  }
  return { correctAnswer: ca, status: 'pending', pending }
}

function isTextType(q: Question): boolean {
  return q.type === 'short' || q.type === 'fill'
}

/**
 * 交卷：统一判分 + 写入答题历史 + 维护错题本 + 保存考试结果。
 * 规则：
 * - 单选/多选/判断：与标准答案比对自动判分；答案待核实 → pending 不判分
 * - 简答/填空：参考答案有且未标待核实 → 交卷后为 pending（等待人工自评）；之后用 selfGradeExam 自评
 * - 未作答的题：记为错误（但不写入错题本？按常规考试，未作答算错并计入错题）
 */
export async function submitExam(examId: string, opts: { autoSubmit?: boolean } = {}): Promise<ExamSubmitSummary> {
  const exam = await db.exams.get(examId)
  if (!exam) throw new NotFoundError('考试不存在')
  if (exam.status === 'finished' && exam.results) {
    return summarizeExamResults(exam.results, exam.elapsedMs ?? 0)
  }
  const now = Date.now()
  const questions = await db.questions.bulkGet(exam.questionIds)
  const results: ExamResultItem[] = []
  for (let i = 0; i < exam.questionIds.length; i++) {
    const qid = exam.questionIds[i]
    const q = questions[i]
    const saved = exam.answers?.[qid]
    const ua = (saved?.answer ?? '').trim()
    if (!q) {
      results.push({ questionId: qid, answer: ua, correctAnswer: '', status: 'pending', selfGrade: null })
      continue
    }
    if (!ua) {
      // 未作答：计为答错（简答/填空没写也算未答 → 记错）
      results.push({ questionId: qid, answer: '', correctAnswer: q.correctAnswer, status: 'wrong' })
      continue
    }
    const j = judgeOf(q, ua)
    results.push({
      questionId: qid, answer: ua, correctAnswer: j.correctAnswer, status: j.status,
      selfGrade: isTextType(q) && q.verificationStatus !== 'unverified' && q.correctAnswer.trim() ? null : undefined,
    } as ExamResultItem)
  }

  const elapsedMs = Math.max(0, (opts.autoSubmit ? Math.min(now, exam.startedAt + exam.durationMinutes * 60000) : now) - exam.startedAt)

  await db.transaction('rw', db.exams, db.answerHistory, db.wrongQuestions, async () => {
    const cur = await db.exams.get(examId)
    if (!cur || cur.status === 'finished') return
    const updated: Exam = {
      ...cur,
      status: 'finished',
      finishedAt: opts.autoSubmit ? exam.startedAt + exam.durationMinutes * 60000 : now,
      elapsedMs,
      results,
    }
    await db.exams.put(updated)

    for (const r of results) {
      const q = questions[exam.questionIds.indexOf(r.questionId)]
      if (!q) continue
      if (r.status === 'pending') continue // 未判分不写错题本
      const isCorrect = r.status === 'correct'
      const ca = r.correctAnswer
      await db.answerHistory.add({
        id: newId('ans'),
        courseId: exam.courseId,
        questionId: r.questionId,
        examId,
        userAnswer: r.answer,
        correctAnswer: ca,
        isCorrect,
        answeredAt: now,
      })
      const existing = await db.wrongQuestions.where('[courseId+questionId]').equals([exam.courseId, r.questionId]).first()
      if (isCorrect) {
        // v1.4.3：考试答对也按「连续答对 5 次」规则累计（不再一次就 mastered）
        if (existing) await applyWrongAnswerResult(existing, { isCorrect: true, userAnswer: r.answer, correctAnswer: ca, at: now })
      } else {
        if (existing) {
          await applyWrongAnswerResult(existing, { isCorrect: false, userAnswer: r.answer, correctAnswer: ca, at: now })
        } else {
          await db.wrongQuestions.add({
            id: newId('wrong'), courseId: exam.courseId, questionId: r.questionId,
            userAnswer: r.answer, correctAnswer: ca, errorCount: 1, correctStreak: 0, correctCount: 0, mastered: false, createdAt: now, updatedAt: now,
          })
        }
      }
    }
  })
  // 模拟考试交卷奖励结算（判分过的题计入当日/累计答题，解锁「首次完成一次模拟考试」）
  try {
    const { rewardOnExamFinished } = await import('./reward')
    const judgedIds = results.filter((r) => r.status !== 'pending').map((r) => r.questionId)
    await rewardOnExamFinished(judgedIds, now)
  } catch {
    /* 奖励系统异常不影响考试结果 */
  }
  return summarizeExamResults(results, elapsedMs)
}

function summarizeExamResults(results: ExamResultItem[], elapsedMs: number): ExamSubmitSummary {
  const correct = results.filter((r) => r.status === 'correct').length
  const wrong = results.filter((r) => r.status === 'wrong').length
  const pending = results.filter((r) => r.status === 'pending').length
  const judged = correct + wrong
  const total = results.length
  const rate = judged ? Math.round((correct / judged) * 100) : 0
  return {
    total,
    answered: results.filter((r) => r.answer.trim()).length,
    correct, wrong, pending,
    selfAssess: results.filter((r) => r.selfGrade === null).length,
    rate,
    elapsedMs,
  }
}

/**
 * 考试后对简答/填空题人工自评：更新 exam.results 中的 selfGrade，并补写答题历史/错题本。
 */
export async function gradeExamText(examId: string, questionId: string, grade: 'correct' | 'wrong'): Promise<void> {
  const exam = await db.exams.get(examId)
  if (!exam || !exam.results) throw new NotFoundError('考试不存在')
  const idx = exam.results.findIndex((r) => r.questionId === questionId)
  if (idx < 0) return
  const r = exam.results[idx]
  if (r.selfGrade !== null) return // 只有等待自评的简答/填空题可以自评
  const q = await db.questions.get(questionId)
  const now = Date.now()
  const results = exam.results.slice()
  results[idx] = { ...r, selfGrade: grade, status: grade === 'correct' ? 'correct' : 'wrong' }
  await db.exams.put({ ...exam, results })
  if (q) {
    await db.answerHistory.add({
      id: newId('ans'),
      courseId: exam.courseId,
      questionId,
      examId,
      userAnswer: r.answer,
      correctAnswer: q.correctAnswer,
      isCorrect: grade === 'correct',
      answeredAt: now,
    })
    const existing = await db.wrongQuestions.where('[courseId+questionId]').equals([exam.courseId, questionId]).first()
    if (grade === 'correct') {
      if (existing) await applyWrongAnswerResult(existing, { isCorrect: true, userAnswer: r.answer, correctAnswer: q.correctAnswer, at: now })
    } else if (existing) {
      await applyWrongAnswerResult(existing, { isCorrect: false, userAnswer: r.answer, correctAnswer: q.correctAnswer, at: now })
    } else {
      await db.wrongQuestions.add({
        id: newId('wrong'), courseId: exam.courseId, questionId,
        userAnswer: r.answer, correctAnswer: q.correctAnswer, errorCount: 1, correctStreak: 0, correctCount: 0, mastered: false, createdAt: now, updatedAt: now,
      })
    }
    try {
      const { rewardOnAnswer } = await import('./reward')
      await rewardOnAnswer(exam.courseId, questionId, { now, wrongBookRedo: true })
    } catch {
      /* 奖励系统异常不影响考试自评 */
    }
  }
}

/** 删除一场模拟考试记录（仅删考试本身，不动答题历史与错题） */
export async function deleteExam(examId: string): Promise<void> {
  await db.exams.delete(examId)
}

// ---------------- 答案核查记录 / 平台答案 ----------------

export async function saveVerificationRecord(rec: VerificationRecord): Promise<void> {
  await db.verifications.add(rec)
}

export async function latestVerification(questionId: string): Promise<VerificationRecord | undefined> {
  const list = await db.verifications.where('questionId').equals(questionId).toArray()
  if (!list.length) return undefined
  return list.sort((a, b) => b.checkedAt - a.checkedAt)[0]
}

export async function listVerifications(courseId: string): Promise<VerificationRecord[]> {
  const list = await db.verifications.where('courseId').equals(courseId).toArray()
  return list.sort((a, b) => b.checkedAt - a.checkedAt)
}

export async function deleteVerification(id: string): Promise<void> {
  await db.verifications.delete(id)
}

/**
 * 采用核查答案（仅当用户明确确认后才调用）：写入题目答案与核查状态，并记录修改历史与原答案。
 */
export async function adoptVerification(rec: VerificationRecord, confirm: true): Promise<Question> {
  if (!confirm) throw new Error('需要明确确认才能采用核查答案')
  const q = await db.questions.get(rec.questionId)
  if (!q) throw new NotFoundError('题目不存在')
  const status = rec.verdict === 'official' ? 'verified-official' : rec.verdict === 'cross' ? 'cross-checked' : rec.verdict === 'single' ? 'single-source' : q.verificationStatus
  const updated = await changeAnswer(q.id, { to: rec.suggestedAnswer, action: 'adopt-check', note: rec.summary.slice(0, 200), verificationStatus: status })
  await db.verifications.put({ ...rec, adopted: true, adoptedAt: Date.now() })
  return updated
}

/**
 * 保存平台公布的答案/考试反馈截图（最高优先级来源）：保存记录并立即作为题目的标准答案。
 * 调用方必须由用户明确确认（界面按钮「这是平台公布的答案，采用」）。
 */
export async function savePlatformAnswer(input: {
  questionId: string
  courseId: string
  answer: string
  note: string
  imageDataUrl?: string
}): Promise<PlatformAnswerRecord> {
  const q = await db.questions.get(input.questionId)
  if (!q) throw new NotFoundError('题目不存在')
  if (q.courseId !== input.courseId) throw new NotFoundError('题目不属于当前课程')
  const now = Date.now()
  const rec: PlatformAnswerRecord = {
    id: newId('plat'),
    questionId: input.questionId,
    courseId: input.courseId,
    answer: input.answer.trim(),
    note: input.note.trim(),
    imageDataUrl: input.imageDataUrl,
    addedAt: now,
  }
  await db.platformAnswers.add(rec)
  const updated = await changeAnswer(q.id, {
    to: rec.answer,
    action: 'adopt-platform',
    note: input.note ? `平台答案：${input.note.slice(0, 100)}` : '平台公布的答案',
    verificationStatus: 'platform-confirmed',
  })
  await db.verifications.add({
    id: newId('vr'), questionId: q.id, courseId: q.courseId, checkedAt: now,
    verdict: 'official', originalAnswer: q.correctAnswer, suggestedAnswer: rec.answer,
    summary: `采用平台公布答案${input.note ? '：' + input.note.slice(0, 60) : ''}（最高优先级）`,
    sources: [{ title: '平台公布答案 / 考试反馈' + (input.note ? `：${input.note}` : ''), url: '', kind: 'official', answer: rec.answer, snippet: input.note }],
    mode: 'single', adopted: true, adoptedAt: now,
  })
  void updated
  return rec
}

export async function listPlatformAnswers(questionId: string): Promise<PlatformAnswerRecord[]> {
  const list = await db.platformAnswers.where('questionId').equals(questionId).toArray()
  return list.sort((a, b) => b.addedAt - a.addedAt)
}

/** 清理课程级联后遗留的孤儿数据（防御性维护） */
export async function pruneOrphans(): Promise<void> {
  const tables = [db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, db.exams, db.verifications, db.platformAnswers]
  await (db.transaction as any)('rw', tables, async () => {
    const ids = new Set((await db.courses.toArray()).map((c) => c.id))
    for (const q of await db.questions.toArray()) if (!ids.has(q.courseId)) await db.questions.delete(q.id)
    for (const w of await db.wrongQuestions.toArray()) if (!ids.has(w.courseId)) await db.wrongQuestions.delete(w.id)
    for (const a of await db.answerHistory.toArray()) if (!ids.has(a.courseId)) await db.answerHistory.delete(a.id)
    for (const r of await db.rounds.toArray()) if (!ids.has(r.courseId)) await db.rounds.delete(r.id)
    for (const e of await db.exams.toArray()) if (!ids.has(e.courseId)) await db.exams.delete(e.id)
  })
}

// ---------------- 备份 / 恢复 ----------------

export interface BackupFile {
  format: 'guangkai-assistant-backup'
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7
  exportedAt: number
  courses: Course[]
  questions: Question[]
  wrongQuestions: WrongQuestion[]
  answerHistory: AnswerHistory[]
  rounds?: Round[]
  exams?: Exam[]
  verifications?: VerificationRecord[]
  platformAnswers?: PlatformAnswerRecord[]
  rewardDays?: RewardDay[]
  rewardLedger?: RewardLedgerEntry[]
  rewardAchievements?: AchievementRecord[]
  /** v5：冒险乐园数据 */
  pets?: PetState[]
  chests?: ChestRecord[]
  challenges?: DailyChallenge[]
  mapProgress?: MapProgressRecord[]
  adventureMeta?: { key: string; value: unknown }[]
  /** v6：题库质量管理数据 */
  questionEdits?: QuestionEdit[]
  userFeedback?: UserFeedback[]
  lookups?: LookupRecord[]
  qualityMeta?: { key: string; value: unknown }[]
  /** v7 应用数据：个人资料/收藏/最近访问/消息中心 */
  appMeta?: { key: string; value: unknown }[]
}

export async function exportAll(): Promise<BackupFile> {
  const [courses, questions, wrongQuestions, answerHistory, rounds, exams, verifications, platformAnswers, rewardDays, rewardLedger, rewardAchievements, pets, chests, challenges, mapProgress, adventureMeta, questionEdits, userFeedback, lookups, qualityMeta, appMeta] = await Promise.all([
    db.courses.toArray(),
    db.questions.toArray(),
    db.wrongQuestions.toArray(),
    db.answerHistory.toArray(),
    db.rounds.toArray(),
    db.exams.toArray(),
    db.verifications.toArray(),
    db.platformAnswers.toArray(),
    db.rewardDays.toArray(),
    db.rewardLedger.toArray(),
    db.rewardAchievements.toArray(),
    db.pets.toArray(),
    db.chests.toArray(),
    db.challenges.toArray(),
    db.mapProgress.toArray(),
    db.adventureMeta.toArray(),
    db.questionEdits.toArray(),
    db.userFeedback.toArray(),
    db.lookups.toArray(),
    db.qualityMeta.toArray(),
    db.appMeta.toArray(),
  ])
  return {
    format: 'guangkai-assistant-backup',
    version: 7,
    exportedAt: Date.now(),
    courses,
    questions,
    wrongQuestions,
    answerHistory,
    rounds,
    exams,
    verifications,
    platformAnswers,
    rewardDays,
    rewardLedger,
    rewardAchievements,
    pets,
    chests,
    challenges,
    mapProgress,
    adventureMeta,
    questionEdits,
    userFeedback,
    lookups,
    qualityMeta,
    appMeta,
  }
}

export type MapProgressRecord = {
  id: string
  courseId: string
  levelKey: string
  kind: string
  clearedIds: string[]
  completed: boolean
  completedAt?: number
}

export class InvalidBackupError extends Error {
  constructor(msg: string) {
    super(msg)
    this.name = 'InvalidBackupError'
  }
}

const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 严格校验备份文件结构；任何字段不合法都抛错，避免脏数据写进数据库 */
export function validateBackup(raw: unknown): BackupFile {
  if (!isObj(raw)) throw new InvalidBackupError('文件内容不是对象')
  if (raw.format !== 'guangkai-assistant-backup') throw new InvalidBackupError('不是本应用的备份文件（format 不匹配）')
  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3 && raw.version !== 4 && raw.version !== 5 && raw.version !== 6 && raw.version !== 7) throw new InvalidBackupError('不支持的备份版本')
  const arr = (key: string, optional = false): unknown[] => {
    const v = raw[key]
    if (v === undefined && optional) return []
    if (!Array.isArray(v)) throw new InvalidBackupError(`缺少或非法的 ${key} 字段`)
    return v as unknown[]
  }
  const courses = arr('courses')
  const questions = arr('questions')
  const wrongQuestions = arr('wrongQuestions')
  const answerHistory = arr('answerHistory')
  const rounds = arr('rounds', true)
  const exams = arr('exams', true)
  const verifications = arr('verifications', true)
  const platformAnswers = arr('platformAnswers', true)
  const rewardDays = arr('rewardDays', true)
  const rewardLedger = arr('rewardLedger', true)
  const rewardAchievements = arr('rewardAchievements', true)
  const pets = arr('pets', true)
  const chests = arr('chests', true)
  const challenges = arr('challenges', true)
  const mapProgress = arr('mapProgress', true)
  const adventureMeta = arr('adventureMeta', true)
  const questionEdits = arr('questionEdits', true)
  const userFeedback = arr('userFeedback', true)
  const lookups = arr('lookups', true)
  const qualityMeta = arr('qualityMeta', true)
  const appMeta = arr('appMeta', true)
  const courseIds = new Set<string>()
  courses.forEach((c, i) => {
    if (!isObj(c) || !isStr(c.id) || !isStr(c.name) || !c.name.trim() || !isStr(c.description) || !isNum(c.createdAt) || !isNum(c.updatedAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条课程数据不合法`)
    }
    if (courseIds.has(c.id)) throw new InvalidBackupError(`课程 id 重复：${c.id}`)
    courseIds.add(c.id)
  })

  // v5 冒险乐园数据校验（宽松但必须结构正确）
  pets.forEach((p, i) => {
    if (!isObj(p) || !isStr(p.id) || !isStr(p.name) || !isStr(p.species) || !isNum(p.exp) ||
      !Array.isArray(p.unlockedSkins) || !isStr(p.skin) || !isNum(p.interactions) || !isNum(p.createdAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条宠物数据不合法`)
    }
  })
  chests.forEach((c, i) => {
    if (!isObj(c) || !isStr(c.date) || !isNum(c.openedAt) || !isObj(c.reward) || !isStr((c.reward as any).type)) {
      throw new InvalidBackupError(`第 ${i + 1} 条宝箱记录不合法`)
    }
  })
  challenges.forEach((c, i) => {
    if (!isObj(c) || !isStr(c.date) || !Array.isArray(c.questionIds) || !Array.isArray(c.correctIds) || !Array.isArray(c.wrongIds) || !isNum(c.score)) {
      throw new InvalidBackupError(`第 ${i + 1} 条挑战记录不合法`)
    }
  })
  mapProgress.forEach((m, i) => {
    if (!isObj(m) || !isStr(m.id) || !isStr(m.courseId) || !isStr(m.levelKey) || !Array.isArray(m.clearedIds) || typeof m.completed !== 'boolean') {
      throw new InvalidBackupError(`第 ${i + 1} 条地图进度不合法`)
    }
    if (!courseIds.has(m.courseId)) throw new InvalidBackupError(`地图进度 ${m.id} 引用了不存在的课程 ${m.courseId}`)
  })
  adventureMeta.forEach((m, i) => {
    if (!isObj(m) || !isStr(m.key)) throw new InvalidBackupError(`第 ${i + 1} 条冒险元数据不合法`)
  })
  // v6 题库质量管理数据校验
  questionEdits.forEach((e, i) => {
    if (!isObj(e) || !isStr(e.id) || !isStr(e.questionId) || !isStr(e.courseId) || !isNum(e.at) || !isStr(e.reason) || !isObj(e.before) || !isObj(e.after)) {
      throw new InvalidBackupError(`第 ${i + 1} 条题目修改历史不合法`)
    }
    if (!courseIds.has(e.courseId)) throw new InvalidBackupError(`题目修改历史 ${e.id} 引用了不存在的课程 ${e.courseId}`)
  })
  userFeedback.forEach((f, i) => {
    if (!isObj(f) || !isStr(f.id) || !isStr(f.questionId) || !isStr(f.courseId) || !isStr(f.type) || !isStr(f.content) || !isNum(f.submittedAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条纠错反馈不合法`)
    }
    if (!courseIds.has(f.courseId)) throw new InvalidBackupError(`纠错反馈 ${f.id} 引用了不存在的课程 ${f.courseId}`)
  })
  lookups.forEach((l, i) => {
    if (!isObj(l) || !isStr(l.id) || !isStr(l.questionId) || !isStr(l.courseId) || !isNum(l.at) || !Array.isArray(l.sources) || !isObj(l.ai)) {
      throw new InvalidBackupError(`第 ${i + 1} 条搜题记录不合法`)
    }
    if (!courseIds.has(l.courseId)) throw new InvalidBackupError(`搜题记录 ${l.id} 引用了不存在的课程 ${l.courseId}`)
  })
  qualityMeta.forEach((m, i) => {
    if (!isObj(m) || !isStr(m.key)) throw new InvalidBackupError(`第 ${i + 1} 条质量元数据不合法`)
  })

  appMeta.forEach((m, i) => {
    if (!isObj(m) || !isStr(m.key)) throw new InvalidBackupError(`第 ${i + 1} 条应用元数据不合法`)
  })

  const qIds = new Set<string>()
  questions.forEach((q, i) => {
    if (
      !isObj(q) || !isStr(q.id) || !isStr(q.courseId) || !isStr(q.type) || !isStr(q.content) ||
      !Array.isArray(q.options) || !q.options.every(isStr) || !isStr(q.correctAnswer) ||
      !isStr(q.explanation) || !isStr(q.source) || !isStr(q.verificationStatus) ||
      !isNum(q.createdAt) || !isNum(q.updatedAt)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条题目数据不合法`)
    }
    if (!courseIds.has(q.courseId)) throw new InvalidBackupError(`题目 ${q.id} 引用了不存在的课程 ${q.courseId}`)
    if (qIds.has(q.id)) throw new InvalidBackupError(`题目 id 重复：${q.id}`)
    qIds.add(q.id)
  })

  wrongQuestions.forEach((w, i) => {
    if (
      !isObj(w) || !isStr(w.id) || !isStr(w.courseId) || !isStr(w.questionId) || !isStr(w.userAnswer) ||
      !isStr(w.correctAnswer) || !isNum(w.errorCount) || typeof w.mastered !== 'boolean' ||
      !isNum(w.createdAt) || !isNum(w.updatedAt)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条错题数据不合法`)
    }
    if (!courseIds.has(w.courseId)) throw new InvalidBackupError(`错题 ${w.id} 引用了不存在的课程`)
  })

  answerHistory.forEach((a, i) => {
    if (
      !isObj(a) || !isStr(a.id) || !isStr(a.courseId) || !isStr(a.questionId) || !isStr(a.userAnswer) ||
      !isStr(a.correctAnswer) || typeof a.isCorrect !== 'boolean' || !isNum(a.answeredAt)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条答题记录不合法`)
    }
    if (!courseIds.has(a.courseId)) throw new InvalidBackupError(`答题记录 ${a.id} 引用了不存在的课程`)
  })

  rounds.forEach((r, i) => {
    if (
      !isObj(r) || !isStr(r.id) || !isStr(r.courseId) || !Array.isArray(r.questionIds) || !r.questionIds.every(isStr) ||
      !isStr(r.status) || !isNum(r.startedAt)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条刷题轮次不合法`)
    }
    if (!courseIds.has(r.courseId)) throw new InvalidBackupError(`刷题轮次 ${r.id} 引用了不存在的课程`)
  })

  exams.forEach((e, i) => {
    if (
      !isObj(e) || !isStr(e.id) || !isStr(e.courseId) || !isStr(e.title) || !Array.isArray(e.questionIds) || !e.questionIds.every(isStr) ||
      !isNum(e.durationMinutes) || !isStr(e.status) || !isNum(e.startedAt) ||
      (e.elapsedMs !== undefined && !isNum(e.elapsedMs)) ||
      (e.results !== undefined && (!Array.isArray(e.results) || !e.results.every((r) => isObj(r) && isStr(r.questionId) && isStr(r.answer) && isStr(r.status))))
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条模拟考试记录不合法`)
    }
    if (!courseIds.has(e.courseId)) throw new InvalidBackupError(`模拟考试 ${e.id} 引用了不存在的课程`)
  })

  verifications.forEach((v, i) => {
    if (
      !isObj(v) || !isStr(v.id) || !isStr(v.questionId) || !isStr(v.courseId) || !isStr(v.verdict) ||
      !isNum(v.checkedAt) || !isStr(v.originalAnswer) || !isStr(v.suggestedAnswer) || !isStr(v.summary) ||
      !Array.isArray(v.sources)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条核查记录不合法`)
    }
  })

  platformAnswers.forEach((p, i) => {
    if (!isObj(p) || !isStr(p.id) || !isStr(p.questionId) || !isStr(p.courseId) || !isStr(p.answer) || !isNum(p.addedAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条平台答案记录不合法`)
    }
    if (!courseIds.has(p.courseId)) throw new InvalidBackupError(`平台答案 ${p.id} 引用了不存在的课程`)
  })

  rewardDays.forEach((d, i) => {
    if (
      !isObj(d) || !isStr(d.date) || !Array.isArray(d.answerIds) || !Array.isArray(d.reviewedIds) ||
      !isObj(d.claimed) || !Array.isArray(d.streakMilestones) || !isNum(d.earned) || !isNum(d.updatedAt) ||
      (d.checkedInAt !== undefined && !isNum(d.checkedInAt))
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条打卡记录不合法`)
    }
  })

  rewardLedger.forEach((e, i) => {
    if (
      !isObj(e) || !isStr(e.id) || !isStr(e.date) || !isNum(e.at) || !isStr(e.type) ||
      !isNum(e.delta) || !isStr(e.note) || !isNum(e.balanceAfter)
    ) {
      throw new InvalidBackupError(`第 ${i + 1} 条积分流水不合法`)
    }
  })

  rewardAchievements.forEach((a, i) => {
    if (!isObj(a) || !isStr(a.id) || !isStr(a.title) || !isNum(a.unlockedAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条成就记录不合法`)
    }
  })

  return raw as unknown as BackupFile
}

export interface ImportResult {
  addedCourses: number
  skippedCourses: number
  addedQuestions: number
  skippedQuestions: number
  addedWrongQuestions: number
  addedRounds: number
  addedAnswerHistory: number
  addedExams: number
  addedVerifications: number
  addedPlatformAnswers: number
  addedRewardDays: number
  addedRewardLedger: number
  addedRewardAchievements: number
  addedPets?: number
  addedChests?: number
  addedChallenges?: number
  addedMapProgress?: number
  addedAdventureMeta?: number
  addedQuestionEdits?: number
  addedUserFeedback?: number
  addedLookups?: number
  addedQualityMeta?: number
  addedAppMeta?: number
}

/**
 * 导入备份：先完整校验，再在单个事务里写入。
 * 事务失败会整体回滚，不会破坏原有数据库。
 * 重复导入规则：id 已存在或课程名已存在 → 跳过该课程（不覆盖现有数据）；题目按 id 去重。
 * overwrite=true 时，用备份中课程覆盖同名/同 id 课程（保留其题目 id 去重，不删除无关课程）。
 */
export async function importBackup(input: unknown, opts: { overwrite?: boolean } = {}): Promise<ImportResult> {
  const backup = validateBackup(input)
  // 前置校验：备份里的课程名自身不能重复
  const names = new Set<string>()
  for (const c of backup.courses) {
    const k = c.name.trim().toLowerCase()
    if (names.has(k)) throw new InvalidBackupError(`备份内存在重名课程：${c.name}`)
    names.add(k)
  }

  const result: ImportResult = { addedCourses: 0, skippedCourses: 0, addedQuestions: 0, skippedQuestions: 0, addedWrongQuestions: 0, addedRounds: 0, addedAnswerHistory: 0, addedExams: 0, addedVerifications: 0, addedPlatformAnswers: 0, addedRewardDays: 0, addedRewardLedger: 0, addedRewardAchievements: 0 }

  const ALL_TABLES = [db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, db.exams, db.verifications, db.platformAnswers, db.rewardDays, db.rewardLedger, db.rewardAchievements, db.pets, db.chests, db.challenges, db.mapProgress, db.adventureMeta, db.questionEdits, db.userFeedback, db.lookups, db.qualityMeta, db.appMeta, db.meta]
  await (db.transaction as any)('rw', ALL_TABLES, async () => {
    const existingCourses = await db.courses.toArray()
    const existingIds = new Set(existingCourses.map((c) => c.id))
    const existingNames = new Map(existingCourses.map((c) => [c.name.trim().toLowerCase(), c]))
    const existingQuestionIds = new Set((await db.questions.toArray()).map((q) => q.id))
    const existingWrongIds = new Set((await db.wrongQuestions.toArray()).map((w) => w.id))
    const existingHistoryIds = new Set((await db.answerHistory.toArray()).map((a) => a.id))
    const existingRoundIds = new Set((await db.rounds.toArray()).map((r) => r.id))
    const existingExamIds = new Set((await db.exams.toArray()).map((r) => r.id))
    const existingVerificationIds = new Set((await db.verifications.toArray()).map((r) => r.id))
    const existingPlatformIds = new Set((await db.platformAnswers.toArray()).map((r) => r.id))

    // 课程归属（v1.2.4 修复）：本地已存在的课程（id 相同，无论本次是否新增/覆盖）也算「本地可用」。
    // 原实现只把「本次新导入的课程」放进 activeCourseIds，导致「设备已有内置 10 门课 → 从备份/云端恢复」
    // 时错题、答题历史、轮次、考试、核查、平台答案被整体跳过。现在只按 id 去重，已存在记录一律不覆盖。
    const usableCourseIds = new Set<string>()
    for (const c of existingCourses) usableCourseIds.add(c.id)

    for (const c of backup.courses) {
      const nameKey = c.name.trim().toLowerCase()
      const sameName = existingNames.get(nameKey)
      if (existingIds.has(c.id) || sameName) {
        if (opts.overwrite && sameName && sameName.id === c.id) {
          await db.courses.put({ ...c, name: c.name.trim() })
          usableCourseIds.add(c.id)
          result.addedCourses += 1
        } else {
          result.skippedCourses += 1
        }
        continue
      }
      await db.courses.add({ ...c, name: c.name.trim() })
      usableCourseIds.add(c.id)
      existingIds.add(c.id)
      existingNames.set(nameKey, c)
      result.addedCourses += 1
    }

    for (const q of backup.questions) {
      if (!usableCourseIds.has(q.courseId) || existingQuestionIds.has(q.id)) {
        result.skippedQuestions += 1
        continue
      }
      await db.questions.add(q)
      existingQuestionIds.add(q.id)
      result.addedQuestions += 1
    }

    // 学习记录：课程本地存在（原有或新增）且记录 id 不存在才导入；已存在的本地记录一律保留。
    for (const w of backup.wrongQuestions) {
      if (!usableCourseIds.has(w.courseId) || existingWrongIds.has(w.id)) continue
      await db.wrongQuestions.add(w)
      existingWrongIds.add(w.id)
      result.addedWrongQuestions += 1
    }

    for (const r of backup.rounds ?? []) {
      if (!usableCourseIds.has(r.courseId) || existingRoundIds.has(r.id)) continue
      await db.rounds.add(r)
      existingRoundIds.add(r.id)
      result.addedRounds += 1
    }

    for (const a of backup.answerHistory) {
      if (!usableCourseIds.has(a.courseId) || existingHistoryIds.has(a.id)) continue
      await db.answerHistory.add(a)
      existingHistoryIds.add(a.id)
      result.addedAnswerHistory += 1
    }

    for (const e of backup.exams ?? []) {
      if (!usableCourseIds.has(e.courseId) || existingExamIds.has(e.id)) continue
      await db.exams.add(e)
      existingExamIds.add(e.id)
      result.addedExams += 1
    }

    for (const v of backup.verifications ?? []) {
      if (!usableCourseIds.has(v.courseId) || existingVerificationIds.has(v.id)) continue
      await db.verifications.add(v)
      existingVerificationIds.add(v.id)
      result.addedVerifications += 1
    }

    for (const p of backup.platformAnswers ?? []) {
      if (!usableCourseIds.has(p.courseId) || existingPlatformIds.has(p.id)) continue
      await db.platformAnswers.add(p)
      existingPlatformIds.add(p.id)
      result.addedPlatformAnswers += 1
    }

    // 奖励数据：打卡按本地日期去重（同一天已存在则跳过，避免重复发奖）；流水/成就按 id 去重
    const existingRewardDates = new Set((await db.rewardDays.toArray()).map((d) => d.date))
    for (const d of backup.rewardDays ?? []) {
      if (existingRewardDates.has(d.date)) continue
      await db.rewardDays.add(d)
      existingRewardDates.add(d.date)
      result.addedRewardDays += 1
    }    // v5 冒险乐园数据：按主键去重（已存在则跳过，不覆盖现有成长数据）
    for (const p of backup.pets ?? []) {
      if (await db.pets.get(p.id)) continue
      await db.pets.add(p)
      result.addedPets = (result.addedPets ?? 0) + 1
    }
    for (const c of backup.chests ?? []) {
      if (await db.chests.get(c.date)) continue
      await db.chests.add(c)
      result.addedChests = (result.addedChests ?? 0) + 1
    }
    for (const c of backup.challenges ?? []) {
      if (await db.challenges.get(c.date)) continue
      await db.challenges.add(c)
      result.addedChallenges = (result.addedChallenges ?? 0) + 1
    }
    for (const m of backup.mapProgress ?? []) {
      if (await db.mapProgress.get(m.id)) continue
      await db.mapProgress.add(m)
      result.addedMapProgress = (result.addedMapProgress ?? 0) + 1
    }
    for (const m of backup.adventureMeta ?? []) {
      if (await db.adventureMeta.get(m.key)) continue
      await db.adventureMeta.add(m)
      result.addedAdventureMeta = (result.addedAdventureMeta ?? 0) + 1
    }
    for (const e of backup.rewardLedger ?? []) {
      if (await db.rewardLedger.get(e.id)) continue
      await db.rewardLedger.add(e)
      result.addedRewardLedger += 1
    }
    for (const a of backup.rewardAchievements ?? []) {
      if (await db.rewardAchievements.get(a.id)) continue
      await db.rewardAchievements.add(a)
      result.addedRewardAchievements += 1
    }
    // 奖励防回拨时钟：取已存在的最大值，避免导入旧备份后时间回退
    const clockRec = await db.meta.get('reward-clock')
    const curFloor = (clockRec?.value as { floor?: number } | undefined)?.floor ?? 0
    const importedFloor = Math.max(0, ...(backup.rewardLedger ?? []).map((e) => e.at), ...(backup.rewardDays ?? []).map((d) => d.updatedAt))
    if (importedFloor > curFloor) await db.meta.put({ key: 'reward-clock', value: { floor: importedFloor } })
    // v6 题库质量数据：按 id/key 去重（已存在跳过，不覆盖当日人工记录）
    for (const e of backup.questionEdits ?? []) { if (await db.questionEdits.get(e.id)) continue; await db.questionEdits.add(e); result.addedQuestionEdits = (result.addedQuestionEdits ?? 0) + 1 }
    for (const f of backup.userFeedback ?? []) { if (await db.userFeedback.get(f.id)) continue; await db.userFeedback.add(f); result.addedUserFeedback = (result.addedUserFeedback ?? 0) + 1 }
    for (const l of backup.lookups ?? []) { if (await db.lookups.get(l.id)) continue; await db.lookups.add(l); result.addedLookups = (result.addedLookups ?? 0) + 1 }
    for (const m of backup.qualityMeta ?? []) { if (await db.qualityMeta.get(m.key)) continue; await db.qualityMeta.add(m); result.addedQualityMeta = (result.addedQualityMeta ?? 0) + 1 }
    for (const m of backup.appMeta ?? []) { if (await db.appMeta.get(m.key)) continue; await db.appMeta.add(m); result.addedAppMeta = (result.addedAppMeta ?? 0) + 1 }
  })

  return result
}

/** 清空全部本地数据（仅用于「我的」页人工确认重置） */
export async function clearAllData(): Promise<void> {
  const ALL_TABLES = [db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, db.exams, db.verifications, db.platformAnswers, db.rewardDays, db.rewardLedger, db.rewardAchievements, db.pets, db.chests, db.challenges, db.mapProgress, db.adventureMeta, db.questionEdits, db.userFeedback, db.lookups, db.qualityMeta, db.appMeta, db.meta]
  await (db.transaction as any)('rw', ALL_TABLES, async () => {
    await db.questions.clear()
    await db.wrongQuestions.clear()
    await db.answerHistory.clear()
    await db.rounds.clear()
    await db.exams.clear()
    await db.verifications.clear()
    await db.platformAnswers.clear()
    await db.rewardDays.clear()
    await db.rewardLedger.clear()
    await db.rewardAchievements.clear()
    await db.pets.clear()
    await db.chests.clear()
    await db.challenges.clear()
    await db.mapProgress.clear()
    await db.adventureMeta.clear()
    await db.questionEdits.clear()
    await db.userFeedback.clear()
    await db.lookups.clear()
    await db.qualityMeta.clear()
    await db.appMeta.clear()
    await db.meta.clear()
    await db.courses.clear()
  })
}
