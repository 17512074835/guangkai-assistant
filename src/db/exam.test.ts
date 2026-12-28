import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import {
  addCourse, addQuestion, startExam, saveExamAnswers, submitExam, gradeExamText, listExams,
  exportAll, importBackup, db as appDb, changeAnswer, toggleWrongStar, reopenWrongQuestion,
  saveVerificationRecord, latestVerification, adoptVerification, savePlatformAnswer, listPlatformAnswers, getQuestionAnswerHistory,
  submitAnswer,
} from './index'
import type { VerificationRecord } from './types'

const T = () => [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements] as any

async function reset() {
  const t = T()
  await (appDb.transaction as any)('rw', t, async () => { for (const x of t) await x.clear() })
}
beforeEach(reset)

async function mkQ(courseId: string, n: number, extra: Partial<{ type: any; options: string[]; correctAnswer: string; verificationStatus: any; content: string }> = {}) {
  return addQuestion({
    courseId, type: extra.type ?? 'single',
    content: extra.content ?? `考试题 ${n}`,
    options: extra.options ?? ['甲', '乙', '丙', '丁'],
    correctAnswer: extra.correctAnswer ?? 'B',
    explanation: '', source: 'test', verificationStatus: extra.verificationStatus ?? 'source-answer',
  })
}

