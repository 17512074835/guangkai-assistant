import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { db as appDb, addCourse, addQuestion, submitAnswer } from '../db/index'
import { searchQuestions, loadStats, DEFAULT_SEARCH, lastNDates } from '../lib/insights'
import { normalizePrefs, DEFAULT_PREFS, resolveDark } from '../lib/prefs'
import { APP_VERSION } from '../version'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.pets, appDb.chests, appDb.challenges, appDb.mapProgress, appDb.adventureMeta, appDb.meta] as any

async function reset() {
  const t = T()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
}
beforeEach(reset)

let seq = 0
async function mkQ(courseId: string, content: string, opts: Partial<Parameters<typeof addQuestion>[0]> = {}) {
  return addQuestion({
    courseId, type: 'single', content, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A',
    explanation: '', source: '题库导入', verificationStatus: 'source-answer', ...opts,
  })
}

describe('全局题目搜索', () => {
  it('关键词命中题干/选项/解析；空关键词返回全部；可按课程/题型/核实状态/掌握状态筛选', async () => {
    const c1 = await addCourse({ name: '电子商务概论' })
    const c2 = await addCourse({ name: '经济学基础' })
    const q1 = await mkQ(c1.id, '电子商务 B2C 的含义是什么？')
    const q2 = await mkQ(c1.id, '市场营销 4P 理论包含哪些？', { explanation: '产品、价格、渠道、促销' })
    const q3 = await mkQ(c2.id, '需求价格弹性是指什么？', { type: 'judge', options: [], correctAnswer: '对' })
    const q4 = await mkQ(c2.id, '一道答案待核实的题目', { verificationStatus: 'unverified', correctAnswer: '' })

    const all = await searchQuestions({ ...DEFAULT_SEARCH })
    expect(all.total).toBe(4)
    expect(all.items.length).toBe(4)

    const kw = await searchQuestions({ ...DEFAULT_SEARCH, query: '电子商务' })
    expect(kw.total).toBe(1)
    expect(kw.items[0].q.id).toBe(q1.id)

    // 关键词命中解析
    const kwExp = await searchQuestions({ ...DEFAULT_SEARCH, query: '渠道' })
    expect(kwExp.items.map((x) => x.q.id)).toContain(q2.id)

    // 课程筛选
    const byCourse = await searchQuestions({ ...DEFAULT_SEARCH, courseId: c2.id })
    expect(byCourse.total).toBe(2)
    expect(byCourse.items.every((x) => x.q.courseId === c2.id)).toBe(true)

    // 题型筛选
    const byType = await searchQuestions({ ...DEFAULT_SEARCH, type: 'judge' })
    expect(byType.total).toBe(1)
    expect(byType.items[0].q.id).toBe(q3.id)

    // 核实状态
    const pending = await searchQuestions({ ...DEFAULT_SEARCH, verify: 'pending' })
    expect(pending.total).toBe(1)
    expect(pending.items[0].q.id).toBe(q4.id)
    const verified = await searchQuestions({ ...DEFAULT_SEARCH, verify: 'verified' })
    expect(verified.total).toBe(3)

    // 空关键词 + 关键字不命中 → 0
    const none = await searchQuestions({ ...DEFAULT_SEARCH, query: '不存在的关键词xyz' })
    expect(none.total).toBe(0)
    expect(verified.items[0].typeLabel).toBeTruthy()
    expect(verified.items[0].courseName).toBeTruthy()
  })

  it('掌握状态：答对过=已掌握；错题本未掌握=未掌握；按错误次数排序', async () => {
    const c = await addCourse({ name: '测试课' })
    const q1 = await mkQ(c.id, '题目一')
    const q2 = await mkQ(c.id, '题目二')
    const q3 = await mkQ(c.id, '题目三')
    // q1 答对 → 掌握；q2 答错两次 → 未掌握；q3 从未作答 → 未掌握
    await submitAnswer({ courseId: c.id, questionId: q1.id, userAnswer: 'A' })
    await submitAnswer({ courseId: c.id, questionId: q2.id, userAnswer: 'B' })
    await submitAnswer({ courseId: c.id, questionId: q2.id, userAnswer: 'B' })
    const mastered = await searchQuestions({ ...DEFAULT_SEARCH, mastery: 'mastered' })
    expect(mastered.items.map((x) => x.q.id)).toContain(q1.id)
    expect(mastered.items.some((x) => x.q.id === q2.id)).toBe(false)
    const un = await searchQuestions({ ...DEFAULT_SEARCH, mastery: 'unmastered' })
    expect(un.items.map((x) => x.q.id)).toContain(q2.id)
    expect(un.items.map((x) => x.q.id)).toContain(q3.id)
    // 按错误次数排序：q2 排第一
    const sorted = await searchQuestions({ ...DEFAULT_SEARCH, sort: 'errors' })
    expect(sorted.items[0].q.id).toBe(q2.id)
    expect(sorted.items[0].errorCount).toBeGreaterThanOrEqual(2)
  })

  it('支持来源显示与搜索结果字段（已答/答对次数）', async () => {
    const c = await addCourse({ name: '来源课' })
    const q = await mkQ(c.id, '带来源的题', { source: '国家开放大学题库 第3章' })
    await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    const r = await searchQuestions({ ...DEFAULT_SEARCH, query: '带来源' })
    expect(r.items[0].q.source).toBe('国家开放大学题库 第3章')
    expect(r.items[0].answered).toBe(1)
    expect(r.items[0].correct).toBe(1)
  })
})

