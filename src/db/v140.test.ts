/**
 * v1.4.0 数据库层回归：每日宝箱独立页数据 / 五页背景持久化 / 课程专属冒险地图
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
import { db, addCourse, addQuestion, submitAnswer, exportAll, importBackup, clearAllData } from './index'
import { localDateStr } from './reward'
import { getChestStatus, openChest, getCourseMap, levelQuestions } from './adventure'
import { getProfile, saveProfile } from './appdata'
import { resolvePageBackground } from '../lib/pageBackgrounds'

const T = () => [db.courses, db.questions, db.wrongQuestions, db.answerHistory, db.rounds, db.exams, db.verifications, db.platformAnswers, db.rewardDays, db.rewardLedger, db.rewardAchievements, db.pets, db.chests, db.challenges, db.mapProgress, db.adventureMeta, db.questionEdits, db.userFeedback, db.lookups, db.qualityMeta, db.appMeta, db.meta] as any

async function reset() {
  await (db.transaction as any)('rw', T(), async () => { for (const t of T()) await t.clear() })
}
beforeEach(async () => { await reset() })

describe('v1.4.0 每日宝箱（宝箱页复用同一套数据函数）', () => {
  it('未签到/未答题时给出明确缺口与进度', async () => {
    const st = await getChestStatus(localDateStr())
    expect(st.available).toBe(false)
    expect(st.claimed).toBe(false)
    expect(st.progressAnswers).toBe(0)
    expect(st.reasons.join('')).toContain('签到')
  })
  it('签到 + 10 道有效答题后可开箱，奖励真实写入且当天只能开一次', async () => {
    const { manualCheckIn } = await import('./reward')
    await manualCheckIn()
    const c = await addCourse({ name: '电子商务概论' })
    for (let i = 0; i < 10; i++) await addQuestion({ courseId: c.id, type: 'single', content: `关于电子商务 B2C 的题${i}`, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    const qs = await db.questions.toArray()
    for (const q of qs) await submitAnswer({ courseId: c.id, questionId: q.id, userAnswer: 'A' })
    let st = await getChestStatus(localDateStr())
    expect(st.available).toBe(true)
    const r = await openChest()
    expect(r.ok).toBe(true)
    st = await getChestStatus(localDateStr())
    expect(st.claimed).toBe(true)
    const ledgerAfter = await db.rewardLedger.toArray()
    const r2 = await openChest()
    expect(r2.ok).toBe(false)
    expect((await db.rewardLedger.toArray()).length).toBe(ledgerAfter.length)
  })
})

describe('v1.4.0 五页背景持久化与备份', () => {
  it('保存 pageBackgrounds 到 profile，重新读取仍在', async () => {
    const all = { type: 'builtin', value: 'aurora' } as const
    const learn = { type: 'solid', value: '#eef2ff' } as const
    await saveProfile({ pageBackgrounds: { all, pages: { learn } } })
    const p = await getProfile()
    expect(p.pageBackgrounds?.all).toEqual(all)
    expect(resolvePageBackground(p.pageBackgrounds, 'learn')).toEqual(learn)
    expect(resolvePageBackground(p.pageBackgrounds, 'home')).toEqual(all)
    expect(resolvePageBackground(p.pageBackgrounds, 'me')).toEqual(all)
  })
  it('旧数据（没有 pageBackgrounds 字段）读取不受影响；清空后回到默认', async () => {
    const p0 = await getProfile()
    expect(p0.pageBackgrounds).toBeUndefined()
    expect(resolvePageBackground(p0.pageBackgrounds, 'home')).toBeNull()
    await saveProfile({ pageBackgrounds: { all: { type: 'gradient', value: 'linear-gradient(#fff,#000)' } } })
    await saveProfile({ pageBackgrounds: undefined })
    expect(resolvePageBackground((await getProfile()).pageBackgrounds, 'home')).toBeNull()
  })
  it('导出备份包含 pageBackgrounds，清空→恢复后背景设置回来', async () => {
    await saveProfile({ pageBackgrounds: { all: { type: 'image', value: 'data:image/png;base64,ABC' } } })
    const backup = await exportAll()
    await clearAllData()
    expect(resolvePageBackground((await getProfile()).pageBackgrounds, 'home')).toBeNull()
    await importBackup(JSON.parse(JSON.stringify(backup)))
    const p = await getProfile()
    expect(resolvePageBackground(p.pageBackgrounds, 'home')?.value).toBe('data:image/png;base64,ABC')
  })
})

describe('v1.4.0 冒险地图按课程专属主题（数据库层）', () => {
  it('经济法基础关卡为自己的主题，不再出现通用市场营销/经济学基础桶', async () => {
    const c = await addCourse({ name: '经济法基础' })
    await addQuestion({ courseId: c.id, type: 'single', content: '根据《公司法》，有限责任公司董事会成员为三人至（ ）人', options: ['十', '十三', '九', '十五'], correctAnswer: 'B', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    await addQuestion({ courseId: c.id, type: 'single', content: '根据《个人独资企业法》，能够成为投资人的是（ ）', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    await addQuestion({ courseId: c.id, type: 'single', content: '要约失效的情形不包括（ ）', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    await addQuestion({ courseId: c.id, type: 'single', content: '劳动者在试用期内解除劳动合同应提前（ ）日通知', options: ['3', '7', '15', '30'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    const m = await getCourseMap(c.id)
    const titles = m.levels.map((l) => l.title)
    expect(titles).toContain('公司与市场主体法')
    expect(titles).toContain('个人独资与合伙')
    expect(titles).toContain('合同法')
    expect(titles).toContain('劳动与社会保障法')
    expect(titles).not.toContain('市场营销')
    expect(titles).not.toContain('经济学基础')
  })
  it('市场营销课程同一道题归入营销主题（不与经济法共用关卡）', async () => {
    const c = await addCourse({ name: '市场营销' })
    await addQuestion({ courseId: c.id, type: 'single', content: '市场增长率越高，经营单位的资金需要数量越少。', options: ['对', '错'], correctAnswer: '错', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    await addQuestion({ courseId: c.id, type: 'single', content: '消费者购买行为的特点主要有（ ）', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    const m = await getCourseMap(c.id)
    const titles = m.levels.map((l) => l.title)
    expect(titles.some((t) => t.includes('消费者行为'))).toBe(true)
    expect(titles.some((t) => t.includes('定价') || t.includes('价格策略') || t.includes('营销观念'))).toBe(true)
    expect(titles.some((t) => t.includes('合同法'))).toBe(false)
  })
  it('自建课程（用户自己起的名字）回退通用规则，关卡仍是「知识点/综合」而不是崩溃', async () => {
    const c = await addCourse({ name: '我的自建课' })
    await addQuestion({ courseId: c.id, type: 'single', content: '电子商务 B2C 是指什么？', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    await addQuestion({ courseId: c.id, type: 'single', content: '完全无关的其它题目内容', options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    const m = await getCourseMap(c.id)
    expect(m.levels.length).toBeGreaterThanOrEqual(1)
    expect(m.levels.map((l) => l.title)).toContain('电子商务模式与概念')
  })
  it('最终挑战/困难关/错题挑战仍可用（levelQuestions 不受专属主题影响）', async () => {
    const c = await addCourse({ name: '形势与政策' })
    for (let i = 0; i < 5; i++) await addQuestion({ courseId: c.id, type: 'single', content: `关于五年规划与高质量发展第${i}题`, options: ['甲', '乙', '丙', '丁'], correctAnswer: 'A', explanation: '', source: 'test', verificationStatus: 'verified-original' })
    const finalIds = await levelQuestions(c.id, 'final')
    expect(finalIds.length).toBe(5)
    const m = await getCourseMap(c.id)
    expect(m.levels.length).toBeGreaterThanOrEqual(1)
    expect(m.levels[0].title).not.toBe('其他综合')
  })
})
