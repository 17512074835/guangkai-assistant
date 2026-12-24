import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { db as appDb, addCourse, addQuestion, submitAnswer, startRound, startExam, exportAll, importBackup } from './index'
import {
  runQualityAudit, effectiveQuality, editQuestionWithHistory, listQuestionEdits, undoQuestionEdit, restoreQuestionSnapshot,
  markQuestionOk, addFeedback, listFeedback, resolveFeedback, saveLookup, adoptSuggestion, dismissLookup,
  listPendingReviews, loadQualityStats, findSearchCandidates, latestLookup,
} from './quality'
import { inspectAll, summarizeAudit } from '../lib/quality'
import { normalizeAnswerForType, extractAnswers, analyzeResults, aiReview, conservativeConfidence, buildLookupQuery, lookupQuestion, matchScore, looksLikeQuestion } from '../lib/lookup'
import type { Question } from './types'
import type { LookupRecord } from './quality-types'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements, appDb.pets, appDb.chests, appDb.challenges, appDb.mapProgress, appDb.adventureMeta, appDb.questionEdits, appDb.userFeedback, appDb.lookups, appDb.qualityMeta, appDb.appMeta, appDb.meta] as any

async function reset() {
  const t = T()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
  if (typeof (globalThis as any).localStorage !== 'undefined') (globalThis as any).localStorage.clear()
}
beforeEach(reset)

function q(id: string, patch: Partial<Question> = {}): Question {
  return {
    id, courseId: 'c1', type: 'single', content: '这是一道正常的单选题题目内容', options: ['选项甲内容', '选项乙内容', '选项丙内容', '选项丁内容'],
    correctAnswer: 'A', explanation: '解析内容', source: '测试题库', verificationStatus: 'source-answer', createdAt: 1, updatedAt: 1, ...patch,
  }
}

describe('体检引擎 inspectAll：截图案例与各类异常', () => {
  it('截图案例「专家判断法」选项为 B、D 且无答案 → 选项异常（且不凭空补全）', () => {
    const target = q('qx', { content: '人力资源需求预测方法中的专家判断法又称（ ）。', options: ['B', 'D'], correctAnswer: '', verificationStatus: 'unverified', explanation: '' })
    const res = inspectAll([target]).get('qx')!
    expect(res.issues.map((i) => i.issue)).toContain('options-letter-only')
    expect(res.issues.map((i) => i.issue)).toContain('answer-empty')
    expect(res.suggested).toBe('options-abnormal')
    expect(res.blocked).toBe(true)
    // 不修改原题、不编造选项
    expect(target.options).toEqual(['B', 'D'])
    expect(target.correctAnswer).toBe('')
  })

  it('题干为空/过短/乱码、选项空/重复/不足、答案越界/格式、解析冲突、重复全部能检出', () => {
    const list: Question[] = [
      q('a', { content: '' }),
      q('b', { content: '短' }),
      q('c', { content: '正常题干内容' + '�' }),
      q('d', { options: ['一个', ''] }),
      q('e', { options: ['相同选项内容', '相同选项内容'] }),
      q('f', { options: ['唯一选项内容'] }),
      q('g', { options: ['甲选项内容', '乙选项内容'], correctAnswer: 'D' }),
      q('h', { correctAnswer: 'X9' }),
      q('i', { content: '解析冲突题题目内容', correctAnswer: 'A', explanation: '所以正确答案是：C' }),
      q('j', { content: '重复题干内容测试' }),
      q('k', { content: '重复题干内容测试' }),
      q('m', { type: 'judge', content: '判断题干内容测试', options: [], correctAnswer: '也许' }),
      q('n', { content: '这是一道用于测试高度相似题目的共同开头前缀 结尾甲', explanation: '', source: '', options: ['甲', '乙', '丙'] }),
      q('o', { content: '这是一道用于测试高度相似题目的共同开头前缀 结尾乙', options: ['甲', '乙', '丙'] }),
    ]
    const r = inspectAll(list)
    const issues = (id: string) => r.get(id)!.issues.map((i) => i.issue)
    expect(issues('a')).toContain('stem-empty')
    expect(issues('b')).toContain('stem-short')
    expect(issues('c')).toContain('stem-garbled')
    expect(issues('d')).toContain('options-empty')
    expect(issues('e')).toContain('options-dup')
    expect(issues('f')).toContain('options-few')
    expect(issues('g')).toContain('answer-out-of-range')
    expect(issues('h')).toContain('answer-format')
    expect(issues('i')).toContain('explain-mismatch')
    expect(issues('j')).toContain('duplicate-exact')
    expect(issues('k')).toContain('duplicate-exact')
    expect(issues('m')).toContain('answer-format')
    expect(issues('n')).toContain('source-empty')
    expect(issues('o')).toContain('duplicate-similar')
    expect(r.get('j')!.suggested).toBe('suspected-dup')
  })

  it('解析为空不算异常（只统计 explainMissing），答案待核实为 pending-verify 且不 blocked', () => {
    const t = q('p', { content: '一道没有解析的题目内容', explanation: '' })
    const u = q('u', { content: '一道答案待核实的题目内容', correctAnswer: '', verificationStatus: 'unverified' })
    const r = inspectAll([t, u])
    expect(r.get('p')!.suggested).toBe('normal')
    expect(r.get('u')!.suggested).toBe('pending-verify')
    expect(r.get('u')!.blocked).toBe(false)
    const rep = summarizeAudit([t, u], r)
    expect(rep.explainMissing).toBe(1)
    expect(rep.pendingCount).toBe(1)
    expect(rep.blockedCount).toBe(0)
  })
})

