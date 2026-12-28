/**
 * v1.4.3 回归守护：错题连续答对 5 次才掌握 + 选完答案自动下一题
 */
import { describe, it, expect, beforeEach } from 'vitest'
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
import { db as appDb, addCourse, addQuestion, submitAnswer, startRound, reopenWrongQuestion } from '../db'
import { WRONG_MASTERED_STREAK } from '../db/types'
import { DEFAULT_PREFS, normalizePrefs } from './prefs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const answerSrc = readFileSync(fileURLToPath(new URL('../pages/AnswerPage.tsx', import.meta.url)), 'utf8')
const settingsSrc = readFileSync(fileURLToPath(new URL('../pages/SettingsPage.tsx', import.meta.url)), 'utf8')
const wrongSrc = readFileSync(fileURLToPath(new URL('../pages/WrongBookPage.tsx', import.meta.url)), 'utf8')

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds] as any
beforeEach(async () => { await (appDb.transaction as any)('rw', T(), async () => { for (const t of T()) await t.clear() }) })

async function mkQ(courseId: string, n = 1) {
  return addQuestion({ courseId, type: 'single', content: `题${n}`, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'verified-original' })
}

describe('v1.4.3 错题连续答对 5 次', () => {
  it('常量是 5；答对 4 次仍未掌握，第 5 次才掌握，答错清零', async () => {
    expect(WRONG_MASTERED_STREAK).toBe(5)
    const c = await addCourse({ name: '错题课' })
    const q = await mkQ(c.id)
    await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'B' }) // 错 → 进错题本
    let w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.mastered).toBe(false)
    expect(w?.correctStreak ?? 0).toBe(0)
    for (let i = 0; i < 4; i++) await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.correctStreak).toBe(4)
    expect(w?.mastered).toBe(false)
    // 错题模式仍会出这题
    const r = await startRound(c.id, 'wrong')
    expect(r.round.questionIds).toContain(q.id)
    await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.correctStreak).toBe(5)
    expect(w?.mastered).toBe(true)
    expect(w?.correctCount).toBe(5)
    // 掌握后错题模式不再出
    const r2 = await startRound(c.id, 'wrong')
    expect(r2.round.questionIds).not.toContain(q.id)
  })
  it('中途答错清零；reopenWrongQuestion 也清零', async () => {
    const c = await addCourse({ name: '错题课2' })
    const q = await mkQ(c.id)
    await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'B' })
    for (let i = 0; i < 3; i++) await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'B' }) // 错 → 清零
    let w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.correctStreak).toBe(0)
    expect(w?.mastered).toBe(false)
    for (let i = 0; i < 5; i++) await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.mastered).toBe(true)
    await reopenWrongQuestion(w!.id)
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([c.id, q.id]).first()
    expect(w?.mastered).toBe(false)
    expect(w?.correctStreak).toBe(0)
  })
  it('界面接线：错题本显示 连续答对 x/5；AnswerPage 有自动提交与自动跳题；设置页有开关；prefs 默认 autoNext=true', () => {
    expect(wrongSrc).toContain('WRONG_MASTERED_STREAK')
    expect(wrongSrc).toContain('连续答对')
    expect(answerSrc).toContain('autoNextPref')
    expect(answerSrc).toContain("autoSubmittedFor.current === qid")
    expect(answerSrc).toContain('setIdx(idx + 1)')
    expect(answerSrc).toContain('选完自动下一题')
    expect(settingsSrc).toContain('选完答案自动下一题')
    expect(settingsSrc).toContain('prefs.autoNext')
    expect(DEFAULT_PREFS.autoNext).toBe(true)
    expect(normalizePrefs({ autoNext: false }).autoNext).toBe(false)
    expect(normalizePrefs({}).autoNext).toBe(true)
  })
})
