/** v1.1 联网搜题 + AI 审核：
 *  - 复用现有 webSearch（SearXNG/Tavily/Serper/博查/Bing）
 *  - 只展示、只建议，绝不写入题库
 *  - 确定性比对 + AI 审核交叉；AI 失败/未配置时自动降级为确定性结果
 */
import type { Question } from '../db/types'
import { localDateStr } from '../db/reward'
import { webSearch, loadSearchSettings, type SearchSettings, type SearchResult } from './search'
import { loadAiSettings, callDeepSeek } from './ai'
import type { LookupRecord, LookupSource, Confidence, AiReview, QualityStatus } from '../db/quality-types'
import { AI_REVIEW_SYSTEM } from '../db/quality-types'

// ---------- 归一化 ----------

function norm(s: string): string {
  return (s ?? '').toLowerCase().replace(/[\s\u00a0\u3000，。；、,.;:：""''（）()【】[\]？?！!]/g, '')
}

const JUDGE_TRUE = /^(对|正确|√|✓|✔|T|true|是)$/i
const JUDGE_FALSE = /^(错|错误|×|✗|✘|F|false|否)$/i

/** 把任意答案文本规范到题目题型（识别不出返回空串，绝不猜） */
export function normalizeAnswerForType(q: Pick<Question, 'type' | 'options'>, raw: string): string {
  const r = (raw ?? '').trim()
  if (!r) return ''
  if (q.type === 'judge') {
    if (JUDGE_TRUE.test(r)) return '对'
    if (JUDGE_FALSE.test(r)) return '错'
    return ''
  }
  if (q.type === 'single' || q.type === 'multiple') {
    const letters = Array.from(new Set((r.toUpperCase().match(/[A-H]/g) ?? []))).sort()
    if (!letters.length) return ''
    if (q.type === 'single' && letters.length !== 1) return ''
    if (letters.some((L) => L.charCodeAt(0) - 65 >= (q.options?.length ?? 0))) return ''
    return letters.join('')
  }
  // 简答/填空：返回原文（截断 300 字）
  return r.slice(0, 300)
}

/** 从一段搜索文字里找「明确给出的答案」 */
export function extractAnswers(text: string): string[] {
  const hits: string[] = []
  const re = /(?:正确答案|参考答案|标准答案|答案|answer)\s*[：:为是]?\s*([A-H](?:\s*[、,，]?\s*[A-H]){0,3}|对|错|正确|错误|√|×|true|false)(?![A-Za-z0-9])/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) { hits.push(m[1].trim()); if (hits.length >= 8) break }
  return hits
}

/** 关键词集合：题干（去标点后的所有 3 字以上的片段）+ 选项关键片段 */
function tokens(q: Question): string[] {
  const out: string[] = []
  const stem = norm(q.content)
  for (let i = 0; i + 4 <= stem.length && i < 60; i += 2) out.push(stem.slice(i, i + 4))
  for (const o of (q.options ?? []).slice(0, 6)) {
    const s = norm(o)
    if (s.length >= 2) out.push(s.slice(0, Math.min(6, s.length)))
  }
  return Array.from(new Set(out)).slice(0, 40)
}

/** 计算搜索结果与题目的匹配度 0~1（看题干片段 + 选项片段有多少出现在结果里） */
export function matchScore(q: Question, text: string): number {
  const t = norm(text)
  if (!t) return 0
  const tk = tokens(q)
  if (!tk.length) return 0
  let hit = 0
  for (const k of tk) if (t.includes(k)) hit++
  // 题干整体出现在结果里 → 强信号
  const stemNorm = norm(q.content.replace(/[（(]\s*[）)]/g, '').slice(0, 40))
  const whole = stemNorm.length >= 8 && t.includes(stemNorm)
  const score = hit / tk.length
  return Math.min(1, score * 1.2 + (whole ? 0.35 : 0))
}

/** 判断一条结果是否在讲这道题（宽松阈值） */
export function looksLikeQuestion(q: Question, text: string): boolean {
  const t = norm(text)
  if (!t) return false
  if (matchScore(q, text) >= 0.22) return true
  // 题干 первые 8 字连续出现
  const s = norm(q.content)
  return s.length >= 8 && t.includes(s.slice(0, Math.min(12, s.length)))
}

export interface ConfirmOutcome {
  /** 确定性结论 */
  verdict: 'official' | 'cross' | 'single' | 'disputed' | 'unverified'
  suggestedAnswer: string
  summary: string
  sources: LookupSource[]
  confidence: Confidence
}

/**
 * 确定性分析：对每条搜索结果分类、抽取答案、投票、给出置信度。
 * 不调用 AI，不修改任何数据。
 */
