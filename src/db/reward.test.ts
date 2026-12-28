import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { db as appDb, addCourse, addQuestion, submitAnswer, startExam, saveExamAnswers, submitExam } from './index'
import {
  localDateStr, addDaysStr, diffDays, computeStreak, levelOf, getRewardSummary,
  manualCheckIn, claimTask, rewardOnReview,
} from './reward'
import { ACHIEVEMENTS, LEVELS, REWARD_DAILY_CAP, REWARD_RULES, STREAK_BONUSES } from './types'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.meta] as any

async function reset() {
  const t = T()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
}
beforeEach(reset)

async function seedCourseWithQuestions(n: number, courseName = '奖励测试课') {
  const c = await addCourse({ name: courseName })
  const qs = []
  for (let i = 1; i <= n; i++) {
    qs.push(await addQuestion({
      courseId: c.id, type: 'single', content: `题目 ${i}`, options: ['甲', '乙', '丙', '丁'],
      correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'source-answer',
    }))
  }
  return { course: c, questions: qs }
}

/** 用固定时间戳做题：base = 2026-12-24 10:00 本地时间 */
const day0 = new Date(2026, 11, 24, 10, 0, 0).getTime()
const D0 = '2026-12-24'
const D1 = '2026-12-25'

describe('日期工具（本地日期）', () => {
  it('localDateStr 按本地时区输出 YYYY-MM-DD（深夜不漂移）', () => {
    expect(localDateStr(new Date(2026, 11, 24, 23, 59, 59))).toBe('2026-12-24')
    expect(localDateStr(new Date(2026, 0, 1, 0, 0, 0))).toBe('2026-01-01')
    expect(localDateStr(new Date(2026, 11, 31, 23, 0, 0))).toBe('2026-12-31')
  })
  it('跨月跨年加减天数正确', () => {
    expect(addDaysStr('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysStr('2026-03-01', -1)).toBe('2026-02-28')
    expect(diffDays('2026-12-30', '2027-01-02')).toBe(3)
  })
  it('computeStreak：今天签了从今天数；今天没签但昨天签了仍算连续；断签归零', () => {
    expect(computeStreak(['2026-12-24'], '2026-12-24')).toBe(1)
    expect(computeStreak(['2026-12-22', '2026-12-23', '2026-12-24'], '2026-12-24')).toBe(3)
    expect(computeStreak(['2026-12-22', '2026-12-23'], '2026-12-24')).toBe(2)
    expect(computeStreak(['2026-12-20', '2026-12-21'], '2026-12-24')).toBe(0)
    expect(computeStreak([], '2026-12-24')).toBe(0)
  })
})

describe('等级系统', () => {
  it('等级按累计积分划分，显示距下一级差多少', () => {
    expect(levelOf(0)).toMatchObject({ name: '学习新手', toNext: 100 })
    expect(levelOf(99).name).toBe('学习新手')
    expect(levelOf(100)).toMatchObject({ name: '学习学徒', toNext: 200 })
    expect(levelOf(300).name).toBe('学习达人')
    expect(levelOf(600).name).toBe('进阶学霸')
    expect(levelOf(1000).name).toBe('超级学霸')
    expect(levelOf(2000)).toMatchObject({ name: '知识大师', toNext: null, progress: 1 })
    expect(levelOf(2500).name).toBe('知识大师')
    expect(LEVELS.length).toBe(6)
  })
})

describe('每日签到', () => {
  it('同一天只能签到一次：重复调用不重复发奖、不重复记流水', async () => {
    const r1 = await manualCheckIn(day0)
    expect(r1.ok).toBe(true)
    expect(r1.awarded).toBe(5)
    const r2 = await manualCheckIn(day0 + 1000)
    expect(r2.ok).toBe(false)
    expect(r2.awarded).toBe(0)
    const s = await getRewardSummary(D0)
    expect(s.checkedInToday).toBe(true)
    expect(s.totalPoints).toBe(5)
    expect(s.ledger.length).toBe(1)
    expect(s.ledger[0]).toMatchObject({ type: 'checkin', delta: 5, balanceAfter: 5, date: D0 })
    expect(s.day.earned).toBe(5)
    expect(s.streak).toBe(1)
    expect(s.totalCheckins).toBe(1)
  })

  it('跨日期后可以再次签到，连续天数累加', async () => {
    await manualCheckIn(day0)
    const r2 = await manualCheckIn(new Date(2026, 11, 25, 9, 0, 0).getTime())
    expect(r2.ok).toBe(true)
    expect(r2.awarded).toBe(5)
    const s = await getRewardSummary(D1)
    expect(s.streak).toBe(2)
    expect(s.totalCheckins).toBe(2)
    expect(s.totalPoints).toBe(10)
  })

  it('漏签后连续签到重新计算（停一天再签 → 连续 1 天）', async () => {
    await manualCheckIn(day0) // 12-24
    await manualCheckIn(new Date(2026, 11, 25, 9, 0, 0).getTime()) // 12-25
    // 跳过 12-26 → 12-27 签到
    const r = await manualCheckIn(new Date(2026, 11, 27, 9, 0, 0).getTime())
    expect(r.ok).toBe(true)
    const s = await getRewardSummary('2026-12-27')
    expect(s.streak).toBe(1) // 重置
    expect(s.totalCheckins).toBe(3) // 累计照算
    expect(s.bestStreak).toBe(2)
  })

  it('连续签到 3 天 / 7 天 / 30 天给额外奖励，且同一段连续只发一次', async () => {
    for (let i = 0; i < 3; i++) {
      const t = new Date(2026, 11, 24 + i, 9, 0, 0).getTime()
      await manualCheckIn(t)
    }
    let s = await getRewardSummary('2026-12-26')
    expect(s.streak).toBe(3)
    // 3 天：3×5 + 10 = 25
    expect(s.totalPoints).toBe(25)
    expect(s.ledger.some((e) => e.type === 'streak3' && e.delta === 10)).toBe(true)
    // 第 4 天不应再发 streak3
    await manualCheckIn(new Date(2026, 11, 27, 9, 0, 0).getTime())
    s = await getRewardSummary('2026-12-27')
    expect(s.streak).toBe(4)
    expect(s.ledger.filter((e) => e.type === 'streak3').length).toBe(1)
    expect(s.totalPoints).toBe(30)
  })

  it('连续签到 7 天给 30 分奖励；30 天给 100 分', async () => {
    for (let i = 0; i < 7; i++) await manualCheckIn(new Date(2026, 11, 24 + i, 9, 0, 0).getTime())
    let s = await getRewardSummary('2026-12-30')
    expect(s.streak).toBe(7)
    // 7×5 + 10(3天) + 30(7天) = 75
    expect(s.totalPoints).toBe(75)
    expect(s.ledger.some((e) => e.type === 'streak7' && e.delta === 30)).toBe(true)
    // 继续 30 天
    for (let i = 7; i < 30; i++) await manualCheckIn(new Date(2026, 11, 24 + i, 9, 0, 0).getTime())
    s = await getRewardSummary(localDateStr(new Date(2026, 11, 24 + 29)))
    expect(s.streak).toBe(30)
    expect(s.ledger.some((e) => e.type === 'streak30')).toBe(true)
    // 30×5 + 10 + 30 + 100 = 290，减去每日上限截断部分（单日上限 100 不影响单次 100，但单日可能超过 100 上限 → 只核对 streak30 记录与到账不超过上限）
    expect(s.ledger.find((e) => e.type === 'streak30')!.delta).toBeLessThanOrEqual(100)
  })

  it('系统时间被调早时拒绝签到（防修改时间刷奖励）', async () => {
    await manualCheckIn(day0 + 60 * 60 * 1000) // 11:00
    // 把时间调回 10:00（超过 5 分钟容差）→ 拒绝
    await expect(manualCheckIn(day0)).rejects.toThrow(/时间被调早/)
  })

  it('同一天多次调用 manualCheckIn 不会重复发连续奖励或成就', async () => {
    for (let i = 0; i < 3; i++) await manualCheckIn(new Date(2026, 11, 24 + i, 9, 0, 0).getTime())
    const before = (await getRewardSummary('2026-12-26'))
    for (let k = 0; k < 5; k++) await manualCheckIn(new Date(2026, 11, 26, 12, 0, k).getTime())
    const after = (await getRewardSummary('2026-12-26'))
    expect(after.totalPoints).toBe(before.totalPoints)
    expect(after.ledger.length).toBe(before.ledger.length)
    expect(after.achievements.length).toBe(before.achievements.length)
  })
})

describe('每日任务积分', () => {
  it('完成 10 道不同题 → 自动得 5 分；同日再刷同一批题不重复给', async () => {
    const { course, questions } = await seedCourseWithQuestions(12)
    for (let i = 0; i < 10; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    // 首次有效答题自动签到 5 分 + 10 题任务 5 分 = 10
    let s = await getRewardSummary(localDateStr(new Date()))
    expect(s.day.answerIds.length).toBe(10)
    expect(s.totalPoints).toBe(10)
    expect(s.ledger.filter((e) => e.type === 'checkin').length).toBe(1)
    expect(s.ledger.some((e) => e.type === 'answer10' && e.delta === 5)).toBe(true)
    expect(s.ledger.some((e) => e.type === 'answer50')).toBe(false)
    // 同一批题再刷一遍（即使答案不同）不新增积分
    for (let i = 0; i < 10; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'B' })
    const s2 = await getRewardSummary(localDateStr(new Date()))
    expect(s2.totalPoints).toBe(10)
    expect(s2.day.answerIds.length).toBe(10)
    expect(s2.ledger.length).toBe(s.ledger.length)
  })

  it('完成 50 道不同题 → 再得 15 分（总计签到 5 + 10 题 5 + 50 题 15 = 25）', async () => {
    const { course, questions } = await seedCourseWithQuestions(55)
    for (let i = 0; i < 50; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    const s = await getRewardSummary(localDateStr(new Date()))
    expect(s.day.answerIds.length).toBe(50)
    expect(s.totalPoints).toBe(25)
    expect(s.ledger.some((e) => e.type === 'answer50' && e.delta === 15)).toBe(true)
    expect(s.day.earned).toBe(25)
    expect(s.day.earned).toBeLessThanOrEqual(REWARD_DAILY_CAP)
  })

  it('完成全部复习任务 → 得 10 分：当天复习过错题且错题本没有未掌握错题', async () => {
    const { course, questions } = await seedCourseWithQuestions(3)
    const q0 = questions[0]
    // 先答错 → 进错题本
    await submitAnswer({ courseId: course.id, questionId: q0.id, userAnswer: 'B' })
    let s = await getRewardSummary(localDateStr(new Date()))
    expect(s.ledger.some((e) => e.type === 'review')).toBe(false) // 还有未掌握错题
    // 再连续答对 5 次 → 错题掌握 + 今天复习过 → 复习任务达成（v1.4.3 规则）
    for (let i = 0; i < 5; i++) await submitAnswer({ courseId: course.id, questionId: q0.id, userAnswer: 'A' })
    s = await getRewardSummary(localDateStr(new Date()))
    expect(s.ledger.some((e) => e.type === 'review' && e.delta === 10)).toBe(true)
    expect(s.day.claimed.review).toBeTruthy()
    // 同日再来不会重复发
    await rewardOnReview(course.id, q0.id)
    const s2 = await getRewardSummary(localDateStr(new Date()))
    expect(s2.ledger.filter((e) => e.type === 'review').length).toBe(1)
  })

  it('claimTask 同一天重复调用只发一次；未达条件时不给', async () => {
    const { course, questions } = await seedCourseWithQuestions(12)
    // 未做题前领 answer10 → 失败
    const r0 = await claimTask('answer10')
    expect(r0.ok).toBe(false)
    expect(r0.awarded).toBe(0)
    for (let i = 0; i < 10; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    const before = await getRewardSummary(localDateStr(new Date()))
    // 自动已领，再点哪怕手动领也返回 0
    const r1 = await claimTask('answer10')
    expect(r1.ok).toBe(false)
    expect(r1.awarded).toBe(0)
    const after = await getRewardSummary(localDateStr(new Date()))
    expect(after.totalPoints).toBe(before.totalPoints)
  })

  it('每日积分上限：单日获得不超过 REWARD_DAILY_CAP，且流水合计 = 余额', async () => {
    const { course, questions } = await seedCourseWithQuestions(60)
    // 50 题任务 25 + 30 天连续奖励 100（模拟首日极端情形：先签 30 天，再用同一天做题）
    for (let i = 0; i < 30; i++) await manualCheckIn(new Date(2026, 11, 24 + i, 9, 0, 0).getTime())
    for (let i = 0; i < 50; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    const s = await getRewardSummary(localDateStr(new Date()))
    const byDate = new Map<string, number>()
    for (const e of s.ledger) byDate.set(e.date, (byDate.get(e.date) ?? 0) + e.delta)
    for (const [, sum] of byDate) expect(sum).toBeLessThanOrEqual(REWARD_DAILY_CAP)
    // 流水合计 = totalPoints = 所有 balanceAfter 里最后一条
    expect(s.ledger.reduce((x, e) => x + e.delta, 0)).toBe(s.totalPoints)
    const maxBalance = Math.max(...s.ledger.map((e) => e.balanceAfter))
    expect(s.totalPoints).toBe(maxBalance)
  })
})

describe('成就勋章', () => {
  it('第一次打卡 / 连续 3、7、30 天只解锁一次', async () => {
    await manualCheckIn(day0)
    let s = await getRewardSummary(D0)
    expect(s.achievements.map((a) => a.id)).toContain('first-checkin')
    expect(s.achievements.map((a) => a.id)).not.toContain('streak-3')
    for (let i = 1; i < 3; i++) await manualCheckIn(new Date(2026, 11, 24 + i, 9, 0, 0).getTime())
    s = await getRewardSummary('2026-12-26')
    expect(s.achievements.map((a) => a.id)).toContain('streak-3')
    // 再签一次不会重复解锁
    const n = s.achievements.length
    await manualCheckIn(new Date(2026, 11, 26, 22, 0, 0).getTime())
    const s2 = await getRewardSummary('2026-12-26')
    expect(s2.achievements.length).toBe(n)
    expect(new Set(s2.achievements.map((a) => a.id)).size).toBe(s2.achievements.length)
  })

  it('累计答题 100 题成就；不重复解锁；累计不同的题才算', async () => {
    const { course, questions } = await seedCourseWithQuestions(105)
    for (let i = 0; i < 99; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    let s = await getRewardSummary(localDateStr(new Date()))
    expect(s.achievements.map((a) => a.id)).not.toContain('answers-100')
    // 同一题重复做几次也不增加累计
    for (let k = 0; k < 3; k++) await submitAnswer({ courseId: course.id, questionId: questions[0].id, userAnswer: 'A' })
    s = await getRewardSummary(localDateStr(new Date()))
    expect(s.achievements.map((a) => a.id)).not.toContain('answers-100')
    // 第 100 道不同题
    await submitAnswer({ courseId: course.id, questionId: questions[99].id, userAnswer: 'A' })
    s = await getRewardSummary(localDateStr(new Date()))
    expect(s.achievements.map((a) => a.id)).toContain('answers-100')
    expect(s.achievements.filter((a) => a.id === 'answers-100').length).toBe(1)
  })

  it('首次完成一门课程的全部题目 → 成就', async () => {
    const { course, questions } = await seedCourseWithQuestions(3)
    for (const q of questions) await submitAnswer({ courseId: course.id, questionId: q.id, userAnswer: 'A' })
    const s = await getRewardSummary(localDateStr(new Date()))
    expect(s.achievements.map((a) => a.id)).toContain('course-complete')
  })

  it('首次完成一次模拟考试 → 成就（交卷触发），重复交卷不重复解锁', async () => {
    const { course, questions } = await seedCourseWithQuestions(3)
    const { exam } = await startExam({ courseId: course.id, questionCount: 3 })
    await saveExamAnswers(exam.id, { [questions[0].id]: { answer: 'A' }, [questions[1].id]: { answer: 'B' } })
    await submitExam(exam.id)
    const s = await getRewardSummary(localDateStr(new Date()))
    expect(s.achievements.map((a) => a.id)).toContain('exam-first')
    const n = s.achievements.length
    // 第二次考试
    const { exam: exam2 } = await startExam({ courseId: course.id, questionCount: 3 })
    await saveExamAnswers(exam2.id, { [questions[0].id]: { answer: 'A' } })
    await submitExam(exam2.id)
    const s2 = await getRewardSummary(localDateStr(new Date()))
    expect(s2.achievements.length).toBe(n)
  })
})

describe('奖励与旧数据兼容 / 备份恢复', () => {
  it('v4 备份包含 rewardDays / rewardLedger / rewardAchievements，清空后恢复完整', async () => {
    const { manualCheckIn: mc } = await import('./reward')
    await mc(day0)
    const { course, questions } = await seedCourseWithQuestions(12)
    for (let i = 0; i < 10; i++) await submitAnswer({ courseId: course.id, questionId: questions[i].id, userAnswer: 'A' })
    const { exportAll, importBackup } = await import('./index')
    const backup = await exportAll()
    expect(backup.version).toBe(7)
    expect(backup.rewardDays?.length).toBeGreaterThan(0)
    expect(backup.rewardLedger?.length).toBeGreaterThan(0)
    expect(backup.rewardAchievements?.length).toBeGreaterThan(0)
    await reset()
    const r = await importBackup(backup)
    expect(r.addedRewardDays).toBeGreaterThan(0)
    expect(r.addedRewardLedger).toBeGreaterThan(0)
    expect(r.addedRewardAchievements).toBeGreaterThan(0)
    expect(await appDb.rewardDays.count()).toBe(backup.rewardDays!.length)
    expect(await appDb.rewardLedger.count()).toBe(backup.rewardLedger!.length)
    const s = await getRewardSummary(D0)
    expect(s.totalPoints).toBeGreaterThan(0)
  })

  it('旧 v2/v3 备份（没有奖励字段）仍可导入', async () => {
    const { exportAll, importBackup } = await import('./index')
    const { course, questions } = await seedCourseWithQuestions(2)
    void course; void questions
    const backup = await exportAll()
    const old = { ...backup, version: 3 } as any
    delete old.rewardDays; delete old.rewardLedger; delete old.rewardAchievements
    await reset()
    const r = await importBackup(old)
    expect(r.addedCourses).toBe(1)
    expect(r.addedRewardDays).toBe(0)
  })

  it('重复导入同一份奖励备份：打卡/流水/成就全部去重，不会重复发积分', async () => {
    await manualCheckIn(day0)
    const { exportAll, importBackup } = await import('./index')
    const backup = await exportAll()
    const r1 = await importBackup(backup)
    expect(r1.addedRewardDays).toBe(0)
    expect(r1.addedRewardLedger).toBe(0)
    const r2 = await importBackup(backup)
    expect(r2.addedRewardLedger).toBe(0)
    expect(await appDb.rewardLedger.count()).toBe(1)
    expect((await getRewardSummary(D0)).totalPoints).toBe(5)
  })
})

describe('规则常量', () => {
  it('奖励规则与等级、成就清单完整', () => {
    expect(REWARD_RULES.find((r) => r.id === 'checkin')?.points).toBe(5)
    expect(REWARD_RULES.find((r) => r.id === 'answer10')?.points).toBe(5)
    expect(REWARD_RULES.find((r) => r.id === 'answer50')?.points).toBe(15)
    expect(REWARD_RULES.find((r) => r.id === 'review')?.points).toBe(10)
    expect(STREAK_BONUSES).toEqual([{ days: 3, points: 10 }, { days: 7, points: 30 }, { days: 30, points: 100 }])
    expect(ACHIEVEMENTS.map((a) => a.id)).toEqual([
      'first-checkin', 'streak-3', 'streak-7', 'streak-30', 'answers-100', 'answers-500', 'answers-1000', 'course-complete', 'exam-first',
    ])
  })
})
describe('v3 → v4 数据库升级保留旧数据', () => {
  it('v3 库（课程/题目/错题/历史/轮次/考试/核查）升级 v4 后全部保留，新表为空', async () => {
    const { default: Dexie } = await import('dexie')
    const name = 'upgrade-v4-test-' + Date.now()
    const old = new Dexie(name)
    const stores3 = {
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered, starred',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, examId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      exams: '&id, courseId, status, startedAt',
      verifications: '&id, questionId, courseId, checkedAt',
      platformAnswers: '&id, questionId, courseId',
      meta: '&key',
    }
    old.version(3).stores(stores3 as any)
    await old.open()
    await old.table('courses').add({ id: 'c1', name: '旧课', description: '', createdAt: 1, updatedAt: 1 })
    await old.table('questions').add({ id: 'q1', courseId: 'c1', type: 'single', content: '旧题', options: ['a','b'], correctAnswer: 'A', explanation: '', source: 'o', verificationStatus: 'source-answer', createdAt: 1, updatedAt: 1 })
    await old.table('wrongQuestions').add({ id: 'w1', courseId: 'c1', questionId: 'q1', userAnswer: 'B', correctAnswer: 'A', errorCount: 3, mastered: false, starred: true, createdAt: 1, updatedAt: 1 })
    await old.table('answerHistory').add({ id: 'a1', courseId: 'c1', questionId: 'q1', roundId: 'r1', userAnswer: 'B', correctAnswer: 'A', isCorrect: false, answeredAt: 1 })
    await old.table('rounds').add({ id: 'r1', courseId: 'c1', mode: 'normal', questionIds: ['q1'], status: 'finished', startedAt: 1 })
    await old.table('exams').add({ id: 'e1', courseId: 'c1', title: '旧考试', durationMinutes: 30, questionIds: ['q1'], status: 'finished', startedAt: 1 })
    old.close()
    const up = new Dexie(name)
    up.version(3).stores(stores3 as any)
    up.version(4).stores({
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
    await up.open()
    expect(await up.table('courses').count()).toBe(1)
    expect(await up.table('questions').count()).toBe(1)
    expect((await up.table('wrongQuestions').get('w1')).errorCount).toBe(3)
    expect((await up.table('wrongQuestions').get('w1')).starred).toBe(true)
    expect(await up.table('answerHistory').count()).toBe(1)
    expect(await up.table('rounds').count()).toBe(1)
    expect(await up.table('exams').count()).toBe(1)
    expect(await up.table('rewardDays').count()).toBe(0)
    expect(await up.table('rewardLedger').count()).toBe(0)
    expect(await up.table('rewardAchievements').count()).toBe(0)
    up.close()
    await Dexie.delete(name)
  })
})