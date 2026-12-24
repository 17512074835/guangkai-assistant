/** 题库质量管理数据层（v1.1）：巡检落库、题目编辑+历史快照、恢复、人工确认、纠错反馈、搜题/审核记录、人工确认采用 */
import { db, newId } from './index'
import { isAnswerPending, type Question } from './types'
import {
  isBlockedQuality,
  type QualityIssue, type QualityStatus, type QuestionEdit, type QuestionSnapshot,
  type UserFeedback, type FeedbackType, type LookupRecord, type SearchCandidate,
} from './quality-types'
import { inspectAll } from '../lib/quality'

// ---------------- 巡检 ----------------

export interface AuditRunResult {
  total: number
  abnormal: number
  pending: number
  normal: number
  blocked: number
  /** 当前已落库（人工改过 qualityStatus）而非自动推断的题数 */
  persisted: number
}

/** 运行一次全量巡检：把建议质量状态写入题目 question.qualityStatus（不会改答案、不会动人工已确认 manual-ok 的题） */
export async function runQualityAudit(): Promise<AuditRunResult> {
  const questions = await db.questions.toArray()
  const res = inspectAll(questions)
  const now = Date.now()
  let abnormal = 0, pending = 0, normal = 0, blocked = 0, persisted = 0
  await db.transaction('rw', db.questions, async () => {
    for (const q of questions) {
      const r = res.get(q.id)!
      // 人工已确认无误（manual-ok）的题不覆盖
      if (q.qualityStatus === 'manual-ok') { normal++; continue }
      const next = r.suggested
      const issues = r.issues.map((i) => i.issue)
      // 与答案可信度相关的 pending-verify 不覆盖已有人工确认或已有正常状态（若题目之前是 normal 且现在只是 pending，则保留正常）
      if (q.qualityStatus && q.qualityStatus !== next) {
        // 只升不降：已经标为异常的不自动降级（人工解决后由人工改回）
        if (!isBlockedQuality(q.qualityStatus) || next === 'normal') {
          // 允许从普通切到异常/待核实
        } else continue
      }
      if (next !== q.qualityStatus || q.qualityAt === undefined) {
        await db.questions.put({ ...q, qualityStatus: next, qualityAt: next === q.qualityStatus && q.qualityAt ? q.qualityAt : now })
        persisted++
      }
      if (next === 'normal' || next === 'manual-ok') normal++
      else if (next === 'pending-verify') pending++
      else abnormal++
      if (isBlockedQuality(next)) blocked++
      void issues
    }
  })
  const saved = await db.qualityMeta.get('lastAudit')
  await db.qualityMeta.put({ key: 'lastAudit', value: { at: now, total: questions.length, abnormal, pending, normal, blocked } })
  void saved
  return { total: questions.length, abnormal, pending, normal, blocked, persisted }
}

/** 读取题目当前质量状态（未标记则按规则实时推断，不落库） */
export function effectiveQuality(q: Question): QualityStatus {
  if (q.qualityStatus) return q.qualityStatus
  if (isAnswerPending(q)) return 'pending-verify'
  return 'normal'
}

export async function getQualityIssueList(q: Question, all: Question[]): Promise<QualityIssue[]> {
  const res = inspectAll(all)
  return (res.get(q.id)?.issues ?? []).map((i) => i.issue)
}

// ---------------- 快照 / 修改历史 ----------------

export function snapshotOf(q: Question): QuestionSnapshot {
  return {
    content: q.content, options: [...(q.options ?? [])], correctAnswer: q.correctAnswer, explanation: q.explanation ?? '',
    verificationStatus: q.verificationStatus, source: q.source, qualityStatus: q.qualityStatus, qualityNote: q.qualityNote,
  }
}

function sameSnapshot(a: QuestionSnapshot, b: QuestionSnapshot): boolean {
  return a.content === b.content && a.correctAnswer === b.correctAnswer && a.explanation === b.explanation &&
    a.options.length === b.options.length && a.options.every((o, i) => o === b.options[i]) &&
    a.verificationStatus === b.verificationStatus && a.qualityStatus === b.qualityStatus && a.qualityNote === b.qualityNote
}

