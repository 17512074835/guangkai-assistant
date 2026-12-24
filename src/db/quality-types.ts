/** v1.1 题库质量管理系统数据模型：质量状态（与答案可信度分开保存）、修改历史、纠错反馈、搜题/审核记录 */

/** 题目质量状态（独立于答案可信度 verificationStatus） */
export type QualityStatus =
  | 'normal'            // 正常
  | 'pending-verify'    // 待核实
  | 'stem-abnormal'     // 题干异常
  | 'options-abnormal'  // 选项异常
  | 'answer-abnormal'   // 答案异常
  | 'explain-abnormal'  // 解析异常
  | 'suspected-dup'     // 疑似重复
  | 'manual-ok'         // 人工确认无误

export const QUALITY_LABELS: Record<QualityStatus, string> = {
  normal: '正常',
  'pending-verify': '待核实',
  'stem-abnormal': '题干异常',
  'options-abnormal': '选项异常',
  'answer-abnormal': '答案异常',
  'explain-abnormal': '解析异常',
  'suspected-dup': '疑似重复',
  'manual-ok': '人工确认无误',
}

export const QUALITY_COLORS: Record<QualityStatus, string> = {
  normal: 'green',
  'pending-verify': 'blue',
  'stem-abnormal': 'red',
  'options-abnormal': 'red',
  'answer-abnormal': 'red',
  'explain-abnormal': 'orange',
  'suspected-dup': 'purple',
  'manual-ok': 'green',
}

/** 题目质量记录（questions 表新增可选字段 qualityStatus / qualityNote / qualityAt；与 verificationStatus 独立） */
export interface QualityRecord {
  questionId: string
  courseId: string
  status: QualityStatus
  /** 检测出的问题类型清单（自动巡检 + 人工标注合并） */
  issues: QualityIssue[]
  /** 人工备注 */
  note?: string
  /** 人工确认时间（标记为 manual-ok / normal 时） */
  confirmedAt?: number
  updatedAt: number
}

export type QualityIssue =
  | 'stem-empty' | 'stem-short' | 'stem-garbled' | 'stem-format'
  | 'options-few' | 'options-empty' | 'options-letter-only' | 'options-dup' | 'options-mismatch'
  | 'answer-empty' | 'answer-format' | 'answer-out-of-range' | 'answer-pending'
  | 'explain-empty' | 'explain-mismatch'
  | 'source-empty'
  | 'duplicate-exact' | 'duplicate-similar'

export const ISSUE_LABELS: Record<QualityIssue, string> = {
  'stem-empty': '题干为空',
  'stem-short': '题干过短',
  'stem-garbled': '题干疑似乱码',
  'stem-format': '题干格式混乱',
  'options-few': '选项数量不足',
  'options-empty': '选项内容为空',
  'options-letter-only': '选项只有字母/序号',
  'options-dup': '选项重复',
  'options-mismatch': '选项与题干不匹配',
  'answer-empty': '标准答案为空',
  'answer-format': '答案格式异常',
  'answer-out-of-range': '答案超出选项范围',
  'answer-pending': '答案待核实',
  'explain-empty': '解析缺失',
  'explain-mismatch': '解析与答案不一致',
  'source-empty': '来源缺失',
  'duplicate-exact': '题干完全重复',
  'duplicate-similar': '题干高度相似',
}

export const ISSUE_TO_STATUS: Record<QualityIssue, QualityStatus> = {
  'stem-empty': 'stem-abnormal',
  'stem-short': 'stem-abnormal',
  'stem-garbled': 'stem-abnormal',
  'stem-format': 'stem-abnormal',
  'options-few': 'options-abnormal',
  'options-empty': 'options-abnormal',
  'options-letter-only': 'options-abnormal',
  'options-dup': 'options-abnormal',
  'options-mismatch': 'options-abnormal',
  'answer-empty': 'answer-abnormal',
  'answer-format': 'answer-abnormal',
  'answer-out-of-range': 'answer-abnormal',
  'answer-pending': 'pending-verify',
  'explain-empty': 'explain-abnormal',
  'explain-mismatch': 'explain-abnormal',
  'source-empty': 'pending-verify',
  'duplicate-exact': 'suspected-dup',
  'duplicate-similar': 'suspected-dup',
}

/** 是否必须隔离出正式练习/模拟考试：只有「题干/选项/答案」这类损坏题才隔离；解析异常与疑似重复仅标记，待核实题可练习但按 pending 不判分 */
export function isBlockedQuality(s: QualityStatus | undefined): boolean {
  return s === 'stem-abnormal' || s === 'options-abnormal' || s === 'answer-abnormal'
}

// ---------------- 题目修改历史（完整快照，支持恢复任意版本） ----------------

export interface QuestionEdit {
  id: string
  questionId: string
  courseId: string
  at: number
  kind: 'manual-edit' | 'adopt-suggestion' | 'restore' | 'confirm-ok' | 'quality-tag'
  /** 修改原因 */
  reason: string
  /** 修改前的完整题目快照（恢复用） */
  before: QuestionSnapshot
  /** 修改后的完整题目快照 */
  after: QuestionSnapshot
  /** 人工确认时间（用户点击确认的时间戳） */
  confirmedAt: number
}

export interface QuestionSnapshot {
  content: string
  options: string[]
  correctAnswer: string
  explanation: string
  verificationStatus: string
  source?: string
  qualityStatus?: QualityStatus
  qualityNote?: string
}

