import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import {
  addCourse, updateCourse, deleteCourse, addQuestion, findDuplicateQuestion,
  startRound, submitAnswer, finishRound, ROUND_SIZE, exportAll, importBackup, validateBackup,
  InvalidBackupError, DuplicateNameError, db as appDb, shuffle,
} from './index'

async function reset() {
  const T = [appDb.courses, appDb.questions, appDb.wrongQuestions, appDb.answerHistory, appDb.rounds, appDb.exams, appDb.verifications, appDb.platformAnswers, appDb.rewardDays, appDb.rewardLedger, appDb.rewardAchievements] as any
  await (appDb.transaction as any)('rw', T, async () => {
    for (const t of T) await t.clear()
  })
}

function mkQ(courseId: string, n: number, type: 'single' | 'multiple' | 'judge' = 'single', ans?: string) {
  return addQuestion({
    courseId, type,
    content: `题目 ${courseId} #${n}`,
    options: type === 'judge' ? [] : ['甲', '乙', '丙', '丁'],
    correctAnswer: ans ?? (type === 'judge' ? (n % 2 ? '对' : '错') : type === 'multiple' ? 'AC' : 'A'),
    explanation: `解析 ${n}`, source: 'test', verificationStatus: 'source-answer',
  })
}

beforeEach(reset)

describe('课程管理', () => {
  it('新增 / 重名拒绝 / 修改 / 重名拒绝', async () => {
    const c1 = await addCourse({ name: '大学英语', description: '英语' })
    expect(c1.name).toBe('大学英语')
    await expect(addCourse({ name: ' 大学英语 ' })).rejects.toBeInstanceOf(DuplicateNameError)
    const c2 = await addCourse({ name: '计算机应用基础' })
    await expect(updateCourse(c2.id, { name: '大学英语' })).rejects.toBeInstanceOf(DuplicateNameError)
    const u = await updateCourse(c1.id, { name: '大学英语（一）', description: '新描述' })
    expect(u.name).toBe('大学英语（一）')
    expect(u.description).toBe('新描述')
    // 改成自己的名字不算重复
    await expect(updateCourse(c1.id, { name: '大学英语（一）' })).resolves.toBeTruthy()
  })

  it('删除课程级联清空题目、错题、历史和轮次，不影响其他课程', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    for (let i = 1; i <= 3; i++) await mkQ(a.id, i)
    for (let i = 1; i <= 2; i++) await mkQ(b.id, i)
    const ra = await startRound(a.id)
    await submitAnswer({ courseId: a.id, questionId: ra.round.questionIds[0], userAnswer: 'B' }) // 错
    const rb = await startRound(b.id)
    await submitAnswer({ courseId: b.id, questionId: rb.round.questionIds[0], userAnswer: 'A' }) // 对
    expect(await appDb.wrongQuestions.count()).toBe(1)
    await deleteCourse(a.id)
    expect(await appDb.questions.where('courseId').equals(a.id).count()).toBe(0)
    expect(await appDb.wrongQuestions.where('courseId').equals(a.id).count()).toBe(0)
    expect(await appDb.answerHistory.where('courseId').equals(a.id).count()).toBe(0)
    expect(await appDb.rounds.where('courseId').equals(a.id).count()).toBe(0)
    expect(await appDb.questions.where('courseId').equals(b.id).count()).toBe(2)
    expect(await appDb.answerHistory.where('courseId').equals(b.id).count()).toBe(1)
  })

  it('重复题目检测只在本课程内', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    await mkQ(a.id, 1)
    expect(await findDuplicateQuestion(a.id, '题目 ' + a.id + ' #1')).toBeTruthy()
    expect(await findDuplicateQuestion(b.id, '题目 ' + a.id + ' #1')).toBeFalsy()
  })
})