/**
 * 人工编辑题目（题干/选项/答案/解析/知识点/质量状态/质量备注）。
 * 必写修改历史（before/after 完整快照），原答案永久保留在第一条历史里。
 */
export async function editQuestionWithHistory(
  questionId: string,
  patch: { content?: string; options?: string[]; correctAnswer?: string; explanation?: string; knowledgePoint?: string; qualityStatus?: QualityStatus; qualityNote?: string; verificationStatus?: Question['verificationStatus'] },
  opts: { kind?: QuestionEdit['kind']; reason: string },
): Promise<{ question: Question; edit: QuestionEdit }> {
  const cur = await db.questions.get(questionId)
  if (!cur) throw new Error('题目不存在')
  const before = snapshotOf(cur)
  const after: QuestionSnapshot = {
    ...before,
    ...(patch.content !== undefined ? { content: patch.content } : {}),
    ...(patch.options !== undefined ? { options: [...patch.options] } : {}),
    ...(patch.correctAnswer !== undefined ? { correctAnswer: patch.correctAnswer } : {}),
    ...(patch.explanation !== undefined ? { explanation: patch.explanation } : {}),
    ...(patch.verificationStatus !== undefined ? { verificationStatus: patch.verificationStatus } : {}),
    ...(patch.qualityStatus !== undefined ? { qualityStatus: patch.qualityStatus } : {}),
    ...(patch.qualityNote !== undefined ? { qualityNote: patch.qualityNote } : {}),
  }
  if (sameSnapshot(before, after) && patch.knowledgePoint === undefined) throw new Error('没有修改任何内容（未做任何改动）')
  const now = Date.now()
  const updated: Question = {
    ...cur,
    content: after.content,
    options: after.options,
    correctAnswer: after.correctAnswer,
    explanation: after.explanation,
    verificationStatus: after.verificationStatus as Question['verificationStatus'],
    qualityStatus: after.qualityStatus,
    qualityNote: after.qualityNote,
    ...(patch.knowledgePoint !== undefined ? { knowledgePoint: patch.knowledgePoint } : {}),
    qualityAt: now,
    updatedAt: now,
    originalAnswer: cur.originalAnswer ?? cur.correctAnswer,
  }
  const edit: QuestionEdit = {
    id: newId('qe'), questionId, courseId: cur.courseId, at: now, kind: opts.kind ?? 'manual-edit',
    reason: opts.reason, before, after, confirmedAt: now,
  }
  await db.transaction('rw', db.questions, db.questionEdits, async () => {
    await db.questions.put(updated)
    await db.questionEdits.add(edit)
  })
  return { question: updated, edit }
}

/** 恢复某个历史版本（把快照写回题目，同时再记一条 restore 历史，不丢当前版本） */
export async function restoreQuestionSnapshot(questionId: string, snapshot: QuestionSnapshot, reason = '恢复历史版本'): Promise<{ question: Question; edit: QuestionEdit }> {
  return editQuestionWithHistory(questionId, {
    content: snapshot.content, options: snapshot.options, correctAnswer: snapshot.correctAnswer, explanation: snapshot.explanation,
    verificationStatus: snapshot.verificationStatus as Question['verificationStatus'], qualityStatus: snapshot.qualityStatus, qualityNote: snapshot.qualityNote,
  }, { kind: 'restore', reason })
}

/** 恢复某条历史记录的 before（恢复到那次修改之前） */
export async function undoQuestionEdit(editId: string): Promise<{ question: Question; edit: QuestionEdit }> {
  const rec = await db.questionEdits.get(editId)
  if (!rec) throw new Error('历史记录不存在')
  return restoreQuestionSnapshot(rec.questionId, rec.before, `撤销修改（${new Date(rec.at).toLocaleString('zh-CN')}）`)
}

