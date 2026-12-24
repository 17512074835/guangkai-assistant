/** 答案联网核查：把搜索结果与题目答案做确定性比对，绝不把 AI 推测当标准答案 */
import type { CheckSource, CheckVerdict, Question, VerificationRecord } from '../db/types'
import { webSearch, type SearchSettings } from './search'

/** 来源可信度分级：官方教材/课程资料 > 题库/考试 > 其他 */
export function classifySource(url: string, title: string): CheckSource['kind'] {
  const u = (url ?? '').toLowerCase()
  const t = (title ?? '').toLowerCase()
  if (/(\.edu\.cn|\.edu\/|\.edu$|ougd\.cn|ouchn\.edu|moe\.gov|gdou\.edu|开放大学)/.test(u) || /开放大学|官方|教材|考试大纲|教育部/.test(t)) return 'official'
  if (/(题库|试题|真题|模拟|考试|答案解析|练习题|quiz|exam)/.test(t)) return 'exam'
  if (/(book|textbook|library|press|教材|出版社|文库|mooc|超星|学习通)/.test(u + ' ' + t)) return 'textbook'
  return 'other'
}

function norm(s: string): string {
  return (s ?? '').toLowerCase().replace(/[\s\u00a0，。；、,.;:：""''（）()【】[\]]/g, '')
}

interface AnswerHit {
  answer: string
  raw: string
}

/**
 * 从一段文字里找「明确给出的答案」：
 * - 选择题：出现「正确答案：X」「答案：A、C」这类字样
 * - 判断题：出现「答案：对/错/正确/错误」
 * - 没有明确答案字样时不猜
 */
export function extractStatedAnswers(text: string): AnswerHit[] {
  const hits: AnswerHit[] = []
  const t = norm(text)
  if (!t) return hits
  // 明确答案标记（中英文都认）；多选字母允许连写（AC）或用顿号/逗号分隔（A、C）
  const re = /(?:正确答案|参考答案|标准答案|答案|answer)\s*[：:为是]?\s*([A-H](?:\s*[、,，]?\s*[A-H]){0,3}|对|错|正确|错误|√|×|true|false)(?![A-Za-z0-9])/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const raw = m[1].trim()
    hits.push({ answer: raw, raw: m[0] })
    if (hits.length >= 8) break
  }
  return hits
}

function normalizeHit(raw: string, q: Question): string {
  const r = raw.trim()
  if (q.type === 'judge') {
    if (/^(对|正确|√|true)$/i.test(r)) return '对'
    if (/^(错|错误|×|false)$/i.test(r)) return '错'
    return ''
  }
  if (q.type === 'single' || q.type === 'multiple') {
    const letters = Array.from(new Set((r.toUpperCase().match(/[A-H]/g) ?? []))).sort().join('')
    if (!letters || letters.length > 4) return ''
    // 字母必须在选项范围内
    if (Array.from(letters).some((L) => L.charCodeAt(0) - 65 >= q.options.length)) return ''
    return letters
  }
  return ''
}

/** 把来源的答案和题目当前答案做比较；返回 answer 为归一化后的答案（未识别则空） */
export function classifyHit(text: string, q: Question): { answer: string; conflict: boolean; matched: boolean } {
  const raws = extractStatedAnswers(text).map((h) => normalizeHit(h.answer, q)).filter(Boolean)
  if (raws.length === 0) return { answer: '', conflict: false, matched: false }
  const cur = normalizeHit(q.correctAnswer, q)
  const uniq = Array.from(new Set(raws))
  const conflict = uniq.some((x) => x !== uniq[0])
  const matched = cur ? uniq.includes(cur) : false
  return { answer: uniq[0], conflict, matched }
}

/** 判断一个网页标题/摘要是否真的在讲这道题（题干关键片段出现） */
export function looksRelevant(text: string, q: Question): boolean {
  const t = norm(text)
  const stem = norm(q.content.replace(/[（(]\s*[）)]/g, ' ').replace(/[A-H][.．、]/g, ' '))
  if (!stem) return false
  // 取题干前 8 个非标点字符作为指纹
  const fingerprint = stem.slice(0, Math.min(10, stem.length))
  if (fingerprint.length >= 5 && t.includes(fingerprint)) return true
  // 或用题干里的连续 6 字片段
  for (let i = 0; i + 6 <= stem.length && i < 20; i += 3) {
    if (t.includes(stem.slice(i, i + 6))) return true
  }
  return false
}

export interface VerifyOutcome {
  verdict: CheckVerdict
  suggestedAnswer: string
  summary: string
  sources: CheckSource[]
}