describe('随机抽题', () => {
  it('题库超过 50 时抽 50 道且不重复、属于本课程', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    for (let i = 1; i <= 80; i++) await mkQ(a.id, i)
    for (let i = 1; i <= 20; i++) await mkQ(b.id, i)
    const { round, poolSize } = await startRound(a.id)
    expect(poolSize).toBe(80)
    expect(round.questionIds).toHaveLength(ROUND_SIZE)
    expect(new Set(round.questionIds).size).toBe(ROUND_SIZE)
    const qs = await appDb.questions.bulkGet(round.questionIds)
    expect(qs.every((q) => q && q.courseId === a.id)).toBe(true)
  })

  it('题库不足 50 时全部抽取，不混入其他课程', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    for (let i = 1; i <= 30; i++) await mkQ(a.id, i)
    for (let i = 1; i <= 100; i++) await mkQ(b.id, i)
    const { round, poolSize } = await startRound(a.id)
    expect(poolSize).toBe(30)
    expect(round.questionIds).toHaveLength(30)
    const qs = await appDb.questions.bulkGet(round.questionIds)
    expect(qs.every((q) => q && q.courseId === a.id)).toBe(true)
  })

  it('v1.4.2 顺序刷题：按题库顺序（录入时间 → id）出题，两轮同样顺序（不再随机）', async () => {
    const a = await addCourse({ name: '课程A' })
    for (let i = 1; i <= 80; i++) await mkQ(a.id, i)
    const r1 = (await startRound(a.id)).round.questionIds
    const r2 = (await startRound(a.id)).round.questionIds
    expect(r1).toEqual(r2)
    const qs = await appDb.questions.bulkGet(r1)
    const order = (qs as any[]).map((q) => q.createdAt)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
  })
  it('v1.4.2 顺序刷题：做过的题排到后面，下一次从没做过的题开始（一轮轮往后推，覆盖全题库）', async () => {
    const a = await addCourse({ name: '课程A' })
    for (let i = 1; i <= 80; i++) await mkQ(a.id, i)
    const first = await startRound(a.id)
    expect(first.round.questionIds).toHaveLength(ROUND_SIZE)
    // 把第一轮的前 10 题都答了
    for (const qid of first.round.questionIds.slice(0, 10)) {
      await submitAnswer({ courseId: a.id, questionId: qid, userAnswer: 'A' })
    }
    const second = await startRound(a.id)
    // 第二轮不应再出现刚做过的那 10 题
    for (const qid of first.round.questionIds.slice(0, 10)) expect(second.round.questionIds).not.toContain(qid)
    // 第二轮出的是原顺序里第 51..80 题 + 还没做的剩余？实际上是 80 题中有 10 题做过：未做过的是 70 题里排前 50
    const qs2 = await appDb.questions.bulkGet(second.round.questionIds) as any[]
    expect(qs2.every((q) => q.courseId === a.id)).toBe(true)
    expect(new Set(second.round.questionIds).size).toBe(50)
  })
})

