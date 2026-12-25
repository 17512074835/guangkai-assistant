import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
if (typeof (globalThis as any).localStorage === 'undefined') {
  const store = new Map<string, string>()
  ;(globalThis as any).localStorage = { getItem: (k: string) => store.has(k) ? store.get(k)! : null, setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) }, clear: () => { store.clear() } }
}
if (typeof (globalThis as any).sessionStorage === 'undefined') {
  const store = new Map<string, string>()
  ;(globalThis as any).sessionStorage = { getItem: (k: string) => store.has(k) ? store.get(k)! : null, setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) }, clear: () => { store.clear() } }
}
import { db as appDb, addCourse, addQuestion } from '../db/index'
import { mergeSnapshots, compareWithCloud, getSyncState, syncNow, pushLocalToCloud, pullCloudToLocal } from '../lib/sync'
import { currentAccount, signIn, signUp, signOut, changePassword, passwordStrength, isValidEmail, hashPassword, listAccounts } from '../lib/auth'
import { cloudConfigured } from '../lib/cloud'
import { getProfile, saveProfile, recordVisit, listRecentVisits, clearRecentVisits, addFavorite, listFavorites, toggleFavorite, removeFavorite, pushMessage, listMessages, markMessageRead, markAllMessagesRead, unreadMessageCount, clearMessages, getQuickActions, setQuickActions, checkIntegrity } from '../db/appdata'
import { navKey, titleOf, primaryOf, parentOf, breadcrumbOf, NAV_PAGES, QUICK_ACTIONS } from '../lib/nav'
import { APP_VERSION } from '../version'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.pets, appDb.chests, appDb.challenges, appDb.mapProgress, appDb.adventureMeta, appDb.questionEdits, appDb.userFeedback, appDb.lookups, appDb.qualityMeta, appDb.appMeta, appDb.meta] as any

async function reset() {
  const t = T()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
  localStorage.clear()
}
beforeEach(reset)

describe('云端配置', () => {
  it('未配置 VITE_SUPABASE_* 时为本地账号模式', () => {
    expect(cloudConfigured()).toBe(false)
  })
})