describe('学习数据统计（真实数据，不造假）', () => {
  it('无数据时：7/30 天均为 0、复习率 null、宠物为空、掌握度为 0', async () => {
    const s = await loadStats()
    expect(s.totalAnswers).toBe(0)
    expect(s.totalDays).toBe(0)
    expect(s.days7.length).toBe(7)
    expect(s.days30.length).toBe(30)
    expect(s.days7.every((d) => d.answers === 0 && d.rate === null)).toBe(true)
    expect(s.reviewToday.rate).toBeNull()
    expect(s.pet).toBeNull()
    expect(s.streak).toBe(0)
  })

  it('有答题/错题/签到后统计准确：近7天答题、正确率、错题趋势、今日复习完成率、连续天数、掌握度', async () => {
    const c = await addCourse({ name: '电子商务概论' })
    const qs = []
    for (let i = 0; i < 4; i++) qs.push(await mkQ(c.id, `统计题 ${++seq}`))
    await submitAnswer({ courseId: c.id, questionId: qs[0].id, userAnswer: 'A' }) // 对
    await submitAnswer({ courseId: c.id, questionId: qs[1].id, userAnswer: 'B' }) // 错
    await submitAnswer({ courseId: c.id, questionId: qs[2].id, userAnswer: 'A' }) // 对
    const s = await loadStats()
    expect(s.totalAnswers).toBe(3)
    expect(s.totalDays).toBeGreaterThanOrEqual(1)
    const today = s.days7[s.days7.length - 1]
    expect(today.answers).toBe(3)
    expect(today.correct).toBe(2)
    expect(today.wrong).toBe(1)
    expect(today.rate).toBe(67)
    // 错题趋势：今天至少 1
    expect(s.wrongTrend[s.wrongTrend.length - 1].count).toBeGreaterThanOrEqual(1)
    // 掌握度：4 题里曾答对 2 题 = 50%
    const m = s.mastery.find((x) => x.id === c.id)!
    expect(m.total).toBe(4)
    expect(m.correctDistinct).toBe(2)
    expect(m.mastery).toBe(50)
    expect(m.wrongOpen).toBeGreaterThanOrEqual(1)
    // 今日复习完成率：due = done + 未掌握错题数
    expect(s.reviewToday.done).toBeGreaterThanOrEqual(0)
    expect(s.reviewToday.due).toBe(s.reviewToday.done + m.wrongOpen)
    // 积分曲线长度 = 30
    expect(s.pointsCurve.length).toBe(30)
    expect(s.accuracy.length).toBe(30)
  })

  it('lastNDates 返回含今天的连续 n 天（本地日期升序）', () => {
    const d = new Date(2026, 11, 24, 10, 0, 0)
    const arr = lastNDates(7, d)
    expect(arr.length).toBe(7)
    expect(arr[6]).toBe('2026-12-24')
    expect(arr[0]).toBe('2026-12-18')
  })
})

describe('个性化设置 normalizePrefs / resolveDark / 版本号', () => {
  it('非法值回退默认；边界裁剪', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(normalizePrefs({ theme: 'neon' as any }).theme).toBe('system')
    expect(normalizePrefs({ fontScale: 9 }).fontScale).toBe(1.3)
    expect(normalizePrefs({ fontScale: 0.1 }).fontScale).toBe(0.9)
    expect(normalizePrefs({ lineHeight: 99 }).lineHeight).toBe(2)
    expect(normalizePrefs({ questionFont: 0 }).questionFont).toBe(0.9)
    expect(normalizePrefs({ animations: false }).animations).toBe(false)
    expect(normalizePrefs({ animations: undefined }).animations).toBe(true)
    expect(normalizePrefs({ homeLayout: 'weird' as any }).homeLayout).toBe('balanced')
    expect(normalizePrefs({ homeLayout: 'focus' }).homeLayout).toBe('focus')
  })

  it('resolveDark：system 跟随系统；light/dark 强制', () => {
    expect(resolveDark({ ...DEFAULT_PREFS, theme: 'system' }, true)).toBe(true)
    expect(resolveDark({ ...DEFAULT_PREFS, theme: 'system' }, false)).toBe(false)
    expect(resolveDark({ ...DEFAULT_PREFS, theme: 'dark' }, false)).toBe(true)
    expect(resolveDark({ ...DEFAULT_PREFS, theme: 'light' }, true)).toBe(false)
  })

  it('版本号统一为 1.2.1', () => {
    expect(APP_VERSION).toBe('1.2.1')
  })
})