describe('模拟考试', () => {
  it('抽题只来自当前科目，默认最多 50 题，不重复', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    for (let i = 1; i <= 60; i++) await mkQ(a.id, i)
    for (let i = 1; i <= 10; i++) await mkQ(b.id, i)
    const { exam } = await startExam({ courseId: a.id })
    expect(exam.questionIds.length).toBe(50)
    expect(new Set(exam.questionIds).size).toBe(50)
    const bIds = new Set(await appDb.questions.where('courseId').equals(b.id).primaryKeys())
    expect(exam.questionIds.some((id) => bIds.has(id))).toBe(false)
    // 不足 50 抽全部
    const { exam: e2 } = await startExam({ courseId: b.id })
    expect(e2.questionIds.length).toBe(10)
    // 保留 exam 历史
    expect((await listExams(a.id)).length).toBe(1)
  })

  it('交卷前不判分、不写答题记录；交卷后统一判分、正确率与错题本正确', async () => {
    const a = await addCourse({ name: '课程A' })
    const q1 = await mkQ(a.id, 1, { correctAnswer: 'B' })
    const q2 = await mkQ(a.id, 2, { type: 'multiple', correctAnswer: 'AC', options: ['一', '二', '三', '四'] })
    const q3 = await mkQ(a.id, 3, { type: 'judge', correctAnswer: '对', options: [] })
    const q4 = await mkQ(a.id, 4, { correctAnswer: 'A', verificationStatus: 'unverified' }) // 待核实
    const { exam } = await startExam({ courseId: a.id, questionCount: 10 })
    expect(exam.questionIds).toHaveLength(4)
    // 考试中保存草稿
    await saveExamAnswers(exam.id, {
      [q1.id]: { answer: 'B' },
      [q2.id]: { answer: 'CA' }, // 顺序无关，应算对
      [q3.id]: { answer: '错', flagged: true }, // 错
      [q4.id]: { answer: 'A' }, // 待核实不判分
    })
    expect(await appDb.answerHistory.count()).toBe(0)
    expect(await appDb.wrongQuestions.count()).toBe(0)
    const sum = await submitExam(exam.id)
    expect(sum.total).toBe(4)
    expect(sum.answered).toBe(4)
    expect(sum.correct).toBe(2)
    expect(sum.wrong).toBe(1)
    expect(sum.pending).toBe(1)
    expect(sum.rate).toBe(67) // 2/3
    const saved = await appDb.exams.get(exam.id)
    expect(saved?.status).toBe('finished')
    expect(saved?.results?.length).toBe(4)
    expect(saved?.results?.find((r) => r.questionId === q1.id)?.status).toBe('correct')
    expect(saved?.results?.find((r) => r.questionId === q4.id)?.status).toBe('pending')
    expect(await appDb.answerHistory.count()).toBe(3) // 待核实不写答题记录
    const wrongs = await appDb.wrongQuestions.toArray()
    expect(wrongs.length).toBe(1)
    expect(wrongs[0].questionId).toBe(q3.id)
    expect(wrongs[0].errorCount).toBe(1)
    // 重复交卷幂等
    const sum2 = await submitExam(exam.id)
    expect(sum2.correct).toBe(2)
    expect(await appDb.answerHistory.count()).toBe(3)
  })

  it('未作答算错并进入错题本；简答/填空交卷后等待人工自评', async () => {
    const a = await addCourse({ name: '课程A' })
    const q1 = await mkQ(a.id, 1, { correctAnswer: 'B' })
    const q2 = await mkQ(a.id, 2, { type: 'short', options: [], correctAnswer: '参考答案文字' })
    const q3 = await mkQ(a.id, 3, { type: 'fill', options: [], correctAnswer: '参考答案文字' })
    const { exam } = await startExam({ courseId: a.id })
    await saveExamAnswers(exam.id, { [q1.id]: { answer: '' }, [q2.id]: { answer: '我的简答' }, [q3.id]: { answer: '我的填空' } })
    const sum = await submitExam(exam.id)
    expect(sum.wrong).toBe(1) // 未作答
    expect(sum.pending).toBe(2) // 两道等自评
    expect(await appDb.answerHistory.count()).toBe(1) // 只有未作答题写入了记录
    // 自评：简答答对、填空答错
    await gradeExamText(exam.id, q2.id, 'correct')
    await gradeExamText(exam.id, q3.id, 'wrong')
    const saved = await appDb.exams.get(exam.id)
    const s2 = saved?.results ?? []
    expect(s2.find((r) => r.questionId === q2.id)?.status).toBe('correct')
    expect(s2.find((r) => r.questionId === q3.id)?.status).toBe('wrong')
    expect(s2.find((r) => r.questionId === q2.id)?.selfGrade).toBe('correct')
    expect(await appDb.answerHistory.count()).toBe(3)
    // 再次自评不重复记账
    await gradeExamText(exam.id, q2.id, 'wrong')
    expect(await appDb.answerHistory.count()).toBe(3)
    const wrongs = await appDb.wrongQuestions.toArray()
    expect(new Set(wrongs.map((w) => w.questionId))).toEqual(new Set([q1.id, q3.id]))
  })

  it('超过考试时长自动交卷：用时封顶为设定时长', async () => {
    const a = await addCourse({ name: '课程A' })
    await mkQ(a.id, 1, { correctAnswer: 'B' })
    const { exam } = await startExam({ courseId: a.id, durationMinutes: 5 })
    await appDb.exams.put({ ...exam, startedAt: Date.now() - 10 * 60000 })
    await saveExamAnswers(exam.id, { [exam.questionIds[0]]: { answer: 'B' } })
    const sum = await submitExam(exam.id, { autoSubmit: true })
    expect(sum.elapsedMs).toBe(5 * 60000)
    expect(sum.correct).toBe(1)
    const saved = await appDb.exams.get(exam.id)
    expect(saved?.elapsedMs).toBe(5 * 60000)
    expect(saved?.status).toBe('finished')
  })
})

describe('错题收藏 / 重测已掌握', () => {
  it('收藏、重新开放已掌握错题并保留历史错误记录', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, { correctAnswer: 'B' })
    await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' }) // 错
    let w = (await appDb.wrongQuestions.toArray())[0]
    expect(w.errorCount).toBe(1)
    const starred = await toggleWrongStar(w.id)
    expect(starred.starred).toBe(true)
    // v1.4.3：连续答对 5 次才掌握
    for (let i = 0; i < 5; i++) await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'B' })
    w = (await appDb.wrongQuestions.toArray())[0]
    expect(w.mastered).toBe(true)
    expect(w.errorCount).toBe(1) // 历史错误次数保留
    expect(w.starred).toBe(true)
    await reopenWrongQuestion(w.id)
    w = (await appDb.wrongQuestions.toArray())[0]
    expect(w.mastered).toBe(false)
    expect(w.errorCount).toBe(1)
    // 历史答题情况可查（1 错 + 5 对 = 6 条，倒序）
    const hist = await getQuestionAnswerHistory(a.id, q.id)
    expect(hist.length).toBe(6)
    expect(hist[0].isCorrect).toBe(true)
    expect(hist[hist.length - 1].isCorrect).toBe(false)
  })
})