export function analyzeResults(q: Pick<Question, 'content' | 'options' | 'correctAnswer' | 'type'>, results: SearchResult[]): ConfirmOutcome {
  const sources: LookupSource[] = []
  const votes = new Map<string, LookupSource[]>()
  let hasConflict = false
  for (const r of results) {
    const text = `${r.title}\n${r.snippet}`
    const score = matchScore(q as Question, text)
    const relevant = looksLikeQuestion(q as Question, text)
    const ansList = extractAnswers(text).map((a) => normalizeAnswerForType(q as Question, a)).filter(Boolean)
    if (!relevant && !ansList.length) continue
    const uniqAns = Array.from(new Set(ansList))
    const answer = uniqAns[0] ?? ''
    if (uniqAns.length > 1) hasConflict = true
    const cur = normalizeAnswerForType(q, q.correctAnswer)
    const differs = !!answer && answer !== cur
    const kind = classifySource(r.url, r.title)
    const src: LookupSource = { title: r.title || '（无标题）', url: r.url, kind, answer, snippet: r.snippet.slice(0, 400), matchScore: Math.round(score * 100) / 100, differs }
    sources.push(src)
    for (const a of uniqAns) { if (!votes.has(a)) votes.set(a, []); votes.get(a)!.push(src) }
  }
  const ranked = Array.from(votes.entries()).sort((a, b) => b[1].length - a[1].length)
  const distinct = ranked.length
  const topVotes = ranked[0]?.[1].length ?? 0
  let verdict: ConfirmOutcome['verdict'] = 'unverified'
  let suggestedAnswer = ''
  let summary = ''
  let confidence: Confidence = 'none'

  if (sources.length === 0) { summary = '没有找到与这道题相关的网页，未获得有效答案。'; confidence = 'none' }
  else if (hasConflict || (distinct > 1 && topVotes === ranked[1]?.[1].length)) {
    verdict = 'disputed'; confidence = 'conflict'
    summary = `多个来源给出的答案不一致（${ranked.map(([a, s]) => `${a}×${s.length}`).join('，')}），无法确定。`
  } else if (topVotes >= 2 && distinct === 1) {
    suggestedAnswer = ranked[0][0]
    const allOfficial = ranked[0][1].every((s) => s.kind === 'official')
    verdict = allOfficial ? 'official' : 'cross'
    confidence = allOfficial ? 'high' : 'medium'
    summary = allOfficial ? `官方/教材来源确认答案 ${suggestedAnswer}。` : `${topVotes} 个来源一致给出答案 ${suggestedAnswer}（非官方来源，仅供参考）。`
  } else if (topVotes === 1) {
    suggestedAnswer = ranked[0][0]
    const src = ranked[0][1][0]
    verdict = src.kind === 'official' ? 'official' : 'single'
    confidence = src.kind === 'official' ? 'medium' : 'low'
    summary = src.kind === 'official' ? `官方/教材来源给出答案 ${suggestedAnswer}（单来源）。` : `仅 1 个来源给出答案 ${suggestedAnswer}，置信度低，仅供参考。`
  } else {
    summary = `找到 ${sources.length} 条相关网页，但没有明确给出可用于本题型的答案。`; confidence = 'none'
  }
  return { verdict, suggestedAnswer, summary, sources: sources.sort((a, b) => b.matchScore - a.matchScore), confidence }
}

function classifySource(url: string, title: string): LookupSource['kind'] {
  const u = (url ?? '').toLowerCase()
  const t = (title ?? '').toLowerCase()
  if (/(\.edu\.cn|\.edu\/|\.edu$|ougd\.cn|ouchn\.edu|moe\.gov|gdou\.edu|开放大学|open\.edu)/.test(u) || /开放大学|官方|教材|考试大纲|教育部/.test(t)) return 'official'
  if (/(题库|试题|真题|模拟|考试|答案解析|练习题|quiz|exam)/.test(t)) return 'exam'
  if (/(book|textbook|library|press|教材|出版社|文库|mooc|超星|学习通)/.test(u + ' ' + t)) return 'textbook'
  return 'other'
}

/** 生成搜索词：完整题干 + 选项片段 + 课程名（尽量完整匹配） */
export function buildLookupQuery(q: Pick<Question, 'content' | 'options'>, courseName?: string): string {
  const stem = q.content.replace(/\s+/g, ' ').trim().slice(0, 90)
  const opts = (q.options ?? []).slice(0, 3).map((o) => o.slice(0, 16)).join(' ')
  return [stem, opts, courseName ? `${courseName} 答案` : '答案'].filter(Boolean).join(' ').trim()
}

/** 置信度取保守值：确定性 + AI 两者中更低的 */
const RANK: Record<Confidence, number> = { high: 4, medium: 3, low: 2, conflict: 1, none: 0 }
export function conservativeConfidence(a: Confidence, b: Confidence | undefined): Confidence {
  if (!b) return a
  return RANK[a] <= RANK[b] ? a : b
}

