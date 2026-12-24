/** 广开智能答题助手 — 数据模型（Dexie / IndexedDB） */

export type QuestionType = 'single' | 'multiple' | 'judge' | 'fill' | 'short'

/**
 * 核查状态：
 * - unverified        答案待核实（无答案或尚未核查，不参与自动判分）
 * - source-answer     来源答案（手动录入 / 文档导入时自带答案，可直接判分）
 * - verified-original 原题已核实
 * - verified-official 官方资料已核实
 * - cross-checked     多来源交叉验证
 * - platform-confirmed平台答案已确认（最高优先级）
 */
export type VerificationStatus =
  | 'unverified'
  | 'source-answer'
  | 'verified-original'
  | 'verified-official'
  | 'cross-checked'
  | 'platform-confirmed'
  /** 核查后只有一个来源给出该答案（仅供参考，不等同于确认） */
  | 'single-source'

export interface Course {
  id: string
  name: string
  description: string
  createdAt: number
  updatedAt: number
}

export interface Question {
  id: string
  courseId: string
  type: QuestionType
  content: string
  options: string[]
  correctAnswer: string
  explanation: string
  source: string
  verificationStatus: VerificationStatus
  /** 知识点（可选；不填时由薄弱知识点分析自动推断） */
  knowledgePoint?: string
  /** 最初录入时的答案（保留原答案） */
  originalAnswer?: string
  /** 答案修改历史（人工修改 / 采用核查答案 / 平台答案覆盖） */
  answerHistory?: AnswerEdit[]
  createdAt: number
  updatedAt: number
}

export interface AnswerEdit {
  at: number
  from: string
  to: string
  action: 'manual-edit' | 'adopt-check' | 'adopt-platform'
  note: string
}

export interface WrongQuestion {
  id: string
  courseId: string
  questionId: string
  userAnswer: string
  correctAnswer: string
  errorCount: number
  mastered: boolean
  /** 重点错题收藏 */
  starred?: boolean
  createdAt: number
  updatedAt: number
}

export interface AnswerHistory {
  id: string
  courseId: string
  questionId: string
  roundId?: string
  /** 模拟考试 id（模拟考试交卷判分产生的记录） */
  examId?: string
  userAnswer: string
  correctAnswer: string
  isCorrect: boolean
  /** 答案为待核实时，不参与判分 */
  pending?: boolean
  answeredAt: number
}

export type RoundMode = 'normal' | 'wrong'

export interface Round {
  id: string
  courseId: string
  mode: RoundMode
  questionIds: string[]
  status: 'in_progress' | 'finished'
  startedAt: number
  finishedAt?: number
}

// ---------------- 模拟考试 ----------------

/** 一道题的作答草稿（考试进行中，交卷前不判分） */
export interface ExamAnswer {
  questionId: string
  /** 选择题：字母集合；判断题：对/错；简答/填空：文字 */
  answer: string
  /** 标记不确定 */
  flagged: boolean
  updatedAt: number
}

export interface ExamResultItem {
  questionId: string
  answer: string
  correctAnswer: string
  /** correct / wrong / pending（未判分：答案待核实，或简答填空待人工自评） */
  status: 'correct' | 'wrong' | 'pending'
  /** 简答/填空自评结果（null = 尚未自评） */
  selfGrade?: 'correct' | 'wrong' | null
}

export interface Exam {
  id: string
  courseId: string
  title: string
  /** 考试时长（分钟） */
  durationMinutes: number
  questionIds: string[]
  status: 'in_progress' | 'finished'
  startedAt: number
  /** 正式交卷时间 */
  finishedAt?: number
  /** 交卷时的实际用时（毫秒）；进行中为 null */
  elapsedMs?: number
  /** 作答草稿：questionId → 答案与标记（交卷前不判分） */
  answers?: Record<string, { answer: string; flagged?: boolean }>
  /** 交卷后统一判分的明细 */
  results?: ExamResultItem[]
}

// ---------------- 答案联网核查 ----------------

/** 核查结论状态（与 Question.verificationStatus 对应，但独立保存，不直接覆盖题目答案） */
export type CheckVerdict =
  | 'official'
  | 'cross'
  | 'single'
  | 'disputed'
  | 'unverified'

export const CHECK_VERDICT_LABELS: Record<CheckVerdict, string> = {
  official: '官方答案已确认',
  cross: '多来源交叉验证',
  single: '单一来源参考',
  disputed: '答案存在争议',
  unverified: '暂时无法核实',
}

export interface CheckSource {
  title: string
  url: string
  /** 来源类型：official / textbook / exam / other */
  kind: 'official' | 'textbook' | 'exam' | 'other'
  /** 该来源给出的答案（原样记录） */
  answer: string
  /** 来源片段，便于用户核对 */
  snippet: string
}

export interface VerificationRecord {
  id: string
  /** 同一道题的多次核查按 checkedAt 倒序取最新 */
  questionId: string
  courseId: string
  checkedAt: number
  verdict: CheckVerdict
  /** 当时题目的答案（保留原答案） */
  originalAnswer: string
  /** 核查结论给出的答案（没有则为空） */
  suggestedAnswer: string
  summary: string
  sources: CheckSource[]
  /** 核查方式：single / batch */
  mode: 'single' | 'batch'
  /** 用户是否已确认采用（平台答案 / 官方答案） */
  adopted?: boolean
  adoptedAt?: number
}

export interface PlatformAnswerRecord {
  id: string
  questionId: string
  courseId: string
  answer: string
  /** 截图文件名或说明 */
  note: string
  /** 截图数据（仅本机保存；可选） */
  imageDataUrl?: string
  addedAt: number
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  fill: '填空题',
  short: '简答题',
}

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: '暂时无法核实',
  'source-answer': '来源答案（未联网核查）',
  'verified-original': '官方答案已确认',
  'verified-official': '官方答案已确认',
  'cross-checked': '多来源交叉验证',
  'platform-confirmed': '平台答案已确认',
  'single-source': '单一来源参考',
}

export function isAnswerPending(q: Pick<Question, 'correctAnswer' | 'verificationStatus'>): boolean {
  return q.verificationStatus === 'unverified' || !q.correctAnswer || !q.correctAnswer.trim()
}

export const OPTION_LETTERS = 'ABCDEFGH'

export function optionLetter(index: number): string {
  return OPTION_LETTERS[index] ?? String(index + 1)
}

/** 把正确答案统一成规范形式：选择题为排序后的字母串（如 "AC"），判断题为 "对"/"错" */
export function normalizeAnswer(type: QuestionType, raw: string): string {
  const t = (raw ?? '').trim()
  if (type === 'judge') {
    if (/^(对|正确|√|✓|✔|T|true|是)$/i.test(t)) return '对'
    if (/^(错|错误|×|✗|✘|F|false|否)$/i.test(t)) return '错'
    return t
  }
  if (type === 'single' || type === 'multiple') {
    const letters = (t.toUpperCase().match(/[A-H]/g) ?? [])
    const uniq = Array.from(new Set(letters)).sort()
    return uniq.join('')
  }
  return t
}

export function answersEqual(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase()
}