describe('本地账号系统（PBKDF2 哈希）', () => {
  it('邮箱/密码校验', async () => {
    expect(isValidEmail('a@b.cn')).toBe(true)
    expect(isValidEmail('abc')).toBe(false)
    expect(passwordStrength('123').ok).toBe(false)
    expect(passwordStrength('abc12345').ok).toBe(true)
    const h1 = await hashPassword('abc12345', '00112233445566778899aabbccddeeff')
    const h2 = await hashPassword('abc12345', '00112233445566778899aabbccddeeff')
    const h3 = await hashPassword('abc12346', '00112233445566778899aabbccddeeff')
    expect(h1).toBe(h2)
    expect(h1).not.toBe(h3)
  })

  it('注册→自动登录→退出→登录→改密→旧密码失效', async () => {
    const r = await signUp({ email: 'a@example.com', password: 'abc12345', nickname: '小明' })
    expect(r.account.email).toBe('a@example.com')
    expect(r.account.mode).toBe('local')
    expect(r.needsEmailConfirm).toBe(false)
    expect(currentAccount()?.nickname).toBe('小明')
    // 密码不是明文保存
    const saved = listAccounts()[0]
    expect(saved.passwordHash && saved.passwordHash.length === 64).toBe(true)
    expect(saved.passwordHash).not.toBe('abc12345')
    // 退出后登录
    signOut(); expect(currentAccount()).toBeNull()
    await expect(signIn({ email: 'a@example.com', password: 'wrong123' })).rejects.toThrow(/密码/)
    const acc = await signIn({ email: 'a@example.com', password: 'abc12345' })
    expect(acc.email).toBe('a@example.com')
    // 改密
    await expect(changePassword('wrong', 'xyz12345')).rejects.toThrow(/原密码/)
    await changePassword('abc12345', 'newpass99')
    signOut()
    await expect(signIn({ email: 'a@example.com', password: 'abc12345' })).rejects.toThrow()
    await expect(signIn({ email: 'a@example.com', password: 'newpass99' })).resolves.toBeTruthy()
  })

  it('重复注册同一邮箱报错；登录失败不影响已登录状态/本地数据', async () => {
    await signUp({ email: 'b@example.com', password: 'abc12345' })
    await expect(signUp({ email: 'b@example.com', password: 'abc12345' })).rejects.toThrow(/已注册/)
    const c = await addCourse({ name: '账号不影响本地' })
    await addQuestion({ courseId: c.id, type: 'single', content: '账号测试题目', options: ['A1', 'B1'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    await expect(signIn({ email: 'b@example.com', password: 'wrong999' })).rejects.toThrow()
    // 登录失败后本地数据仍在
    expect(await appDb.courses.count()).toBe(1)
    expect(await appDb.questions.count()).toBe(1)
    expect(currentAccount()?.email).toBe('b@example.com')
  })
})

describe('个人资料/最近访问/收藏/消息/常用功能/完整性检查', () => {
  it('默认资料 mode=none；保存资料后 mode 变 local', async () => {
    const p = await getProfile()
    expect(p.mode).toBe('none')
    expect(p.nickname).toBe('学习者')
    const p2 = await saveProfile({ mode: 'local', nickname: '鲸鱼', avatar: '🐉', bio: 'hi' })
    expect(p2.mode).toBe('local'); expect(p2.nickname).toBe('鲸鱼')
    expect((await getProfile()).avatar).toBe('🐉')
  })

  it('最近访问去重置顶、上限与清除', async () => {
    await recordVisit({ path: 'learn', title: '学习' }, 1000)
    await recordVisit({ path: 'grow', title: '成长' }, 2000)
    await recordVisit({ path: 'learn', title: '学习' }, 3000)
    let l = await listRecentVisits()
    expect(l.length).toBe(2)
    expect(l[0].path).toBe('learn'); expect(l[0].at).toBe(3000)
    await clearRecentVisits()
    expect((await listRecentVisits()).length).toBe(0)
  })

  it('收藏：添加/重复添加不重复/toggle/删除', async () => {
    const f1 = await addFavorite({ kind: 'question', refId: 'q1', title: '题目一' })
    const f2 = await addFavorite({ kind: 'question', refId: 'q1', title: '题目一' })
    expect(f1.id).toBe(f2.id)
    expect((await listFavorites()).length).toBe(1)
    // toggle 取消
    expect(await toggleFavorite({ kind: 'knowledge', refId: 'k1', title: '知识点' })).toBe(true)
    expect(await toggleFavorite({ kind: 'knowledge', refId: 'k1', title: '知识点' })).toBe(false)
    await removeFavorite('question', 'q1')
    expect((await listFavorites()).length).toBe(0)
  })

  it('消息：追加去重、未读/已读/全部已读/清空', async () => {
    await pushMessage({ kind: 'checkin', title: '签到成功', body: '连续 1 天' }, 1000)
    await pushMessage({ kind: 'checkin', title: '签到成功', body: '连续 1 天' }, 1500) // 1 分钟内重复 → 不追加
    await pushMessage({ kind: 'medal', title: '解锁勋章', body: '第一次打卡' }, 2000)
    let l = await listMessages()
    expect(l.length).toBe(2)
    expect(await unreadMessageCount()).toBe(2)
    await markMessageRead(l.find((m) => m.kind === 'medal')!.id)
    expect(await unreadMessageCount()).toBe(1)
    await markAllMessagesRead()
    expect(await unreadMessageCount()).toBe(0)
    await clearMessages()
    expect((await listMessages()).length).toBe(0)
  })

  it('常用功能默认 4 个，可自定义；最多 8 个', async () => {
    expect(await getQuickActions()).toEqual(['practice', 'wrong', 'review', 'exam'])
    await setQuickActions(['practice', 'practice', 'search', 'a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect((await getQuickActions()).length).toBe(8)
  })

  it('数据完整性检查：正常库通过；孤儿引用被报告', async () => {
    const c = await addCourse({ name: '完整性课' })
    await addQuestion({ courseId: c.id, type: 'single', content: '完整性题目内容', options: ['A', 'B'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const r = await checkIntegrity()
    expect(r.ok).toBe(true)
    expect(r.counts.courses).toBe(1)
    await appDb.wrongQuestions.add({ id: 'w_bad', courseId: 'missing', questionId: 'missing', userAnswer: 'A', correctAnswer: 'B', errorCount: 1, mastered: false, createdAt: 1, updatedAt: 1 })
    const r2 = await checkIntegrity()
    expect(r2.ok).toBe(false)
    expect(r2.issues.some((i) => i.type === 'orphan-ref')).toBe(true)
  })
})

describe('导航树', () => {
  it('五个一级页面与路径归一/父级/面包屑', () => {
    expect(NAV_PAGES.filter((p) => p.parent === null && ['home', 'learn', 'adventure', 'grow', 'me'].includes(p.path)).length).toBe(5)
    expect(titleOf('learn/courses')).toBe('课程中心')
    expect(primaryOf('adventure/pet')).toBe('adventure')
    expect(parentOf('adventure/map/course')).toBe('adventure/map')
    expect(parentOf('learn/course')).toBe('learn/courses')
    expect(navKey('learn/course')).toBe('learn/course')
    expect(breadcrumbOf('me/account').map((x) => x.title).join('/')).toBe('我的/账号与安全')
    expect(QUICK_ACTIONS.length).toBeGreaterThanOrEqual(8)
    expect(APP_VERSION).toBe('1.2.4')
  })
})

describe('同步合并策略（mergeSnapshots）', () => {
  function base(over: Partial<any> = {}): any {
    return { format: 'guangkai-assistant-backup', version: 7, exportedAt: 1, courses: [], questions: [], wrongQuestions: [], answerHistory: [], ...over }
  }
  it('答题历史按 id 合并，不重复', () => {
    const a = base({ answerHistory: [{ id: 'a1', courseId: 'c', questionId: 'q', userAnswer: 'A', correctAnswer: 'A', isCorrect: true, answeredAt: 1 }] })
    const b = base({ answerHistory: [{ id: 'a1', courseId: 'c', questionId: 'q', userAnswer: 'A', correctAnswer: 'A', isCorrect: true, answeredAt: 1 }, { id: 'a2', courseId: 'c', questionId: 'q2', userAnswer: 'B', correctAnswer: 'A', isCorrect: false, answeredAt: 2 }] })
    const m = mergeSnapshots(a, b)
    expect(m.answerHistory.map((x: any) => x.id).sort()).toEqual(['a1', 'a2'])
  })
  it('错题：错误次数取大、掌握取二者皆掌握；积分流水按 id 去重；签到按日期去重', () => {
    const d = '2026-12-24'
    const a = base({
      wrongQuestions: [{ id: 'w1', courseId: 'c', questionId: 'q', userAnswer: 'A', correctAnswer: 'B', errorCount: 1, mastered: false, createdAt: 1, updatedAt: 10 }],
      rewardLedger: [{ id: 'l1', date: d, at: 1, type: 'checkin', delta: 5, note: '', balanceAfter: 5 }],
      rewardDays: [{ date: d, checkedInAt: 1, answerIds: ['q1'], reviewedIds: [], claimed: { checkin: 1 }, streakMilestones: [], earned: 5, updatedAt: 1 }],
      pets: [{ id: 'me', name: '团子', species: 'mochi', exp: 30, unlockedSkins: ['classic'], skin: 'classic', interactions: 2, createdAt: 1 }],
    })
    const b = base({
      wrongQuestions: [{ id: 'w1', courseId: 'c', questionId: 'q', userAnswer: 'A', correctAnswer: 'B', errorCount: 3, mastered: true, createdAt: 1, updatedAt: 20 }],
      rewardLedger: [{ id: 'l1', date: d, at: 1, type: 'checkin', delta: 5, note: '', balanceAfter: 5 }, { id: 'l2', date: d, at: 2, type: 'answer10', delta: 5, note: '', balanceAfter: 10 }],
      rewardDays: [{ date: d, checkedInAt: 1, answerIds: ['q2'], reviewedIds: ['q9'], claimed: { checkin: 1, answer10: 2 }, streakMilestones: [], earned: 10, updatedAt: 2 }],
      pets: [{ id: 'me', name: '团子', species: 'mochi', exp: 50, unlockedSkins: ['classic', 'mochi-star'], skin: 'classic', interactions: 1, createdAt: 1 }],
    })
    const m = mergeSnapshots(a, b) as any
    const w = m.wrongQuestions.find((x: any) => x.id === 'w1')
    expect(w.errorCount).toBe(3)
    expect(w.mastered).toBe(false) // 任一方未掌握 → 未掌握
    expect(m.rewardLedger.length).toBe(2)
    expect(m.rewardLedger.reduce((s: number, e: any) => s + e.delta, 0)).toBe(10) // 余额由流水重算，不重复
    const day = m.rewardDays.find((x: any) => x.date === d)
    expect(day.answerIds.sort()).toEqual(['q1', 'q2'])
    expect(day.reviewedIds).toContain('q9')
    expect(day.earned).toBe(10)
    expect(Object.keys(day.claimed).sort()).toEqual(['answer10', 'checkin'])
    // 宠物经验取大不倒退、皮肤并集
    expect(m.pets[0].exp).toBe(50)
    expect(m.pets[0].unlockedSkins).toContain('mochi-star')
  })
  it('签到同一日期只保留一条；同一宠物经验不会倒退；appMeta 收藏按 id 合并', () => {
    const m = mergeSnapshots(
      base({ appMeta: [{ key: 'favorites', value: [{ id: 'f1', kind: 'question', refId: 'q1', title: 't1', createdAt: 1 }] }] }),
      base({ appMeta: [{ key: 'favorites', value: [{ id: 'f2', kind: 'question', refId: 'q2', title: 't2', createdAt: 2 }] }] }),
    ) as any
    const favs = m.appMeta.find((x: any) => x.key === 'favorites').value
    expect(favs.map((f: any) => f.id).sort()).toEqual(['f1', 'f2'])
  })
})

describe('同步状态与未登录降级', () => {
  it('未配置云端时：getSyncState configured=false；syncNow 返回不可用提示；不报错不丢数据', async () => {
    const st = await getSyncState()
    expect(st.configured).toBe(false)
    expect(st.loggedIn).toBe(false)
    const r = await syncNow()
    expect(r.ok).toBe(false)
    expect(r.message).toContain('未登录云端账号')
    const c = await addCourse({ name: '同步课' })
    await addQuestion({ courseId: c.id, type: 'single', content: '同步测试题目', options: ['A', 'B'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const cmp = await compareWithCloud()
    expect(cmp.diff.local.courses).toBe(1)
    expect(cmp.cloud).toBeNull()
    await expect(pushLocalToCloud()).rejects.toThrow(/云端/)
    await expect(pullCloudToLocal().catch((e) => { throw e })).rejects.toThrow(/云端|云端账号/)
  })
})