export async function listQuestionEdits(questionId: string): Promise<QuestionEdit[]> {
  const list = await db.questionEdits.where('questionId').equals(questionId).toArray()
  return list.sort((a, b) => b.at - a.at)
}

export async function listRecentEdits(limit = 50): Promise<QuestionEdit[]> {
  const all = await db.questionEdits.toArray()
  return all.sort((a, b) => b.at - a.at).slice(0, limit)
}

/** 人工确认题目正常（标记 manual-ok，记录一条 confirm-ok 历史） */
export async function markQuestionOk(questionId: string, note = '人工确认无误'): Promise<{ question: Question; edit: QuestionEdit }> {
  return editQuestionWithHistory(questionId, { qualityStatus: 'manual-ok', qualityNote: note }, { kind: 'confirm-ok', reason: note })
}

// ---------------- 用户纠错反馈 ----------------

export async function addFeedback(input: { questionId: string; courseId: string; type: FeedbackType; content: string }): Promise<UserFeedback> {
  const rec: UserFeedback = {
    id: newId('fb'), questionId: input.questionId, courseId: input.courseId, type: input.type,
    content: input.content.trim().slice(0, 1000), submittedAt: Date.now(), status: 'open',
  }
  await db.userFeedback.add(rec)
  return rec
}

export async function listFeedback(questionId?: string): Promise<UserFeedback[]> {
  const all = questionId ? await db.userFeedback.where('questionId').equals(questionId).toArray() : await db.userFeedback.toArray()
  return all.sort((a, b) => b.submittedAt - a.submittedAt)
}

export async function resolveFeedback(id: string, status: 'resolved' | 'dismissed', note?: string): Promise<void> {
  const cur = await db.userFeedback.get(id)
  if (!cur) return
  await db.userFeedback.put({ ...cur, status, resolvedAt: Date.now(), note })
}

// ---------------- 搜题 / AI 审核记录 ----------------

export async function saveLookup(rec: LookupRecord): Promise<void> {
  await db.lookups.add(rec)
}

export async function listLookups(questionId: string): Promise<LookupRecord[]> {
  const list = await db.lookups.where('questionId').equals(questionId).toArray()
  return list.sort((a, b) => b.at - a.at)
}

export async function latestLookup(questionId: string): Promise<LookupRecord | undefined> {
  const list = await listLookups(questionId)
  return list[0]
}

export async function listAllLookups(limit = 200): Promise<LookupRecord[]> {
  const all = await db.lookups.toArray()
  return all.sort((a, b) => b.at - a.at).slice(0, limit)
}

/** 标记「暂不采用」 */
export async function dismissLookup(id: string): Promise<void> {
  const cur = await db.lookups.get(id)
  if (!cur) return
  await db.lookups.put({ ...cur, dismissed: true })
}

/** 标记「无法核实」：题目质量状态 -> pending-verify（不改答案） */
export async function markUnverifiable(questionId: string, lookupId?: string): Promise<void> {
  const q = await db.questions.get(questionId)
  if (!q) throw new Error('题目不存在')
  const now = Date.now()
  if (q.qualityStatus !== 'pending-verify') {
    await editQuestionWithHistory(questionId, { qualityStatus: 'pending-verify', qualityNote: '人工标记暂时无法核实' }, { kind: 'quality-tag', reason: '人工标记暂时无法核实' })
  }
  if (lookupId) await dismissLookup(lookupId)
  void now
}

/**
 * 人工确认并采用一个建议答案（唯一允许写回题目的入口）：
 * - 必须由用户点击确认（confirm === true）才调用
 * - 保存原答案、新答案、替换原因、搜索来源、人工确认时间、修改记录；支持恢复
 * - 更新答案可信度（user-confirmed）与质量状态（normal）
 */