// ---------------- 用户纠错反馈 ----------------

export type FeedbackType =
  | 'stem-wrong' | 'options-incomplete' | 'options-wrong' | 'answer-wrong'
  | 'explain-wrong' | 'duplicate' | 'unclear' | 'other'

export const FEEDBACK_LABELS: Record<FeedbackType, string> = {
  'stem-wrong': '题干错误',
  'options-incomplete': '选项不完整',
  'options-wrong': '选项错误',
  'answer-wrong': '标准答案错误',
  'explain-wrong': '解析错误',
  duplicate: '题目重复',
  unclear: '题目无法理解',
  other: '其他问题',
}

export interface UserFeedback {
  id: string
  questionId: string
  courseId: string
  type: FeedbackType
  content: string
  submittedAt: number
  /** 处理状态（进入题库管理/审核流程后更新） */
  status: 'open' | 'resolved' | 'dismissed'
  resolvedAt?: number
  note?: string
}

// ---------------- 联网搜题 / AI 审核 ----------------

export interface LookupSource {
  title: string
  url: string
  kind: 'official' | 'textbook' | 'exam' | 'other'
  /** 该来源给出的答案（原始识别） */
  answer: string
  snippet: string
  /** 与当前题目的匹配程度 0~1 */
  matchScore: number
  /** 该来源是否给出与当前答案不同的答案 */
  differs: boolean
}

export type Confidence = 'high' | 'medium' | 'low' | 'conflict' | 'none'

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: '高可信度，建议采纳',
  medium: '中等可信度，需要谨慎确认',
  low: '低可信度，不建议采纳',
  conflict: '来源冲突，无法确定',
  none: '没有找到有效答案',
}

export interface AiReview {
  /** 是否成功调用 AI */
  ran: boolean
  /** 审核理由（AI 的分析；AI 不修改题库） */
  reasoning: string
  /** AI 给出的置信度判断（与确定性比对交叉，最终取保守值） */
  confidence?: Confidence
  /** AI 建议答案（仅建议，不落库） */
  suggestedAnswer?: string
  /** AI 建议解析（仅建议） */
  suggestedExplanation?: string
  /** 是否匹配当前题目 */
  matchesQuestion?: boolean
  error?: string
}

export interface LookupRecord {
  id: string
  questionId: string
  courseId: string
  /** 搜题时间 */
  at: number
  /** 搜索词 */
  query: string
  /** 搜索服务 */
  provider: string
  /** 确定性比对结论 */
  verdict: 'official' | 'cross' | 'single' | 'disputed' | 'unverified'
  /** 确定性比对建议答案（空 = 没搜到） */
  suggestedAnswer: string
  /** 确定性摘要 */
  summary: string
  sources: LookupSource[]
  /** 当时题目的答案（原答案，不修改） */
  originalAnswer: string
  ai: AiReview
  /** 最终展示给用户的置信度（取确定性 + AI 的保守值） */
  confidence: Confidence
  /** 是否已被用户采用（人工确认后置 true） */
  adopted?: boolean
  adoptedAt?: number
  /** 是否被人工标记为「无法核实」 */
  dismissed?: boolean
}

/** 需要搜题的自动识别条件 */
export interface SearchCandidate {
  questionId: string
  courseId: string
  reason: 'no-answer' | 'unverified' | 'low-confidence' | 'manual'
  label: string
}

/** AI 审核提示词（只做分析，不修改） */
export const AI_REVIEW_SYSTEM =
  '你是题库审核助手。只根据给出的“题目”和“联网搜索结果”做判断，不得凭空编造答案，不得声称搜索到了没出现的内容，不得宣称自己的结论是平台标准答案。输出严格 JSON：{"matchesQuestion":true/false,"answer":"建议答案或空字符串","explanation":"建议解析或空字符串","confidence":"high|medium|low|conflict|none","reasoning":"审核理由"}。confidence 含义：high=多个可靠来源一致且与题目匹配；medium=单一或来源较可靠但需谨慎；low=来源不可靠或匹配度低；conflict=来源互相矛盾；none=没有找到有效答案。如果搜索结果与题目不匹配，matchesQuestion 必须为 false 且 answer 为空。'

export interface QuestionModel {
  content: string
  type: string
  options: string[]
  correctAnswer: string
  explanation?: string
  courseName?: string
  knowledgePoint?: string
}

/** 快速结构检测（不依赖 qualityStatus）：题目明显损坏（损坏题不进入随机练习/模拟考试） */
export function looksStructurallyBroken(q: { type: string; content: string; options?: string[]; correctAnswer?: string }): boolean {
  const c = (q.content ?? '').trim()
  if (!c) return true
  if ((q.type === 'single' || q.type === 'multiple')) {
    const opts = (q.options ?? []).map((o) => (o ?? '').trim())
    if (opts.length < 2) return true
    if (opts.some((o) => !o)) return true
    // 选项全是单字母（A-H）或单字母加点 → 内容缺失
    const letterOnly = opts.filter((o) => /^[A-Ha-h]$|^[A-Ha-h][.．、)）]$/.test(o))
    if (letterOnly.length >= 2) return true
    // 所有选项完全相同 → 无法区分答案
    if (opts.every((o) => o === opts[0])) return true
  }
  return false
}