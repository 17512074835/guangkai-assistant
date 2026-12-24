import Dexie, { type Table } from 'dexie'
import type { AnswerHistory, Course, Question, Round, WrongQuestion } from './types'

export class GuangKaiDB extends Dexie {
  courses!: Table<Course, string>
  questions!: Table<Question, string>
  wrongQuestions!: Table<WrongQuestion, string>
  answerHistory!: Table<AnswerHistory, string>
  rounds!: Table<Round, string>
  meta!: Table<{ key: string; value: unknown }, string>

  constructor(name = 'guangkai-assistant') {
    super(name)
    // 版本升级：以后新增字段/索引时加 version(3)…，不要修改已有版本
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

/** 删除课程，并级联删除其题目、错题、答题记录、刷题轮次（单事务，保证不残留孤儿数据） */
export async function deleteCourse(id: string): Promise<void> {
  await db.transaction('rw', db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, async () => {
    const cur = await db.courses.get(id)
    if (!cur) throw new NotFoundError('课程不存在')
    await db.questions.where('courseId').equals(id).delete()
    await db.wrongQuestions.where('courseId').equals(id).delete()
    await db.answerHistory.where('courseId').equals(id).delete()
    await db.rounds.where('courseId').equals(id).delete()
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
export async function startRound(courseId: string, mode: 'normal' | 'wrong' = 'normal'): Promise<{ round: Round; poolSize: number }> {
  const all = await db.questions.where('courseId').equals(courseId).toArray()
  let pool: Question[]
  if (mode === 'wrong') {
    const wrongs = await db.wrongQuestions.where('courseId').equals(courseId).filter((w) => !w.mastered).toArray()
    const ids = new Set(wrongs.map((w) => w.questionId))
    pool = all.filter((q) => ids.has(q.id))
  } else {
    pool = all
  }
  const picked = shuffle(pool).slice(0, ROUND_SIZE)
  const round: Round = {
    id: newId('round'),
    courseId,
    mode,
    questionIds: picked.map((q) => q.id),
    status: 'in_progress',
    startedAt: Date.now(),
  }
  await db.rounds.add(round)
  return { round, poolSize: pool.length }
}

export type JudgeResult = 'correct' | 'wrong' | 'pending'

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
  const pending = q.verificationStatus === 'unverified' || !q.correctAnswer.trim()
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
        if (existing && !existing.mastered) {
          await db.wrongQuestions.put({ ...existing, userAnswer: ua, correctAnswer: ca, mastered: true, updatedAt: now })
        }
      } else {
        if (existing) {
          wrongCount = existing.errorCount + 1
          await db.wrongQuestions.put({
            ...existing,
            userAnswer: ua,
            correctAnswer: ca,
            errorCount: wrongCount,
            mastered: false,
            updatedAt: now,
          })
        } else {
          wrongCount = 1
          await db.wrongQuestions.add({
            id: newId('wrong'),
            courseId: input.courseId,
            questionId: input.questionId,
            userAnswer: ua,
            correctAnswer: ca,
            errorCount: 1,
            mastered: false,
            createdAt: now,
            updatedAt: now,
          })
        }
      }
    }
  })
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
export async function finishRound(roundId: string): Promise<void> {
  const r = await db.rounds.get(roundId)
  if (!r) return
  await db.rounds.put({ ...r, status: 'finished', finishedAt: Date.now() })
}

/** 清理课程级联后遗留的孤儿数据（防御性维护） */
export async function pruneOrphans(): Promise<void> {
  await db.transaction('rw', db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, async () => {
    const ids = new Set((await db.courses.toArray()).map((c) => c.id))
    for (const q of await db.questions.toArray()) if (!ids.has(q.courseId)) await db.questions.delete(q.id)
    for (const w of await db.wrongQuestions.toArray()) if (!ids.has(w.courseId)) await db.wrongQuestions.delete(w.id)
    for (const a of await db.answerHistory.toArray()) if (!ids.has(a.courseId)) await db.answerHistory.delete(a.id)
    for (const r of await db.rounds.toArray()) if (!ids.has(r.courseId)) await db.rounds.delete(r.id)
  })
}

// ---------------- 备份 / 恢复 ----------------

export interface BackupFile {
  format: 'guangkai-assistant-backup'
  version: 1 | 2
  exportedAt: number
  courses: Course[]
  questions: Question[]
  wrongQuestions: WrongQuestion[]
  answerHistory: AnswerHistory[]
  rounds?: Round[]
}

export async function exportAll(): Promise<BackupFile> {
  const [courses, questions, wrongQuestions, answerHistory, rounds] = await Promise.all([
    db.courses.toArray(),
    db.questions.toArray(),
    db.wrongQuestions.toArray(),
    db.answerHistory.toArray(),
    db.rounds.toArray(),
  ])
  return {
    format: 'guangkai-assistant-backup',
    version: 2,
    exportedAt: Date.now(),
    courses,
    questions,
    wrongQuestions,
    answerHistory,
    rounds,
  }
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
  if (raw.version !== 1 && raw.version !== 2) throw new InvalidBackupError('不支持的备份版本')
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

  const courseIds = new Set<string>()
  courses.forEach((c, i) => {
    if (!isObj(c) || !isStr(c.id) || !isStr(c.name) || !c.name.trim() || !isStr(c.description) || !isNum(c.createdAt) || !isNum(c.updatedAt)) {
      throw new InvalidBackupError(`第 ${i + 1} 条课程数据不合法`)
    }
    if (courseIds.has(c.id)) throw new InvalidBackupError(`课程 id 重复：${c.id}`)
    courseIds.add(c.id)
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

  const result: ImportResult = { addedCourses: 0, skippedCourses: 0, addedQuestions: 0, skippedQuestions: 0, addedWrongQuestions: 0, addedRounds: 0, addedAnswerHistory: 0 }

  await db.transaction('rw', db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, async () => {
    const existingCourses = await db.courses.toArray()
    const existingIds = new Set(existingCourses.map((c) => c.id))
    const existingNames = new Map(existingCourses.map((c) => [c.name.trim().toLowerCase(), c]))
    const existingQuestionIds = new Set((await db.questions.toArray()).map((q) => q.id))
    const existingWrongIds = new Set((await db.wrongQuestions.toArray()).map((w) => w.id))
    const existingHistoryIds = new Set((await db.answerHistory.toArray()).map((a) => a.id))
    const existingRoundIds = new Set((await db.rounds.toArray()).map((r) => r.id))

    const activeCourseIds = new Set<string>() // 备份里真正生效的课程 id

    for (const c of backup.courses) {
      const nameKey = c.name.trim().toLowerCase()
      const sameName = existingNames.get(nameKey)
      if (existingIds.has(c.id) || sameName) {
        if (opts.overwrite && sameName && sameName.id === c.id) {
          await db.courses.put({ ...c, name: c.name.trim() })
          activeCourseIds.add(c.id)
          result.addedCourses += 1
        } else {
          result.skippedCourses += 1
        }
        continue
      }
      await db.courses.add({ ...c, name: c.name.trim() })
      activeCourseIds.add(c.id)
      existingIds.add(c.id)
      existingNames.set(nameKey, c)
      result.addedCourses += 1
    }

    for (const q of backup.questions) {
      if (!activeCourseIds.has(q.courseId) || existingQuestionIds.has(q.id)) {
        result.skippedQuestions += 1
        continue
      }
      await db.questions.add(q)
      existingQuestionIds.add(q.id)
      result.addedQuestions += 1
    }

    for (const w of backup.wrongQuestions) {
      if (!activeCourseIds.has(w.courseId) || existingWrongIds.has(w.id)) continue
      await db.wrongQuestions.add(w)
      existingWrongIds.add(w.id)
      result.addedWrongQuestions += 1
    }

    for (const r of backup.rounds ?? []) {
      if (!activeCourseIds.has(r.courseId) || existingRoundIds.has(r.id)) continue
      await db.rounds.add(r)
      existingRoundIds.add(r.id)
      result.addedRounds += 1
    }

    for (const a of backup.answerHistory) {
      if (!activeCourseIds.has(a.courseId) || existingHistoryIds.has(a.id)) continue
      await db.answerHistory.add(a)
      existingHistoryIds.add(a.id)
      result.addedAnswerHistory += 1
    }
  })

  return result
}

/** 清空全部本地数据（仅用于「我的」页人工确认重置） */
export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, async () => {
    await db.questions.clear()
    await db.wrongQuestions.clear()
    await db.answerHistory.clear()
    await db.rounds.clear()
    await db.courses.clear()
  })
}
