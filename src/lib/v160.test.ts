/** v1.6.0：课程标星 / 全部题 / 保留进度 / 答题卡 / 背题模式 守护 */
import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { db as appDb, addCourse, addQuestion, submitAnswer, startRound, getResumableRound, firstUnansweredIndex, abandonRound, toggleCourseStar, seedDefaultStarredCourses } from '../db'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const answerSrc = readFileSync(fileURLToPath(new URL('../pages/AnswerPage.tsx', import.meta.url)), 'utf8')
const examSrc = readFileSync(fileURLToPath(new URL('../pages/ExamPage.tsx', import.meta.url)), 'utf8')
const dbSrc = readFileSync(fileURLToPath(new URL('../db/index.ts', import.meta.url)), 'utf8')

const T = () => [appDb.courses, appDb.questions, appDb.answerHistory, appDb.rounds] as any
beforeEach(async () => { await (appDb.transaction as any)('rw', T(), async () => { for (const t of T()) await t.clear() }) })

async function mkQ(courseId: string, n = 1) {
  return addQuestion({ courseId, type: 'single', content: `题${n}`, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'verified-original' })
}

describe('v1.6.0 全部题 / 保留进度 / 标星', () => {
  it('startRound 不再切 50 题：60 题全出', async () => {
    const c = await addCourse({ name: '课程A' })
    for (let i = 0; i < 60; i++) await mkQ(c.id, i)
    const { round, poolSize } = await startRound(c.id)
    expect(poolSize).toBe(60)
    expect(round.questionIds).toHaveLength(60)
  })
  it('中途退出后 getResumableRound 拿回同一轮，firstUnansweredIndex 指向下一题', async () => {
    const c = await addCourse({ name: '课程A' })
    for (let i = 0; i < 3; i++) await mkQ(c.id, i)
    const { round } = await startRound(c.id)
    expect(await getResumableRound(c.id, 'normal')).toBeTruthy()
    // 答第一题 → 未答的下标 = 1
    await submitAnswer({ roundId: round.id, courseId: c.id, questionId: round.questionIds[0], userAnswer: 'A' })
    const again = await getResumableRound(c.id, 'normal')
    expect(again?.id).toBe(round.id)
    expect(await firstUnansweredIndex(again!)).toBe(1)
    await abandonRound(round.id)
    expect(await getResumableRound(c.id, 'normal')).toBeNull()
  })
  it('课程标星：toggleCourseStar 切换 starred；seedDefaultStarredCourses 只标三门重点课', async () => {
    const a = await addCourse({ name: '客户服务管理' })
    const b = await addCourse({ name: '财务管理' })
    const c = await addCourse({ name: '人力资源' })
    await addCourse({ name: '其他课' })
    const t = await toggleCourseStar(a.id)
    expect(t.starred).toBe(true)
    expect((await appDb.courses.get(a.id))?.starred).toBe(true)
    await toggleCourseStar(a.id)
    expect((await appDb.courses.get(a.id))?.starred).toBe(false)
    const n = await seedDefaultStarredCourses()
    expect(n).toBe(3)
    for (const id of [a.id, b.id, c.id]) expect((await appDb.courses.get(id))?.starred).toBe(true)
  })
  it('代码接线：答题卡/背题模式/收藏题目/得分 100 分', () => {
    expect(answerSrc).toContain('答题卡')
    expect(answerSrc).toContain('背题模式')
    expect(answerSrc).toContain('只看没做的')
    expect(answerSrc).toContain('toggleFavoriteQ')
    expect(answerSrc).toContain('as-cell')
    expect(examSrc).toContain('得分（满分 100')
    expect(dbSrc).toContain('resumable: true')
    expect(dbSrc).not.toContain('const picked = pool.slice(0, ROUND_SIZE)')
  })
})