describe('答案核查：不自动覆盖、保留历史、平台最高优先级', () => {
  it('保存核查记录不改变题目；用户确认采用后才修改答案并保留原答案与历史', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, { correctAnswer: 'A', verificationStatus: 'source-answer' })
    const rec: VerificationRecord = {
      id: 'vr_test', questionId: q.id, courseId: a.id, checkedAt: 1, verdict: 'cross',
      originalAnswer: 'A', suggestedAnswer: 'B', summary: '2 个来源一致给出 B',
      sources: [{ title: 's1', url: 'https://x', kind: 'other', answer: 'B', snippet: '' }, { title: 's2', url: 'https://y', kind: 'other', answer: 'B', snippet: '' }],
      mode: 'single',
    }
    await saveVerificationRecord(rec)
    expect((await appDb.questions.get(q.id))?.correctAnswer).toBe('A') // 未确认，不改题
    const latest = await latestVerification(q.id)
    expect(latest?.verdict).toBe('cross')
    // 未确认不能采用
    await expect(adoptVerification(rec, false as any)).rejects.toThrow()
    const updated = await adoptVerification(rec, true)
    expect(updated.correctAnswer).toBe('B')
    expect(updated.originalAnswer).toBe('A')
    expect(updated.verificationStatus).toBe('cross-checked')
    expect(updated.answerHistory?.length).toBe(1)
    expect(updated.answerHistory?.[0]).toMatchObject({ from: 'A', to: 'B', action: 'adopt-check' })
    expect((await latestVerification(q.id))?.adopted).toBe(true)
  })

  it('平台公布答案：保存后标记为平台确认，优先级最高，重复采用保留完整历史', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, { correctAnswer: 'B' })
    const rec = await savePlatformAnswer({ questionId: q.id, courseId: a.id, answer: 'C', note: '平台公布的标准答案截图' })
    let cur = (await appDb.questions.get(q.id))!
    expect(cur.correctAnswer).toBe('C')
    expect(cur.verificationStatus).toBe('platform-confirmed')
    expect(cur.originalAnswer).toBe('B')
    expect(cur.answerHistory?.[0].action).toBe('adopt-platform')
    expect((await listPlatformAnswers(q.id)).length).toBe(1)
    // 再次采用平台另一个答案
    await savePlatformAnswer({ questionId: q.id, courseId: a.id, answer: 'D', note: '更正后的公布答案' })
    cur = (await appDb.questions.get(q.id))!
    expect(cur.correctAnswer).toBe('D')
    expect(cur.originalAnswer).toBe('B') // 最初原答案仍在
    expect(cur.answerHistory?.length).toBe(2)
    expect(rec.id).toBeTruthy()
  })

  it('人工改答案也会记录修改历史', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, { correctAnswer: 'A' })
    const u = await changeAnswer(q.id, { to: 'C', action: 'manual-edit', note: '人工订正' })
    expect(u.correctAnswer).toBe('C')
    expect(u.originalAnswer).toBe('A')
    expect(u.answerHistory?.length).toBe(1)
    // 改成相同答案不新增历史
    await changeAnswer(q.id, { to: 'C', action: 'manual-edit', note: '再次保存' })
    const cur = (await appDb.questions.get(q.id))!
    expect(cur.answerHistory?.length).toBe(1)
  })
})