describe('质量状态与题库数据：落库、隔离、旧数据兼容', () => {
  it('runQualityAudit 把异常状态写入题目，人工 manual-ok 不被覆盖；不改答案/选项', async () => {
    const c = await addCourse({ name: '质量课' })
    const good = await addQuestion({ courseId: c.id, type: 'single', content: '正常单选题题目内容是什么', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '解析', source: 't', verificationStatus: 'source-answer' })
    const bad = await addQuestion({ courseId: c.id, type: 'single', content: '专家判断法又称什么（ ）', options: ['B', 'D'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'unverified' })
    const r = await runQualityAudit()
    expect(r.total).toBe(2)
    expect(r.abnormal).toBe(1)
    const badAfter = (await appDb.questions.get(bad.id))!
    expect(badAfter.qualityStatus).toBe('options-abnormal')
    expect(badAfter.options).toEqual(['B', 'D']) // 不改题库内容
    expect(badAfter.correctAnswer).toBe('')
    expect((await appDb.questions.get(good.id))!.qualityStatus).toBe('normal')
    // 人工确认无误 → 再巡检不覆盖
    await markQuestionOk(bad.id)
    expect(effectiveQuality((await appDb.questions.get(bad.id))!)).toBe('manual-ok')
    await runQualityAudit()
    expect(await appDb.questions.get(bad.id)).toBeTruthy()
    const again = (await appDb.questions.get(bad.id))!
    expect(again.qualityStatus).toBe('manual-ok')
  })

  it('随机刷题与模拟考试排除已标记损坏的题，但题目仍保留在题库', async () => {
    const c = await addCourse({ name: '隔离课' })
    const good = await addQuestion({ courseId: c.id, type: 'single', content: '正常题目内容一', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const bad = await addQuestion({ courseId: c.id, type: 'single', content: '损坏题目内容二（ ）', options: ['B', 'D'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'unverified' })
    // 标记隔离
    await appDb.questions.put({ ...bad, qualityStatus: 'options-abnormal' })
    const { round } = await startRound(c.id)
    expect(round.questionIds).toEqual([good.id])
    const { exam } = await startExam({ courseId: c.id, questionCount: 10 })
    expect(exam.questionIds).toEqual([good.id])
    expect(await appDb.questions.count()).toBe(2) // 没删
    void bad
  })

  it('待核实题（pending-verify）可练习但按 pending 不判分、不进错题本', async () => {
    const c = await addCourse({ name: '待核实课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '待核实题目的内容', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'unverified' })
    await appDb.questions.put({ ...q1, qualityStatus: 'pending-verify' })
    const res = await submitAnswer({ courseId: c.id, questionId: q1.id, userAnswer: 'A' })
    expect(res.result).toBe('pending')
    expect(await appDb.wrongQuestions.count()).toBe(0)
    const hist = await appDb.answerHistory.toArray()
    expect(hist[0].pending).toBe(true)
  })
})

describe('编辑留痕与恢复', () => {
  it('editQuestionWithHistory 保存前后快照；undo 恢复原答案；历史可查', async () => {
    const c = await addCourse({ name: '编辑课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '原始题干内容', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const { edit } = await editQuestionWithHistory(q1.id, { correctAnswer: 'B', content: '修正后的题干内容', explanation: '新解析' }, { reason: '人工修正答案' })
    const after = (await appDb.questions.get(q1.id))!
    expect(after.correctAnswer).toBe('B')
    expect(after.content).toBe('修正后的题干内容')
    expect(after.originalAnswer).toBe('A')
    expect(edit.before.correctAnswer).toBe('A')
    expect(edit.after.correctAnswer).toBe('B')
    expect(await listQuestionEdits(q1.id)).toHaveLength(1)
    // 撤销
    await undoQuestionEdit(edit.id)
    const back = (await appDb.questions.get(q1.id))!
    expect(back.correctAnswer).toBe('A')
    expect(back.content).toBe('原始题干内容')
    expect(back.explanation).toBe('')
    // 历史里保留两条（修改 + 恢复）
    expect(await listQuestionEdits(q1.id)).toHaveLength(2)
  })

  it('restoreQuestionSnapshot 可恢复指定快照；无修改时抛错', async () => {
    const c = await addCourse({ name: '恢复课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '恢复测试题干', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    await editQuestionWithHistory(q1.id, { correctAnswer: 'C' }, { reason: '改成 C' })
    await restoreQuestionSnapshot(q1.id, { content: q1.content, options: q1.options, correctAnswer: 'A', explanation: '', verificationStatus: 'source-answer', source: q1.source, qualityStatus: 'normal' }, '恢复 A')
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('A')
    await expect(editQuestionWithHistory(q1.id, {}, { reason: '无变化' })).rejects.toThrow(/没有修改任何内容/)
  })
})

describe('用户纠错反馈', () => {
  it('addFeedback 持久化；resolveFeedback 改状态；不修改题目', async () => {
    const c = await addCourse({ name: '反馈课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '反馈测试题目内容', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const fb = await addFeedback({ questionId: q1.id, courseId: c.id, type: 'answer-wrong', content: '答案应该是 B' })
    expect(fb.status).toBe('open')
    expect(await listFeedback(q1.id)).toHaveLength(1)
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('A') // 题目未被改
    await resolveFeedback(fb.id, 'resolved')
    expect((await listFeedback(q1.id))[0].status).toBe('resolved')
  })
})

describe('联网搜题分析（确定性，不调用网络）', () => {
  it('normalizeAnswerForType：单选/多选/判断/简答', () => {
    const s = q('x')
    expect(normalizeAnswerForType(s, 'a')).toBe('A')
    expect(normalizeAnswerForType(s, 'CA')).toBe('') // 单选多字母 → 不合法
    expect(normalizeAnswerForType({ type: 'multiple', options: ['a', 'b', 'c'] }, 'c,a')).toBe('AC')
    expect(normalizeAnswerForType(s, 'E')).toBe('') // 越界（本题只有 4 个选项）
    expect(normalizeAnswerForType({ type: 'judge', options: [] }, '正确')).toBe('对')
    expect(normalizeAnswerForType({ type: 'judge', options: [] }, '不算')).toBe('')
    expect(normalizeAnswerForType({ type: 'short', options: [] }, '一段文字')).toBe('一段文字')
  })

  it('extractAnswers 只识别明确的答案标记', () => {
    expect(extractAnswers('题目…答案：A')).toEqual(['A'])
    expect(extractAnswers('正确答案：B、C')).toEqual(['B、C'])
    expect(extractAnswers('没有任何答案标记的普通文字')).toEqual([])
  })

  it('多来源一致 → cross/medium；单一来源 → single/low；冲突 → disputed/conflict；无答案 → unverified/none', () => {
    const target = q('t', { content: '人力资源需求预测方法中的专家判断法又称（ ）。', options: ['A. 德尔菲法', 'B. 回归分析法', 'C. 趋势外推法', 'D. 比率分析法'], correctAnswer: '' })
    const snippet = '人力资源需求预测方法中的专家判断法又称德尔菲法。答案：A'
    const one = analyzeResults(target, [{ title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://example.com/1', snippet }])
    expect(one.verdict).toBe('single')
    expect(one.suggestedAnswer).toBe('A')
    expect(one.confidence).toBe('low')
    const two = analyzeResults(target, [
      { title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://example.edu.cn/1', snippet },
      { title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://example.com/2', snippet: '专家判断法又称为德尔菲法，答案：A' },
    ])
    expect(two.verdict).toBe('cross')
    expect(two.suggestedAnswer).toBe('A')
    expect(two.confidence).toBe('medium')
    const conflict = analyzeResults(target, [
      { title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://a.com/1', snippet: '答案：A' },
      { title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://b.com/2', snippet: '答案：B' },
    ])
    expect(conflict.verdict).toBe('disputed')
    expect(conflict.confidence).toBe('conflict')
    const none = analyzeResults(target, [])
    expect(none.verdict).toBe('unverified')
    expect(none.confidence).toBe('none')
    expect(none.suggestedAnswer).toBe('')
  })

  it('不匹配题目的搜索结果被识别（matchScore 低）', () => {
    const target = q('t', { content: '人力资源需求预测方法中的专家判断法又称（ ）。', options: ['A. 德尔菲法内容', 'B. 回归分析内容'] })
    const score = matchScore(target, '完全无关的另一道数学题，答案：A')
    expect(score).toBeLessThan(0.22)
    expect(looksLikeQuestion(target, '完全无关的另一道数学题，答案：A')).toBe(false)
    expect(looksLikeQuestion(target, '人力资源需求预测方法中的专家判断法又称（ ） 答案：A')).toBe(true)
  })

  it('buildLookupQuery 使用完整题干 + 选项 + 课程名', () => {
    const s = buildLookupQuery({ content: '以下哪项不属于传授培训法？', options: ['角色扮演法', '案例分析法', '讲授法', '游戏法'] }, '人力资源')
    expect(s).toContain('以下哪项不属于传授培训法')
    expect(s).toContain('角色扮演法')
    expect(s).toContain('人力资源')
    expect(s).toContain('答案')
  })

  it('aiReview：未配置 DeepSeek Key 时降级 ran=false，不影响确定性结果', async () => {
    const target = q('t')
    const outcome = analyzeResults(target, [])
    const r = await aiReview(target, outcome, '课程')
    expect(r.ran).toBe(false)
    expect(r.reasoning).toContain('未配置')
  })

  it('conservativeConfidence 取更保守值', () => {
    expect(conservativeConfidence('high', 'medium')).toBe('medium')
    expect(conservativeConfidence('medium', 'high')).toBe('medium')
    expect(conservativeConfidence('low', 'high')).toBe('low')
    expect(conservativeConfidence('high', 'conflict')).toBe('conflict')
    expect(conservativeConfidence('high', 'none')).toBe('none')
  })

  it('lookupQuestion 走 webSearch（mock fetch）只返回记录，不写题目也不写库', async () => {
    const c = await addCourse({ name: '搜题课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '人力资源需求预测方法中的专家判断法又称（ ）。', options: ['德尔菲法内容', '回归分析内容', '趋势外推内容', '比率分析内容'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'unverified' })
    const orig = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({ results: [
      { title: '人力资源需求预测方法中的专家判断法又称（ ）', url: 'https://example.edu.cn/x', content: '人力资源需求预测方法中的专家判断法又称德尔菲法。答案：A' },
    ] }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as any
    try {
      const rec = await lookupQuestion(q1, { courseName: '人力资源', now: 1700000000000, searchSettings: { provider: 'searxng', apiKey: '', endpoint: 'https://searxng.world' } })
      expect(rec.suggestedAnswer).toBe('A')
      expect(rec.confidence).toBe('medium') // official 单来源 → medium
      expect(rec.ai.ran).toBe(false)
      expect(rec.originalAnswer).toBe('')
      // 题目未被修改
      expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('')
      // 没有自动写库
      expect(await appDb.lookups.count()).toBe(0)
    } finally { globalThis.fetch = orig }
  })
})

describe('人工确认才写入 + 原答案保护与恢复', () => {
  it('adoptSuggestion 需要 confirm=true；写入后保留原答案、来源、确认时间，可恢复原答案', async () => {
    const c = await addCourse({ name: '确认课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '确认测试题目', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const rec: LookupRecord = {
      id: 'lk1', questionId: q1.id, courseId: c.id, at: 1700000000000, query: 'q', provider: 'searxng', verdict: 'single', suggestedAnswer: 'B',
      summary: '仅 1 个来源给出答案 B', sources: [{ title: '来源1', url: 'https://example.com', kind: 'other', answer: 'B', snippet: 's', matchScore: 0.8, differs: true }],
      originalAnswer: 'A', ai: { ran: true, reasoning: 'AI 认为 B 更合理', confidence: 'low', suggestedAnswer: 'B' }, confidence: 'low',
    }
    await saveLookup(rec)
    // 未确认前：题库未变
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('A')
    // 拒绝未经确认的调用
    await expect(adoptSuggestion({ questionId: q1.id, newAnswer: 'B', reason: 'x', confirm: false as any })).rejects.toThrow(/明确确认/)
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('A')
    // 用户点击确认
    const { edit } = await adoptSuggestion({ questionId: q1.id, newAnswer: 'B', reason: '人工确认采用联网搜索建议答案', lookupId: 'lk1', sourceNote: '来源1 https://example.com', confirm: true })
    const after = (await appDb.questions.get(q1.id))!
    expect(after.correctAnswer).toBe('B')
    expect(after.verificationStatus).toBe('user-confirmed')
    expect(after.qualityStatus).toBe('normal')
    expect(after.originalAnswer).toBe('A')
    expect(after.answerHistory?.length).toBe(1)
    expect(after.answerHistory![0].from).toBe('A')
    expect(after.answerHistory![0].to).toBe('B')
    expect(after.qualityNote).toContain('来源1')
    expect(edit.kind).toBe('adopt-suggestion')
    expect(edit.before.correctAnswer).toBe('A')
    expect(edit.after.correctAnswer).toBe('B')
    expect(edit.confirmedAt).toBeGreaterThan(0)
    const lk = await latestLookup(q1.id)
    expect(lk!.adopted).toBe(true)
    expect(lk!.adoptedAt).toBeGreaterThan(0)
    // 恢复原答案
    await undoQuestionEdit(edit.id)
    const back = (await appDb.questions.get(q1.id))!
    expect(back.correctAnswer).toBe('A')
    expect(back.originalAnswer).toBe('A')
  })

  it('没搜到答案时不能采用（无建议答案不会写入）', async () => {
    const c = await addCourse({ name: '无答案课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '没有任何来源的题目', options: ['甲内容', '乙内容'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'unverified' })
    const latest = await latestLookup(q1.id)
    expect(latest).toBeUndefined()
    // adoptSuggestion 空答案抛错
    await expect(adoptSuggestion({ questionId: q1.id, newAnswer: '   ', reason: 'x', confirm: true })).rejects.toThrow(/答案不能为空/)
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('')
  })

  it('listPendingReviews / dismissLookup / loadQualityStats 统计真实', async () => {
    const c = await addCourse({ name: '统计课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '统计测试题目一', options: ['甲内容', '乙内容'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'unverified' })
    const q2 = await addQuestion({ courseId: c.id, type: 'single', content: '统计测试题目二', options: ['甲内容', '乙内容'], correctAnswer: 'A', explanation: '解析', source: 't', verificationStatus: 'source-answer' })
    await saveLookup({ id: 'lk_a', questionId: q1.id, courseId: c.id, at: 1000, query: 'q', provider: 'searxng', verdict: 'single', suggestedAnswer: 'A', summary: 's', sources: [], originalAnswer: '', ai: { ran: false, reasoning: '' }, confidence: 'low' })
    await addFeedback({ questionId: q2.id, courseId: c.id, type: 'explain-wrong', content: '解析有问题' })
    const pending = await listPendingReviews()
    expect(pending.map((p) => p.question.id)).toEqual([q1.id])
    const stats = await loadQualityStats()
    expect(stats.total).toBe(2)
    expect(stats.feedbackOpen).toBe(1)
    expect(stats.awaitingReview).toBe(1)
    expect(stats.searchDone).toBe(1)
    expect(stats.answerMissing).toBe(1)
    await dismissLookup('lk_a')
    expect((await listPendingReviews()).length).toBe(0)
    const stats2 = await loadQualityStats()
    expect(stats2.awaitingReview).toBe(0)
    const cands = findSearchCandidates([q1, q2])
    expect(cands.some((x) => x.questionId === q1.id && x.reason === 'no-answer')).toBe(true)
    expect(cands.some((x) => x.questionId === q2.id)).toBe(true) // source-answer 属低可信度候选
  })
})

describe('v6 备份与旧备份兼容', () => {
  it('导出 v6 含质量相关表，清空后导入恢复；v5 旧备份可导入', async () => {
    const c = await addCourse({ name: '备份质量课' })
    const q1 = await addQuestion({ courseId: c.id, type: 'single', content: '备份质量题目', options: ['甲内容', '乙内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    await editQuestionWithHistory(q1.id, { correctAnswer: 'B' }, { reason: '改 B' })
    await addFeedback({ questionId: q1.id, courseId: c.id, type: 'answer-wrong', content: 'feedback' })
    await saveLookup({ id: 'lk_b', questionId: q1.id, courseId: c.id, at: 2000, query: 'q', provider: 'searxng', verdict: 'single', suggestedAnswer: 'C', summary: 's', sources: [], originalAnswer: 'B', ai: { ran: false, reasoning: '' }, confidence: 'low' })
    const backup = await exportAll()
    expect(backup.version).toBe(7)
    expect(backup.questionEdits?.length).toBe(1)
    expect(backup.userFeedback?.length).toBe(1)
    expect(backup.lookups?.length).toBe(1)
    expect(backup.questions.find((x) => x.id === q1.id)!.correctAnswer).toBe('B')
    await reset()
    const r = await importBackup(backup)
    expect(r.addedQuestionEdits).toBe(1)
    expect(r.addedUserFeedback).toBe(1)
    expect(r.addedLookups).toBe(1)
    expect((await appDb.questions.get(q1.id))!.correctAnswer).toBe('B')
    expect(await appDb.questionEdits.count()).toBe(1)
    // v5 旧备份（无质量表字段）导入
    const old = { ...backup, version: 5 } as any
    delete old.questionEdits; delete old.userFeedback; delete old.lookups; delete old.qualityMeta
    await reset()
    const r2 = await importBackup(old)
    expect(r2.addedCourses).toBe(1)
    expect(r2.addedQuestions).toBe(1)
  })
})

describe('未巡检也要隔离结构损坏题（快速结构检测）', () => {
  it('选项只有字母 B/D 的题不进入随机抽题与模拟考试，即使从未运行巡检', async () => {
    const c = await addCourse({ name: '结构损坏课' })
    const good = await addQuestion({ courseId: c.id, type: 'single', content: '结构正常的题目内容一', options: ['甲内容', '乙内容', '丙内容', '丁内容'], correctAnswer: 'A', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const bad = await addQuestion({ courseId: c.id, type: 'single', content: '结构损坏的题目内容二（ ）', options: ['B', 'D'], correctAnswer: '', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const { round } = await startRound(c.id)
    expect(round.questionIds).toEqual([good.id])
    const { exam } = await startExam({ courseId: c.id, questionCount: 10 })
    expect(exam.questionIds).toEqual([good.id])
    expect(await appDb.questions.count()).toBe(2)
    void bad
  })
  it('正常题不被结构检测误伤（选项为短数字也算正常）', async () => {
    const c = await addCourse({ name: '数字选项课' })
    const good = await addQuestion({ courseId: c.id, type: 'single', content: '数字选项的正常题目', options: ['36', '3', '300', '30'], correctAnswer: 'D', explanation: '', source: 't', verificationStatus: 'source-answer' })
    const { round } = await startRound(c.id)
    expect(round.questionIds).toEqual([good.id])
  })
})