describe('判分与错题', () => {
  it('单选/多选/判断判分与多选完整匹配', async () => {
    const a = await addCourse({ name: '课程A' })
    const single = await mkQ(a.id, 1, 'single', 'B')
    const multi = await mkQ(a.id, 2, 'multiple', 'AC')
    const judge = await mkQ(a.id, 3, 'judge', '错')
    expect((await submitAnswer({ courseId: a.id, questionId: single.id, userAnswer: 'B' })).result).toBe('correct')
    expect((await submitAnswer({ courseId: a.id, questionId: single.id, userAnswer: 'A' })).result).toBe('wrong')
    expect((await submitAnswer({ courseId: a.id, questionId: multi.id, userAnswer: 'AC' })).result).toBe('correct')
    expect((await submitAnswer({ courseId: a.id, questionId: multi.id, userAnswer: 'A' })).result).toBe('wrong') // 少选
    expect((await submitAnswer({ courseId: a.id, questionId: multi.id, userAnswer: 'ACD' })).result).toBe('wrong') // 多选
    expect((await submitAnswer({ courseId: a.id, questionId: multi.id, userAnswer: 'CA' })).result).toBe('correct') // 顺序无关
    expect((await submitAnswer({ courseId: a.id, questionId: judge.id, userAnswer: '错' })).result).toBe('correct')
    expect((await submitAnswer({ courseId: a.id, questionId: judge.id, userAnswer: '对' })).result).toBe('wrong')
  })

  it('v1.4.3：错题要连续答对 5 次才移出待复习（中途答错清零）', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, 'single', 'B')
    const r1 = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' })
    expect(r1.wrongCount).toBe(1)
    const r2 = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'C' })
    expect(r2.wrongCount).toBe(2)
    let w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.errorCount).toBe(2)
    expect(w?.mastered).toBe(false)
    // 连续答对 4 次还没掌握
    for (let i = 0; i < 4; i++) await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'B' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.correctStreak).toBe(4)
    expect(w?.mastered).toBe(false)
    // 第 5 次连续答对 → 掌握，移出待复习
    await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'B' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.correctStreak).toBe(5)
    expect(w?.mastered).toBe(true)
    // 掌握后再次答错 → 重新变成未掌握，错误次数 +1，连续答对清零
    await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.errorCount).toBe(3)
    expect(w?.mastered).toBe(false)
    expect(w?.correctStreak).toBe(0)
  })

  it('v1.4.3：连续答对中途答错会清零，之前累计不算', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await mkQ(a.id, 1, 'single', 'B')
    await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' }) // 错
    for (let i = 0; i < 3; i++) await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'B' }) // 3 连对
    await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' }) // 答错 → 清零
    let w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.correctStreak).toBe(0)
    expect(w?.mastered).toBe(false)
    for (let i = 0; i < 4; i++) await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'B' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.correctStreak).toBe(4)
    expect(w?.mastered).toBe(false)
  })

  it('答案待核实的题不判分、不进错题，记录 pending', async () => {
    const a = await addCourse({ name: '课程A' })
    const q = await addQuestion({ courseId: a.id, type: 'single', content: '待核实题', options: ['甲', '乙'], correctAnswer: '', explanation: '', source: '', verificationStatus: 'unverified' })
    const r = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: 'A' })
    expect(r.result).toBe('pending')
    expect(await appDb.wrongQuestions.count()).toBe(0)
    const hist = await appDb.answerHistory.toArray()
    expect(hist[0].pending).toBe(true)
    expect(hist[0].isCorrect).toBe(false)
  })

  it('同一轮同一题只记一次（翻页后再提交返回已记录结果）', async () => {
    const a = await addCourse({ name: '课程A' })
    for (let i = 1; i <= 3; i++) await mkQ(a.id, i)
    const { round } = await startRound(a.id)
    const qid = round.questionIds[0]
    await submitAnswer({ roundId: round.id, courseId: a.id, questionId: qid, userAnswer: 'B' })
    const again = await submitAnswer({ roundId: round.id, courseId: a.id, questionId: qid, userAnswer: 'A' })
    expect(again.already).toBe(true)
    expect(await appDb.answerHistory.where('roundId').equals(round.id).count()).toBe(1)
    expect(await appDb.wrongQuestions.count()).toBe(1)
  })

  it('错题模式只抽本课程未掌握的错题', async () => {
    const a = await addCourse({ name: '课程A' })
    const b = await addCourse({ name: '课程B' })
    const qa1 = await mkQ(a.id, 1, 'single', 'A')
    const qa2 = await mkQ(a.id, 2, 'single', 'A')
    const qb = await mkQ(b.id, 1, 'single', 'A')
    await submitAnswer({ courseId: a.id, questionId: qa1.id, userAnswer: 'B' })
    await submitAnswer({ courseId: a.id, questionId: qa2.id, userAnswer: 'A' }) // 对，不在错题
    await submitAnswer({ courseId: b.id, questionId: qb.id, userAnswer: 'C' }) // B 课程的错题
    const { round } = await startRound(a.id, 'wrong')
    expect(round.questionIds).toEqual([qa1.id])
    // 答对 1 次还没掌握（要连续答对 5 次）
    await submitAnswer({ courseId: a.id, questionId: qa1.id, userAnswer: 'A' })
    const stillOne = await startRound(a.id, 'wrong')
    expect(stillOne.round.questionIds).toEqual([qa1.id])
    // 再连续答对 4 次 → 掌握，错题库空
    for (let i = 0; i < 4; i++) await submitAnswer({ courseId: a.id, questionId: qa1.id, userAnswer: 'A' })
    const empty = await startRound(a.id, 'wrong')
    expect(empty.round.questionIds).toHaveLength(0)
  })
})