describe('备份恢复（含 v3 新数据）', () => {
  it('模拟考试、核查记录、平台答案、修改历史、收藏标记全部往返', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, { correctAnswer: 'A' })
    const q2 = await mkQ(a.id, 2, { correctAnswer: 'B' })
    const { exam } = await startExam({ courseId: a.id, durationMinutes: 30 })
    await saveExamAnswers(exam.id, { [q.id]: { answer: 'A' }, [q2.id]: { answer: 'A', flagged: true } })
    await submitExam(exam.id)
    await savePlatformAnswer({ questionId: q.id, courseId: a.id, answer: 'B', note: '平台公布正确答案' })
    await saveVerificationRecord({ id: 'vr_1', questionId: q2.id, courseId: a.id, checkedAt: 2, verdict: 'single', originalAnswer: 'B', suggestedAnswer: 'B', summary: 's', sources: [], mode: 'single' })
    const w = (await appDb.wrongQuestions.toArray())[0]
    await toggleWrongStar(w.id)
    const backup = await exportAll()
    expect(backup.version).toBe(7)
    expect(backup.exams?.length).toBe(1)
    expect(backup.verifications?.length).toBe(2) // 平台答案也会写核查历史
    expect(backup.platformAnswers?.length).toBe(1)
    await reset()
    const r = await importBackup(backup)
    expect(r.addedCourses).toBe(1)
    expect(r.addedQuestions).toBe(2)
    expect(r.addedExams).toBe(1)
    expect(r.addedVerifications).toBe(2)
    expect(r.addedPlatformAnswers).toBe(1)
    const ex = (await appDb.exams.toArray())[0]
    expect(ex.results?.length).toBe(2)
    expect(ex.answers?.[q2.id]?.flagged).toBe(true)
    const qq = (await appDb.questions.get(q.id))!
    expect(qq.answerHistory?.length).toBe(1)
    expect(qq.originalAnswer).toBe('A')
    const ww = (await appDb.wrongQuestions.toArray())[0]
    expect(ww.starred).toBe(true)
    // v2 旧备份仍可导入（没有新表字段）
    const old = { ...backup, version: 2 } as any
    delete old.exams; delete old.verifications; delete old.platformAnswers
    await reset()
    const r2 = await importBackup(old)
    expect(r2.addedCourses).toBe(1)
    expect(r2.addedQuestions).toBe(2)
  })
})

describe('数据库升级（v2 → v3）保留旧数据', () => {
  it('v2 库里已有的课程/题目/错题/轮次/答题记录升级到 v3 后都在', async () => {
    const { default: Dexie } = await import('dexie')
    const name = 'upgrade-test-' + Date.now()
    const old = new Dexie(name)
    old.version(2).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      meta: '&key',
    })
    await old.open()
    await old.table('courses').add({ id: 'c1', name: '旧课程', description: '', createdAt: 1, updatedAt: 1 })
    await old.table('questions').add({ id: 'q1', courseId: 'c1', type: 'single', content: '旧题', options: ['a', 'b'], correctAnswer: 'A', explanation: '', source: 'old', verificationStatus: 'source-answer', createdAt: 1, updatedAt: 1 })
    await old.table('wrongQuestions').add({ id: 'w1', courseId: 'c1', questionId: 'q1', userAnswer: 'B', correctAnswer: 'A', errorCount: 2, mastered: false, createdAt: 1, updatedAt: 1 })
    await old.table('rounds').add({ id: 'r1', courseId: 'c1', mode: 'normal', questionIds: ['q1'], status: 'finished', startedAt: 1 })
    await old.table('answerHistory').add({ id: 'a1', courseId: 'c1', questionId: 'q1', roundId: 'r1', userAnswer: 'B', correctAnswer: 'A', isCorrect: false, answeredAt: 1 })
    old.close()
    // 用 v3 定义打开同一个库
    const upgraded = new Dexie(name)
    upgraded.version(2).stores({
      courses: '&id, &name, createdAt, updatedAt',
      questions: '&id, courseId, type, updatedAt',
      wrongQuestions: '&id, courseId, questionId, [courseId+questionId], mastered',
      answerHistory: '&id, courseId, questionId, answeredAt, roundId, [courseId+questionId]',
      rounds: '&id, courseId, status, startedAt',
      meta: '&key',
    })
    upgraded.version(3).stores({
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
    await upgraded.open()
    expect(await upgraded.table('courses').count()).toBe(1)
    expect(await upgraded.table('questions').count()).toBe(1)
    expect(await upgraded.table('wrongQuestions').count()).toBe(1)
    expect(await upgraded.table('rounds').count()).toBe(1)
    expect(await upgraded.table('answerHistory').count()).toBe(1)
    const w = await upgraded.table('wrongQuestions').get('w1')
    expect(w.errorCount).toBe(2)
    expect(await upgraded.table('exams').count()).toBe(0)
    upgraded.close()
    await Dexie.delete(name)
  })
})
