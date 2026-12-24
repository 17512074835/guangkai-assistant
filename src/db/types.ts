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
  createdAt: number
  updatedAt: number
}

export interface WrongQuestion {
  id: string
  courseId: string
  questionId: string
  userAnswer: string
  correctAnswer: string
  errorCount: number
  mastered: boolean
  createdAt: number
  updatedAt: number
}

export interface AnswerHistory {
  id: string
  courseId: string
  questionId: string
  roundId?: string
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

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: '单选题',
  multiple: '多选题',
  judge: '判断题',
  fill: '填空题',
  short: '简答题',
}

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: '答案待核实',
  'source-answer': '来源答案',
  'verified-original': '原题已核实',
  'verified-official': '官方资料已核实',
  'cross-checked': '多来源交叉验证',
  'platform-confirmed': '平台答案已确认',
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
