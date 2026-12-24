/** 题库质量巡检引擎（v1.1）：对全部题目做确定性检测，不修改题目，只产出问题清单与建议质量状态 */
import type { Question } from '../db/types'
import {
  ISSUE_TO_STATUS, isBlockedQuality,
  type QualityIssue, type QualityStatus,
} from '../db/quality-types'

const normStem = (s: string): string => (s ?? '').toLowerCase().replace(/[\s\u3000（）()，。、；：？?！!“”"'‘’·…—\-_]/g, '')

/** 纯字母/纯数字的「占位」选项：如 "B"、"D"、"36"、"3" */
const RE_PURE_LETTER = /^[A-Ha-h]$/
const RE_LETTER_DOT = /^[A-Ha-h][.．、)）]$/

export interface IssueDetail {
  issue: QualityIssue
  detail: string
}

export interface InspectionResult {
  questionId: string
  courseId: string
  issues: IssueDetail[]
  /** 建议质量状态（人工确认后的状态不覆盖） */
  suggested: QualityStatus
  /** 是否应从正式练习/考试中隔离 */
  blocked: boolean
}

function detectStem(q: Question): IssueDetail[] {
  const out: IssueDetail[] = []
  const c = (q.content ?? '').trim()
  if (!c) out.push({ issue: 'stem-empty', detail: '题干为空' })
  else if (c.length < 4) out.push({ issue: 'stem-short', detail: `题干只有 ${c.length} 个字符` })
  if (/[\ufffd]|�/.test(c)) out.push({ issue: 'stem-garbled', detail: '题干含乱码字符 �' })
  // 明显格式混乱：markdown 符号 / 重复标点（下划线填空题空位与 PDF 空格不算）
  if (/[#*`]{2,}/.test(c)) out.push({ issue: 'stem-format', detail: '题干含 Markdown 格式痕迹' })
  if (/([？?！!。])\1{1,}/.test(c)) out.push({ issue: 'stem-format', detail: '题干含重复标点' })
  return out
}

function detectOptions(q: Question): IssueDetail[] {
  const out: IssueDetail[] = []
  if (q.type !== 'single' && q.type !== 'multiple') return out
  const opts = (q.options ?? []).map((o) => (o ?? '').trim())
  if (opts.length < 2) {
    out.push({ issue: 'options-few', detail: `选项只有 ${opts.length} 个` })
  }
  if (opts.some((o) => !o)) out.push({ issue: 'options-empty', detail: '存在空选项' })
  // 占位选项：纯字母（B / D）或纯字母加点（B. / A、）；纯数字需结合题干判断，这里只对单字母/字母点号判定为明显异常
  const letterOnly = opts.filter((o) => RE_PURE_LETTER.test(o) || RE_LETTER_DOT.test(o))
  if (letterOnly.length >= 2) {
    out.push({ issue: 'options-letter-only', detail: `选项内容疑似只有字母/序号：${letterOnly.join('、')}` })
  }
  // 选项重复（非空）
  const nonEmpty = opts.filter(Boolean)
  const seen = new Map<string, number>()
  for (const o of nonEmpty) seen.set(o, (seen.get(o) ?? 0) + 1)
  const dup = Array.from(seen.entries()).filter(([, n]) => n > 1).map(([o]) => o)
  if (dup.length > 0) out.push({ issue: 'options-dup', detail: `重复选项：${dup.map((d) => d.slice(0, 14)).join(' / ')}` })
  // 所有选项完全相同 → 选项无法区分答案
  if (nonEmpty.length >= 2 && dup.length === 1 && nonEmpty.every((o) => o === dup[0])) {
    out.push({ issue: 'options-mismatch', detail: '所有选项内容完全相同，无法区分答案' })
  }
  return out
}

function detectAnswer(q: Question): IssueDetail[] {
  const out: IssueDetail[] = []
  const a = (q.correctAnswer ?? '').trim()
  if (!a) {
    out.push({ issue: 'answer-empty', detail: '标准答案为空' })
    if (q.verificationStatus === 'unverified') out.push({ issue: 'answer-pending', detail: '答案待核实（不参与判分）' })
    return out
  }
  if (q.type === 'single' || q.type === 'multiple') {
    const letters = Array.from(new Set((a.toUpperCase().match(/[A-H]/g) ?? []))).sort()
    const n = (q.options ?? []).length
    if (!letters.length) out.push({ issue: 'answer-format', detail: `答案「${a.slice(0, 12)}」不是选项字母` })
    if (letters.some((L) => L.charCodeAt(0) - 65 >= n)) out.push({ issue: 'answer-out-of-range', detail: `答案 ${letters.join('')} 超出选项范围（共 ${n} 个选项）` })
    if (q.type === 'single' && letters.length > 1) out.push({ issue: 'answer-format', detail: `单选题答案有多个字母：${letters.join('')}` })
  } else if (q.type === 'judge') {
    if (!/^(对|错|正确|错误|√|×|✓|✗|T|F|true|false|是|否)$/i.test(a)) out.push({ issue: 'answer-format', detail: `判断题答案「${a.slice(0, 10)}」不明确` })
  }
  if (q.verificationStatus === 'unverified') out.push({ issue: 'answer-pending', detail: '答案待核实（不参与判分）' })
  return out
}

function detectExplain(q: Question): IssueDetail[] {
  const out: IssueDetail[] = []
  const e = (q.explanation ?? '').trim()
  if (!e) out.push({ issue: 'explain-empty', detail: '解析为空' })
  return out
}

/** 解析里明确给出与标准答案不同的答案 → 解析异常（只做提示，不改） */
function detectExplainConflict(q: Question): IssueDetail[] {
  const out: IssueDetail[] = []
  const e = (q.explanation ?? '').trim()
  if (!e) return out
  const m = /(?:正确答案|参考答案|标准答案|答案)\s*(?:[是为]\s*)?[：:]?\s*([A-H]{1,4}|对|错|正确|错误)/.exec(e)
  if (!m) return out
  const got = m[1]
  const a = (q.correctAnswer ?? '').trim()
  if (!a) return out
  if (q.type === 'single' || q.type === 'multiple') {
    const gl = Array.from(new Set(got.toUpperCase().match(/[A-H]/g) ?? [])).sort().join('')
    const al = Array.from(new Set(a.toUpperCase().match(/[A-H]/g) ?? [])).sort().join('')
    if (gl && gl !== al) out.push({ issue: 'explain-mismatch', detail: `解析写的是 ${gl}，标准答案是 ${al}` })
  } else if (q.type === 'judge' && /[对错正确误]/.test(got)) {
    const g = /^[对正]/.test(got)
    const aa = /^(对|正确|√|✓|T|true|是)$/.test(a)
    if (g !== aa) out.push({ issue: 'explain-mismatch', detail: `解析写的是「${got}」，标准答案是「${a}」` })
  }
  return out
}

/**
 * 对一批题目做全量巡检（同课程题干查重 + 逐题规则检测）。
 * 只读，不修改题目。返回 Map<questionId, InspectionResult>。
 */
export function inspectAll(questions: Question[]): Map<string, InspectionResult> {
  const results = new Map<string, InspectionResult>()
  // 完全重复（同课程，归一化题干）
  const byExact = new Map<string, string[]>()
  for (const q of questions) {
    const k = `${q.courseId}::${normStem(q.content)}`
    if (!byExact.has(k)) byExact.set(k, [])
    byExact.get(k)!.push(q.id)
  }
  // 高度相似（同课程，归一化题干前 22 字相同且不是完全重复）——用于候选提示
  const byPrefix = new Map<string, string[]>()
  for (const q of questions) {
    const s = normStem(q.content)
    if (s.length < 10) continue
    const k = `${q.courseId}::${s.slice(0, 22)}`
    if (!byPrefix.has(k)) byPrefix.set(k, [])
    byPrefix.get(k)!.push(q.id)
  }

  for (const q of questions) {
    const issues: IssueDetail[] = []
    issues.push(...detectStem(q))
    issues.push(...detectOptions(q))
    issues.push(...detectAnswer(q))
    issues.push(...detectExplain(q))
    issues.push(...detectExplainConflict(q))
    if (!(q.source ?? '').trim()) issues.push({ issue: 'source-empty', detail: '来源缺失' })

    const k = `${q.courseId}::${normStem(q.content)}`
    const same = byExact.get(k) ?? []
    if (same.length > 1) issues.push({ issue: 'duplicate-exact', detail: `与另外 ${same.length - 1} 道题题干完全相同（同课程）` })

    const simKey = normStem(q.content).length >= 10 ? `${q.courseId}::${normStem(q.content).slice(0, 22)}` : ''
    if (simKey) {
      const group = byPrefix.get(simKey) ?? []
      const others = group.filter((id) => id !== q.id)
      // 只有既非完全重复、又相似时才提示，避免噪声
      if (others.length > 0 && same.length === 1) issues.push({ issue: 'duplicate-similar', detail: `与同课程 ${others.length} 道题开头高度相似` })
    }

    // 去掉重复 issue（同一 issue 只留一条，detail 取第一条）
    const uniq: IssueDetail[] = []
    const seen = new Set<QualityIssue>()
    for (const it of issues) { if (!seen.has(it.issue)) { seen.add(it.issue); uniq.push(it) } }

    // 建议状态：取最严重的（题干 > 选项 > 答案 > 解析 > 疑似重复 > 待核实 > 正常）
    const order: QualityIssue[] = [
      'stem-empty', 'stem-garbled', 'stem-short', 'stem-format',
      'options-letter-only', 'options-dup', 'options-few', 'options-empty', 'options-mismatch',
      'answer-out-of-range', 'answer-format', 'answer-empty', 'answer-pending',
      'explain-mismatch', 'explain-empty', 'source-empty',
      'duplicate-exact', 'duplicate-similar',
    ]
    let suggested: QualityStatus = 'normal'
    for (const iss of order) {
      const hit = uniq.find((u) => u.issue === iss)
      if (hit) { suggested = ISSUE_TO_STATUS[hit.issue]; break }
    }
    // 仅有「解析为空 / 来源缺失」时不把题目标成异常（解析缺失在题库里普遍存在，单独统计，不阻塞练习）
    const onlySoft = uniq.every((u) => u.issue === 'explain-empty' || u.issue === 'source-empty')
    if (onlySoft) suggested = uniq.some((u) => u.issue === 'answer-pending') ? 'pending-verify' : 'normal'
    // 答案待核实优先于「答案为空」（可选练习，不判分）
    if (suggested === 'answer-abnormal' && q.verificationStatus === 'unverified' && !q.correctAnswer.trim()) suggested = 'pending-verify'

    results.set(q.id, { questionId: q.id, courseId: q.courseId, issues: uniq, suggested, blocked: isBlockedQuality(suggested) })
  }
  return results
}

export interface AuditReport {
  total: number
  byIssue: { issue: QualityIssue; count: number; samples: string[] }[]
  abnormalCount: number
  pendingCount: number
  normalCount: number
  blockedCount: number
  duplicateGroups: { courseId: string; ids: string[]; content: string }[]
  unanswerable: number
  optionAbnormal: number
  explainMissing: number
  answerMissing: number
}

/** 汇总巡检结果（用于质量报告与统计页） */
export function summarizeAudit(questions: Question[], res: Map<string, InspectionResult>): AuditReport {
  const byIssue = new Map<QualityIssue, { count: number; samples: string[] }>()
  let normalCount = 0, pendingCount = 0, abnormalCount = 0, blockedCount = 0
  let unanswerable = 0, optionAbnormal = 0, explainMissing = 0, answerMissing = 0
  const exactGroups = new Map<string, string[]>()
  for (const q of questions) {
    const r = res.get(q.id)
    if (!r) continue
    if (r.suggested === 'normal' || r.suggested === 'manual-ok') normalCount++
    else if (r.suggested === 'pending-verify') pendingCount++
    else abnormalCount++
    if (r.blocked) blockedCount++
    if (!(q.correctAnswer ?? '').trim()) answerMissing++
    if (r.issues.some((i) => i.issue === 'options-letter-only' || i.issue === 'options-dup' || i.issue === 'options-few' || i.issue === 'options-empty' || i.issue === 'options-mismatch')) optionAbnormal++
    if (r.issues.some((i) => i.issue === 'explain-empty')) explainMissing++
    if (r.suggested === 'pending-verify') unanswerable++
    for (const it of r.issues) {
      const cur = byIssue.get(it.issue) ?? { count: 0, samples: [] }
      cur.count++
      if (cur.samples.length < 3) cur.samples.push(q.content.slice(0, 40))
      byIssue.set(it.issue, cur)
    }
    const k = `${q.courseId}::${normStem(q.content)}`
    if (!exactGroups.has(k)) exactGroups.set(k, [])
    exactGroups.get(k)!.push(q.id)
  }
  const duplicateGroups = Array.from(exactGroups.entries()).filter(([, ids]) => ids.length > 1).map(([, ids]) => {
    const q = questions.find((x) => x.id === ids[0])!
    return { courseId: q.courseId, ids, content: q.content.slice(0, 60) }
  })
  return {
    total: questions.length, byIssue: Array.from(byIssue.entries()).map(([issue, v]) => ({ issue, ...v })).sort((a, b) => b.count - a.count),
    abnormalCount, pendingCount, normalCount, blockedCount, duplicateGroups, unanswerable, optionAbnormal, explainMissing, answerMissing,
  }
}