/** AI 审核（只分析、只建议；未配置或失败时返回 ran=false 的降级结果，不阻塞） */
export async function aiReview(q: Question, outcome: ConfirmOutcome, courseName?: string): Promise<AiReview> {
  const settings = loadAiSettings()
  if (!settings.apiKey.trim()) return { ran: false, reasoning: '未配置 DeepSeek API Key，已跳过 AI 审核（仍展示确定性搜索结果）', error: '未配置 DeepSeek API Key' }
  if (!outcome.sources.length) return { ran: false, reasoning: '没有搜索结果可供审核' }
  const srcText = outcome.sources.slice(0, 6).map((s, i) => `[${i + 1}] ${s.title}\n${s.url}\n${s.snippet}`).join('\n\n')
  const opts = (q.options ?? []).map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n')
  const user = [
    `题目（${q.type}）：${q.content}`,
    opts ? `选项：\n${opts}` : '',
    `当前答案：${q.correctAnswer || '（空）'}`,
    courseName ? `课程：${courseName}` : '',
    `联网搜索结果：\n${srcText}`,
    '请只依据以上内容判断并输出 JSON。',
  ].filter(Boolean).join('\n\n')
  try {
    const text = await callDeepSeek([
      { role: 'system', content: AI_REVIEW_SYSTEM },
      { role: 'user', content: user },
    ], settings, 45000)
    const jsonText = text.replace(/^[^{]*/, '').replace(/[^}]*$/, '')
    const j = JSON.parse(jsonText) as { matchesQuestion?: boolean; answer?: string; explanation?: string; confidence?: string; reasoning?: string }
    const conf = j.confidence === 'high' || j.confidence === 'medium' || j.confidence === 'low' || j.confidence === 'conflict' || j.confidence === 'none' ? j.confidence : 'low'
    const ans = j.matchesQuestion === false ? '' : normalizeAnswerForType(q, j.answer ?? '')
    return {
      ran: true, matchesQuestion: j.matchesQuestion !== false,
      suggestedAnswer: ans || undefined,
      suggestedExplanation: (j.explanation ?? '').trim() ? String(j.explanation).slice(0, 800) : undefined,
      confidence: conf as Confidence, reasoning: String(j.reasoning ?? '').slice(0, 1000) || '（AI 未给出理由）',
    }
  } catch (e) {
    return { ran: false, reasoning: `AI 审核不可用（${e instanceof Error ? e.message : '未知错误'}），已降级为确定性搜索结果`, error: e instanceof Error ? e.message : '未知错误' }
  }
}

export interface LookupOutcome {
  record: LookupRecord
  /** 供 UI 展示的当前题目最新快照标识 */
  questionId: string
}

/**
 * 对一道题联网搜题 + AI 审核，生成待审核记录（只写 lookups 表，不修改题目）。
 * AI 未配置/失败时自动降级；搜索服务未配置时抛错（由 UI 提示去设置）。
 */
export async function lookupQuestion(q: Question, opts: { courseName?: string; searchSettings?: SearchSettings; now?: number } = {}): Promise<LookupRecord> {
  const settings = opts.searchSettings ?? loadSearchSettings()
  const now = opts.now ?? Date.now()
  const query = buildLookupQuery(q, opts.courseName)
  const results = await webSearch(query, settings, 8)
  const outcome = analyzeResults(q, results)
  const ai = await aiReview(q, outcome, opts.courseName)
  // 最终建议答案：确定性优先；若确定性没有答案而 AI 有（且 AI 认为匹配），采用 AI 建议但置信度取 AI 的
  let suggested = outcome.suggestedAnswer
  let confidence = outcome.confidence
  if (!suggested && ai.ran && ai.suggestedAnswer && ai.matchesQuestion) {
    suggested = ai.suggestedAnswer
    confidence = conservativeConfidence('medium', ai.confidence)
  } else if (ai.ran) {
    confidence = conservativeConfidence(confidence, ai.confidence)
    if (ai.matchesQuestion === false) { suggested = ''; confidence = 'none' }
  }
  const record: LookupRecord = {
    id: `lk_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    questionId: q.id, courseId: q.courseId, at: now, query, provider: settings.provider,
    verdict: outcome.verdict, suggestedAnswer: suggested, summary: outcome.summary,
    sources: outcome.sources, originalAnswer: q.correctAnswer, ai, confidence,
  }
  return record
}

/** 质量状态建议（搜题完成后给 UI 提示，不自动写入） */
export function lookupStatusHint(record: LookupRecord): { status: QualityStatus; hint: string } {
  if (record.confidence === 'conflict') return { status: 'pending-verify', hint: '来源冲突，需人工判断' }
  if (record.confidence === 'high' || record.confidence === 'medium') return { status: 'pending-verify', hint: '有建议答案，等待人工确认' }
  if (record.confidence === 'low') return { status: 'pending-verify', hint: '低可信度建议，谨慎确认' }
  return { status: 'pending-verify', hint: '未找到有效答案' }
}

export { localDateStr }
