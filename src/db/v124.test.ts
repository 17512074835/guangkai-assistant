import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
if (typeof (globalThis as any).localStorage === 'undefined') {
  const store = new Map<string, string>()
  ;(globalThis as any).localStorage = { getItem: (k: string) => (store.has(k) ? store.get(k)! : null), setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) }, clear: () => { store.clear() } }
}
import {
  db as appDb, addCourse, addQuestion, startRound, submitAnswer, startExam, saveExamAnswers, submitExam,
  exportAll, importBackup,
} from './index'

const LEARNING_TABLES = () => [appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers] as any[]
const ALL_TABLES = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.pets, appDb.chests, appDb.challenges, appDb.mapProgress, appDb.adventureMeta, appDb.questionEdits, appDb.userFeedback, appDb.lookups, appDb.qualityMeta, appDb.appMeta, appDb.meta] as any

async function reset() {
  const t = ALL_TABLES()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
  localStorage.clear()
}
beforeEach(reset)

async function seedWithLearning() {
  const c = await addCourse({ name: '已有课程A' })
  const qs: any[] = []
  for (let i = 1; i <= 4; i++) {
    qs.push(await addQuestion({ courseId: c.id, type: 'single', content: `审计题 ${i}`, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'source-answer' }))
  }
  const { round } = await startRound(c.id)
  await submitAnswer({ roundId: round.id, courseId: c.id, questionId: qs[0].id, userAnswer: 'B' })
  const { exam } = await startExam({ courseId: c.id, questionCount: 4 })
  await saveExamAnswers(exam.id, { [qs[1].id]: { answer: 'B' } })
  await submitExam(exam.id)
  const backup = await exportAll()
  return { c, qs, backup }
}

async function clearLearningOnly() {
  const t = LEARNING_TABLES()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
}

describe('v1.2.4 修复：已有课程时备份恢复不能跳过错题/答题历史/轮次/考试', () => {
  it('课程与题目已存在，只清学习记录后导入备份：学习记录全部恢复', async () => {
    const { backup } = await seedWithLearning()
    expect(backup.wrongQuestions.length).toBeGreaterThan(0)
    expect(backup.answerHistory.length).toBeGreaterThan(0)
    expect(backup.rounds!.length).toBeGreaterThan(0)
    expect(backup.exams!.length).toBeGreaterThan(0)
    await clearLearningOnly()
    const r = await importBackup(backup)
    expect(r.addedCourses).toBe(0)
    expect(r.addedQuestions).toBe(0)
    expect(r.addedWrongQuestions).toBe(backup.wrongQuestions.length)
    expect(r.addedAnswerHistory).toBe(backup.answerHistory.length)
    expect(r.addedRounds).toBe(backup.rounds!.length)
    expect(r.addedExams).toBe(backup.exams!.length)
    expect(r.addedVerifications).toBe((backup.verifications ?? []).length)
    expect(await appDb.wrongQuestions.count()).toBe(backup.wrongQuestions.length)
    expect(await appDb.answerHistory.count()).toBe(backup.answerHistory.length)
    expect(await appDb.rounds.count()).toBe(backup.rounds!.length)
    expect(await appDb.exams.count()).toBe(backup.exams!.length)
    // 再次导入：全部去重，不重复
    const r2 = await importBackup(backup)
    expect(r2.addedWrongQuestions).toBe(0)
    expect(r2.addedAnswerHistory).toBe(0)
    expect(r2.addedRounds).toBe(0)
    expect(r2.addedExams).toBe(0)
  })

  it('已有课程下、备份里多出的新题会被补进（题目 id 不存在）', async () => {
    const { c, backup } = await seedWithLearning()
    const extra = backup.questions.find((q) => !q.id.startsWith('q_')) ? null : backup.questions[backup.questions.length - 1]
    void extra
    const qNewId = backup.questions[0].id
    await appDb.questions.delete(qNewId)
    const r = await importBackup(backup)
    expect(r.addedQuestions).toBe(1)
    expect(await appDb.questions.get(qNewId)).toBeTruthy()
    expect(await appDb.courses.count()).toBe(1)
    expect((await appDb.courses.get(c.id))?.name).toBe('已有课程A')
  })

  it('本地已有的同 id 错题/答题记录不被备份覆盖', async () => {
    const { backup } = await seedWithLearning()
    const w0 = (await appDb.wrongQuestions.toArray())[0]
    await appDb.wrongQuestions.put({ ...w0, errorCount: 99, mastered: true, updatedAt: w0.updatedAt + 123456 })
    const a0 = (await appDb.answerHistory.toArray())[0]
    await appDb.answerHistory.put({ ...a0, userAnswer: 'LOCAL' })
    await importBackup(backup)
    const w1 = (await appDb.wrongQuestions.toArray()).find((w) => w.id === w0.id)!
    expect(w1.errorCount).toBe(99)
    expect(w1.mastered).toBe(true)
    const a1 = (await appDb.answerHistory.toArray()).find((a) => a.id === a0.id)!
    expect(a1.userAnswer).toBe('LOCAL')
  })
})