/**
 * 单题核查：执行一次联网搜索 → 对前几条结果做答案比对 → 给出结论。
 * 规则：
 * - 官方来源（.edu.cn / ougd.cn / 教材）明确给出答案 → official（若与当前答案不同仍记为 official 并提示）
 * - 两个及以上独立来源给出同一答案 → cross
 * - 只有一个来源给出答案 → single
 * - 多个来源给出互相矛盾的答案 → disputed
 * - 都没有明确答案 → unverified
 * 绝不使用 AI 猜测填充答案。
 */
export async function verifyQuestionOnline(q: Question, settings?: SearchSettings): Promise<VerifyOutcome> {
  const query = buildQuery(q)
  const results = await webSearch(query, settings, 5)
  return analyzeSearchResults(q, results)
}

export function buildQuery(q: Question): string {
  const stem = q.content.replace(/[（(]\s*[）)]/g, ' ').replace(/\s+/g, ' ').trim()
  // 题干太长只取前 60 字，避免搜索引擎无结果
  const short = stem.length > 60 ? stem.slice(0, 60) : stem
  if (q.options.length > 0) {
    const opt = q.options.slice(0, 2).map((o) => o.slice(0, 12)).join(' ')
    return `${short} ${opt} 答案`
  }
  return `${short} 答案`
}

export function analyzeSearchResults(q: Question, results: { title: string; url: string; snippet: string }[]): VerifyOutcome {
  const sources: CheckSource[] = []
  const answerVotes = new Map<string, CheckSource[]>()
  let hasConflict = false

  for (const r of results) {
    const text = `${r.title}\n${r.snippet}`
    const relevant = looksRelevant(text, q)
    const { answer, conflict } = classifyHit(text, q)
    if (!relevant && !answer) continue
    const kind = classifySource(r.url, r.title)
    const src: CheckSource = { title: r.title, url: r.url, kind, answer, snippet: r.snippet.slice(0, 300) }
    sources.push(src)
    if (answer) {
      if (!answerVotes.has(answer)) answerVotes.set(answer, [])
      answerVotes.get(answer)!.push(src)
      if (conflict) hasConflict = true
    }
  }

  const votes = Array.from(answerVotes.entries()).sort((a, b) => b[1].length - a[1].length)
  const maxVotes = votes.length ? votes[0][1].length : 0
  const distinct = votes.length

  let verdict: CheckVerdict
  let suggestedAnswer = ''
  let summary = ''

  if (sources.length === 0) {
    verdict = 'unverified'
    summary = '没有找到与这道题相关的网页，暂时无法核实。'
  } else if (hasConflict || (distinct > 1 && maxVotes === votes[1]?.[1].length)) {
    verdict = 'disputed'
    summary = `多个来源给出的答案不一致（${votes.map(([a, s]) => `${a} × ${s.length}`).join('，')}），存在争议，请以教材或平台公布答案为准。`
  } else if (maxVotes >= 2 && distinct === 1) {
    const ans = votes[0][0]
    const allOfficial = votes[0][1].every((s) => s.kind === 'official')
    if (allOfficial) {
      verdict = 'official'
      summary = `官方/教材来源确认答案为 ${ans}。`
    } else {
      verdict = 'cross'
      summary = `${votes[0][1].length} 个来源一致给出答案 ${ans}。`
    }
    suggestedAnswer = ans
  } else if (maxVotes === 1) {
    const src = votes[0][1][0]
    const ans = votes[0][0]
    if (src.kind === 'official') {
      verdict = 'official'
      summary = `官方/教材来源（${src.title.slice(0, 30)}）给出答案为 ${ans}。`
    } else {
      verdict = 'single'
      summary = `仅 1 个来源给出答案 ${ans}，仅供参考。`
    }
    suggestedAnswer = ans
  } else {
    verdict = 'unverified'
    summary = `找到 ${sources.length} 条相关网页，但没有明确给出答案。`
  }

  return { verdict, suggestedAnswer, summary, sources }
}

/** 把核查结论映射成题目的 verificationStatus（用于生成核查记录，不直接写回题目） */
export function verdictToStatus(v: CheckVerdict): Question['verificationStatus'] {
  switch (v) {
    case 'official': return 'verified-official'
    case 'cross': return 'cross-checked'
    case 'single': return 'single-source'
    case 'disputed': return 'source-answer'
    case 'unverified': return 'unverified'
  }
}

export function makeVerificationRecord(
  q: Question,
  outcome: VerifyOutcome,
  mode: VerificationRecord['mode'],
): VerificationRecord {
  const now = Date.now()
  return {
    id: `vr_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    questionId: q.id,
    courseId: q.courseId,
    checkedAt: now,
    verdict: outcome.verdict,
    originalAnswer: q.correctAnswer,
    suggestedAnswer: outcome.suggestedAnswer,
    summary: outcome.summary,
    sources: outcome.sources,
    mode,
  }
}
