/** 广开智能答题助手 — 数据模型（Dexie / IndexedDB） */

import type { QualityStatus } from './quality-types'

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
  /** 用户人工核对后确认的答案（v1.1） */
  | 'user-confirmed'

export interface Course {
  id: string
  name: string
  description: string
  /** v1.6.0：重点课程标星（🌟 置顶显示） */
  starred?: boolean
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
  /** v1.1 题目质量状态（与答案可信度 verificationStatus 独立保存；不填视为正常） */
  qualityStatus?: QualityStatus
  /** v1.1 质量备注（人工说明） */
  qualityNote?: string
  /** v1.1 质量状态最近更新时间 */
  qualityAt?: number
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
  /** v1.4.3：连续答对次数（答对才加，答错清零；达到 WRONG_MASTERED_STREAK 次才移出待复习 / 标为已掌握） */
  correctStreak?: number
  /** v1.4.3：历史累计答对次数（仅展示用，不清零） */
  correctCount?: number
  /** 重点错题收藏 */
  starred?: boolean
  createdAt: number
  updatedAt: number
}

/** v1.4.3：错题要连续答对多少次才算「掌握」（移出待复习） */
export const WRONG_MASTERED_STREAK = 5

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
  /** v1.6.0：中途退出后可恢复的轮次（按科目顺序刷题/错题复习）；知识点专项、冒险、单题不标 */
  resumable?: boolean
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
  'user-confirmed': '用户人工确认',
}

// ---------------- 每日打卡与奖励系统 ----------------

export type RewardTaskId = 'checkin' | 'short' | 'short1' | 'answer10' | 'answer50' | 'review'

/** 每日打卡记录（按本地日期 YYYY-MM-DD 唯一；同一天只有一条，重复调用不会重复发奖） */
export interface RewardDay {
  /** 本地日期 YYYY-MM-DD（主键） */
  date: string
  checkedInAt?: number
  /** 签到来源：手动签到 / 有效答题自动签到 */
  checkInSource?: 'manual' | 'auto'
  /** 当天已判分的不同题目 id（同一题一天只算一道有效答题） */
  answerIds: string[]
  /** 当天已复习（答对/重做）的错题题 id */
  reviewedIds: string[]
  /** 当天任务是否已领取：taskId → 领取时间戳 */
  claimed: Partial<Record<RewardTaskId, number>>
  /** 当天已经发放过的连续签到里程碑（3 / 7 / 30…） */
  streakMilestones: number[]
  /** 当天已获得积分（含被每日上限截断后的实际到账） */
  earned: number
  updatedAt: number
}

export type LedgerType =
  | 'checkin'
  | 'answer10'
  | 'answer50'
  | 'review'
  | 'streak3'
  | 'streak7'
  | 'streak30'
  | 'chest'
  | 'challenge'
  | 'map'
  | 'medal'
  | 'dress'
  | 'adjust'

/** 积分明细（每一笔积分变化都有记录，永久保留） */
export interface RewardLedgerEntry {
  id: string
  /** 本地日期 YYYY-MM-DD */
  date: string
  at: number
  type: LedgerType
  delta: number
  note: string
  /** 入账后的积分余额 */
  balanceAfter: number
}

/** 已解锁的成就勋章（每个 id 只解锁一次） */
export interface AchievementRecord {
  id: string
  unlockedAt: number
  title: string
}

/** 奖励系统元数据（存在 meta 表 key='reward-profile'） */
export interface RewardProfile {
  /** 单调时钟防回拨：见过的最大时间戳 */
  clockFloor: number
  createdAt: number
}

export interface RewardRule {
  id: RewardTaskId
  label: string
  points: number
  /** 每日积分上限（不含连续签到奖励说明见 REWARD_DAILY_CAP） */
  description: string
}

export const REWARD_RULES: RewardRule[] = [
  { id: 'checkin', label: '每日签到', points: 5, description: '每天首次签到（或当天完成至少 1 道有效答题自动签到），每天只发一次' },
  { id: 'answer10', label: '完成 10 道有效答题', points: 5, description: '当天不同题目、已判分的答题达到 10 道' },
  { id: 'answer50', label: '完成 50 道有效答题', points: 15, description: '当天不同题目、已判分的答题达到 50 道' },
  { id: 'review', label: '完成全部复习任务', points: 10, description: '当天复习过错题，且错题本当前没有未掌握的错题' },
]

export const STREAK_BONUSES: { days: number; points: number }[] = [
  { days: 3, points: 10 },
  { days: 7, points: 30 },
  { days: 30, points: 100 },
]

/** 每日积分上限（含签到、任务和连续签到奖励；超出部分不再发放） */
export const REWARD_DAILY_CAP = 100

export const ACHIEVEMENTS: { id: string; title: string; description: string }[] = [
  { id: 'first-checkin', title: '第一次打卡', description: '完成第一次学习签到' },
  { id: 'streak-3', title: '连续签到 3 天', description: '连续签到达到 3 天' },
  { id: 'streak-7', title: '连续签到 7 天', description: '连续签到达到 7 天' },
  { id: 'streak-30', title: '连续签到 30 天', description: '连续签到达到 30 天' },
  { id: 'answers-100', title: '累计答题 100 题', description: '累计完成 100 道不同的有效答题' },
  { id: 'answers-500', title: '累计答题 500 题', description: '累计完成 500 道不同的有效答题' },
  { id: 'answers-1000', title: '累计答题 1000 题', description: '累计完成 1000 道不同的有效答题' },
  { id: 'course-complete', title: '首次完成一门课程的全部题目', description: '某门课程的所有题目都已答过' },
  { id: 'exam-first', title: '首次完成一次模拟考试', description: '完成并交卷第一场模拟考试' },
]

export const LEVELS: { minPoints: number; name: string }[] = [
  { minPoints: 0, name: '学习新手' },
  { minPoints: 100, name: '学习学徒' },
  { minPoints: 300, name: '学习达人' },
  { minPoints: 600, name: '进阶学霸' },
  { minPoints: 1000, name: '超级学霸' },
  { minPoints: 2000, name: '知识大师' },
]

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