describe('备份 / 恢复', () => {
  it('导出 → 清空 → 导入恢复，数据一致且重复导入被跳过', async () => {
    const a = await addCourse({ name: '课程A', description: 'd' })
    for (let i = 1; i <= 5; i++) await mkQ(a.id, i)
    const { round } = await startRound(a.id)
    await submitAnswer({ roundId: round.id, courseId: a.id, questionId: round.questionIds[0], userAnswer: 'B' })
    await finishRound(round.id)
    const backup = await exportAll()
    expect(backup.version).toBe(7)
    await reset()
    const r1 = await importBackup(backup)
    expect(r1.addedCourses).toBe(1)
    expect(r1.addedQuestions).toBe(5)
    expect(r1.addedAnswerHistory).toBe(1)
    expect(r1.addedRounds).toBe(1)
    expect(await appDb.courses.count()).toBe(1)
    expect(await appDb.questions.count()).toBe(5)
    // 再次导入同一份备份：全部跳过
    const r2 = await importBackup(backup)
    expect(r2.addedCourses).toBe(0)
    expect(r2.skippedCourses).toBe(1)
    expect(r2.addedQuestions).toBe(0)
    expect(await appDb.questions.count()).toBe(5)
  })

  it('非法备份被拒绝，且原有数据不被破坏', async () => {
    const a = await addCourse({ name: '已有课程' })
    await mkQ(a.id, 1)
    for (const bad of [null, {}, { format: 'x' }, { format: 'guangkai-assistant-backup', version: 99, courses: [] }, { format: 'guangkai-assistant-backup', version: 1, courses: [{ id: 'c1', name: '新', description: '', createdAt: 1, updatedAt: 1 }], questions: [{ id: 'q1', courseId: 'c_missing', type: 'single', content: 'x', options: [], correctAnswer: '', explanation: '', source: '', verificationStatus: 'unverified', createdAt: 1, updatedAt: 1 }], wrongQuestions: [], answerHistory: [] }]) {
      await expect(importBackup(bad)).rejects.toBeInstanceOf(InvalidBackupError)
    }
    expect(await appDb.courses.count()).toBe(1)
    expect(await appDb.questions.count()).toBe(1)
  })

  it('validateBackup 校验课程字段', () => {
    expect(() => validateBackup({ format: 'guangkai-assistant-backup', version: 1, courses: [{ id: 1 }], questions: [], wrongQuestions: [], answerHistory: [] })).toThrow(InvalidBackupError)
  })
})

describe('工具函数', () => {
  it('shuffle 不改变元素集合', () => {
    const arr = Array.from({ length: 50 }, (_, i) => i)
    const s = shuffle(arr)
    expect(s).toHaveLength(50)
    expect([...s].sort((a, b) => a - b)).toEqual(arr)
  })
})

describe('简答/填空自评', () => {
  it('简答题用 selfGrade 判分并记录错题', async () => {
    const a = await addCourse({ name: '自评课' })
    const q = await addQuestion({ courseId: a.id, type: 'short', content: '简述电子商务的定义。', options: [], correctAnswer: '电子商务是通过互联网进行的商务活动', explanation: '', source: 'test', verificationStatus: 'source-answer' })
    const r = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: '我的作答', selfGrade: 'wrong' })
    expect(r.result).toBe('wrong')
    expect(await appDb.wrongQuestions.where('courseId').equals(a.id).count()).toBe(1)
    const r2 = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: '我的作答', selfGrade: 'correct' })
    expect(r2.result).toBe('correct')
    let w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.mastered).toBe(false) // v1.4.3：连续答对 5 次才掌握
    expect(w?.correctStreak).toBe(1)
    for (let i = 0; i < 4; i++) await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: '我的作答', selfGrade: 'correct' })
    w = await appDb.wrongQuestions.where('[courseId+questionId]').equals([a.id, q.id]).first()
    expect(w?.mastered).toBe(true)
  })
  it('参考答案待核实的简答题不判分', async () => {
    const a = await addCourse({ name: '自评课2' })
    const q = await addQuestion({ courseId: a.id, type: 'short', content: '无答案简答', options: [], correctAnswer: '', explanation: '', source: 'test', verificationStatus: 'unverified' })
    const r = await submitAnswer({ courseId: a.id, questionId: q.id, userAnswer: '我的作答', selfGrade: 'correct' })
    expect(r.result).toBe('pending')
  })
})