export async function adoptSuggestion(input: {
  questionId: string
  newAnswer: string
  newExplanation?: string
  reason: string
  lookupId?: string
  /** 确认采用的来源（链接）列表，存到质量备注/历史 reason 里 */
  sourceNote?: string
  confirm: true
}): Promise<{ question: Question; edit: QuestionEdit }> {
  if (input.confirm !== true) throw new Error('需要用户明确确认才能写入答案')
  const q = await db.questions.get(input.questionId)
  if (!q) throw new Error('题目不存在')
  const ans = input.newAnswer.trim()
  if (!ans) throw new Error('答案不能为空')
  const lookup = input.lookupId ? await db.lookups.get(input.lookupId) : undefined
  const now = Date.now()
  const before = snapshotOf(q)
  const after: QuestionSnapshot = {
    ...before,
    correctAnswer: ans,
    explanation: input.newExplanation?.trim() ? input.newExplanation.trim() : q.explanation,
    verificationStatus: 'user-confirmed',
    qualityStatus: 'normal',
    qualityNote: `人工确认采用（${input.reason.slice(0, 80)}）${input.sourceNote ? ' · 来源：' + input.sourceNote.slice(0, 200) : ''}`,
  }
  const updated: Question = {
    ...q,
    correctAnswer: ans,
    explanation: after.explanation,
    verificationStatus: 'user-confirmed',
    qualityStatus: 'normal',
    qualityNote: after.qualityNote,
    qualityAt: now,
    updatedAt: now,
    originalAnswer: q.originalAnswer ?? (q.correctAnswer ?? ''),
    answerHistory: [...(q.answerHistory ?? []), { at: now, from: q.correctAnswer, to: ans, action: 'adopt-check', note: input.reason.slice(0, 200) }],
  }
  const edit: QuestionEdit = {
    id: newId('qe'), questionId: q.id, courseId: q.courseId, at: now, kind: 'adopt-suggestion',
    reason: input.reason, before, after, confirmedAt: now,
  }
  await db.transaction('rw', db.questions, db.questionEdits, db.lookups, async () => {
    await db.questions.put(updated)
    await db.questionEdits.add(edit)
    if (lookup) await db.lookups.put({ ...lookup, adopted: true, adoptedAt: now })
  })
  try {
    const { pushMessage } = await import('./appdata')
    await pushMessage({ kind: 'review-result', title: '答案审核已通过', body: `已确认采用答案「${ans}」（原答案「${before.correctAnswer || '空'}」已保存，可恢复）`, path: 'me/rewards' })
  } catch { /* 消息失败不影响写入 */ }
  return { question: updated, edit }
}

// ---------------- 统计与候选 ----------------

export interface QualityStats {
  total: number
  normal: number
  abnormal: number
  pending: number
  manualOk: number
  answerMissing: number
  optionsAbnormal: number
  explainMissing: number
  feedbackOpen: number
  searchDone: number
  awaitingReview: number
  confirmedFilled: number
  blocked: number
  byCourse: { courseId: string; name: string; total: number; normal: number; abnormal: number; pending: number; answerMissing: number; feedbackOpen: number; awaitingReview: number }[]
}

export async function loadQualityStats(): Promise<QualityStats> {
  const [questions, courses, feedbacks, lookups, edits] = await Promise.all([
    db.questions.toArray(), db.courses.toArray(), db.userFeedback.toArray(), db.lookups.toArray(), db.questionEdits.toArray(),
  ])
  const openFb = feedbacks.filter((f) => f.status === 'open')
  const fbByQ = new Map<string, number>()
  for (const f of openFb) fbByQ.set(f.questionId, (fbByQ.get(f.questionId) ?? 0) + 1)
  const byQ = new Map(questions.map((q) => [q.id, q]))
  // 最新一条 lookup 未 adopted 且未 dismissed 且 confidence != none → 等待人工审核
  const latestByQ = new Map<string, LookupRecord>()
  for (const l of lookups) {
    const prev = latestByQ.get(l.questionId)
    if (!prev || l.at > prev.at) latestByQ.set(l.questionId, l)
  }
  const awaiting = new Set<string>()
  for (const [qid, l] of latestByQ) {
    if (!l.adopted && !l.dismissed && l.confidence !== 'none' && l.suggestedAnswer) awaiting.add(qid)
  }
  const confirmedFilled = new Set(edits.filter((e) => e.kind === 'adopt-suggestion').map((e) => e.questionId)).size

  let normal = 0, abnormal = 0, pending = 0, manualOk = 0, answerMissing = 0, optionsAbnormal = 0, explainMissing = 0, blocked = 0
  const byCourseMap = new Map<string, QualityStats['byCourse'][number]>()
  for (const c of courses) byCourseMap.set(c.id, { courseId: c.id, name: c.name, total: 0, normal: 0, abnormal: 0, pending: 0, answerMissing: 0, feedbackOpen: 0, awaitingReview: 0 })
  for (const q of questions) {
    const st = effectiveQuality(q)
    if (st === 'manual-ok') { normal++; manualOk++ }
    else if (st === 'normal') normal++
    else if (st === 'pending-verify') pending++
    else abnormal++
    if (isBlockedQuality(st)) blocked++
    if (!(q.correctAnswer ?? '').trim()) answerMissing++
    if (st === 'options-abnormal') optionsAbnormal++
    if (!(q.explanation ?? '').trim()) explainMissing++
    const c = byCourseMap.get(q.courseId)
    if (c) {
      c.total++
      if (st === 'normal' || st === 'manual-ok') c.normal++
      else if (st === 'pending-verify') c.pending++
      else c.abnormal++
      if (!(q.correctAnswer ?? '').trim()) c.answerMissing++
      c.feedbackOpen += fbByQ.get(q.id) ?? 0
      if (awaiting.has(q.id)) c.awaitingReview++
    }
  }
  const validAwaiting = Array.from(awaiting).filter((id) => byQ.has(id)).length
  return {
    total: questions.length, normal, abnormal, pending, manualOk, answerMissing, optionsAbnormal, explainMissing,
    feedbackOpen: openFb.length, searchDone: lookups.length, awaitingReview: validAwaiting, confirmedFilled, blocked,
    byCourse: Array.from(byCourseMap.values()).sort((a, b) => b.total - a.total),
  }
}

/** 需要联网搜题的题目（无答案 / 待核实 / 低可信度） */
export function findSearchCandidates(questions: Question[]): SearchCandidate[] {
  const out: SearchCandidate[] = []
  for (const q of questions) {
    const noAns = !(q.correctAnswer ?? '').trim()
    if (noAns) out.push({ questionId: q.id, courseId: q.courseId, reason: 'no-answer', label: '标准答案为空' })
    else if (q.verificationStatus === 'unverified') out.push({ questionId: q.id, courseId: q.courseId, reason: 'unverified', label: '答案待核实' })
    else if (q.verificationStatus === 'single-source' || q.verificationStatus === 'source-answer') out.push({ questionId: q.id, courseId: q.courseId, reason: 'low-confidence', label: '答案可信度较低（来源答案/单一来源）' })
  }
  return out
}

/** 质量备注：待人工审核的记录（按题去最新） */
export async function listPendingReviews(): Promise<{ lookup: LookupRecord; question: Question }[]> {
  const [lookups, questions] = await Promise.all([db.lookups.toArray(), db.questions.toArray()])
  const qm = new Map(questions.map((q) => [q.id, q]))
  const latest = new Map<string, LookupRecord>()
  for (const l of lookups) { const p = latest.get(l.questionId); if (!p || l.at > p.at) latest.set(l.questionId, l) }
  const out: { lookup: LookupRecord; question: Question }[] = []
  for (const [, l] of latest) {
    const q = qm.get(l.questionId)
    if (q && !l.adopted && !l.dismissed && l.confidence !== 'none' && l.suggestedAnswer) out.push({ lookup: l, question: q })
  }
  return out.sort((a, b) => b.lookup.at - a.lookup.at)
}
