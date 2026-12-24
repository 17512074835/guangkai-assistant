import { describe, it, expect } from 'vitest'
import { extractStatedAnswers, classifyHit, looksRelevant, analyzeSearchResults, buildQuery, verdictToStatus, classifySource } from './verify'
import type { Question } from '../db/types'

function mk(extra: Partial<Question> = {}): Question {
  return {
    id: 'q1', courseId: 'c1', type: 'single',
    content: 'B2C 电子商务是指（ ）之间的电子商务活动。',
    options: ['企业与企业', '企业与消费者', '消费者与消费者', '政府与企业'],
    correctAnswer: 'B', explanation: '', source: 'test', verificationStatus: 'source-answer',
    createdAt: 1, updatedAt: 1, ...extra,
  }
}

describe('联网核查：答案比对规则', () => {
  it('只认「明确写出答案」的文字，不猜', () => {
    const hits = extractStatedAnswers('B2C 电子商务是指企业与消费者。正确答案：B')
    expect(hits.length).toBe(1)
    expect(hits[0].answer).toBe('B')
    expect(extractStatedAnswers('这是一道关于电子商务的选择题，内容只讲了概念').length).toBe(0)
  })

  it('选择题：字母答案、答案文字都与选项对应', () => {
    const q = mk()
    expect(classifyHit('正确答案：B', q).answer).toBe('B')
    expect(classifyHit('答案：企业与消费者', q)).toMatchObject({ answer: '', conflict: false })
    // 与当前答案一致 → matched
    expect(classifyHit('答案：B', q).matched).toBe(true)
    // 不同答案
    expect(classifyHit('答案：A', q).answer).toBe('A')
    // 超出选项范围的字母丢弃
    expect(classifyHit('答案：H', q).answer).toBe('')
  })

  it('多选题答案按字母集合归一化', () => {
    const q = mk({ type: 'multiple', correctAnswer: 'AC' })
    expect(classifyHit('正确答案：C、A', q).answer).toBe('AC')
    expect(classifyHit('正确答案：AC', q).matched).toBe(true)
  })

  it('判断题答案归一化', () => {
    const q = mk({ type: 'judge', options: [], correctAnswer: '对' })
    expect(classifyHit('答案：正确', q).answer).toBe('对')
    expect(classifyHit('答案：√', q).answer).toBe('对')
    expect(classifyHit('答案：错', q).answer).toBe('错')
  })

  it('同一段文字里给出两个不同答案 → conflict', () => {
    const q = mk()
    const r = classifyHit('正确答案：B。另有资料答案：A', q)
    expect(r.conflict).toBe(true)
  })
})

describe('联网核查：结论判定', () => {
  const q = mk()
  const base = { title: 'B2C电子商务是指企业与消费者之间的电子商务', snippet: '' }

  it('无相关结果 → unverified，不给答案', () => {
    const out = analyzeSearchResults(q, [])
    expect(out.verdict).toBe('unverified')
    expect(out.suggestedAnswer).toBe('')
  })

  it('只有 1 个来源给出答案 → single（仅供参考）', () => {
    const out = analyzeSearchResults(q, [{ ...base, url: 'https://www.example.com/a', snippet: '答案：B' }])
    expect(out.verdict).toBe('single')
    expect(out.suggestedAnswer).toBe('B')
  })

  it('2 个独立来源一致 → cross', () => {
    const out = analyzeSearchResults(q, [
      { ...base, url: 'https://a.example.com/1', snippet: 'B2C 电子商务是指企业与消费者。正确答案：B' },
      { ...base, url: 'https://b.example.com/2', snippet: '答案：B' },
    ])
    expect(out.verdict).toBe('cross')
    expect(out.suggestedAnswer).toBe('B')
    expect(out.sources.length).toBe(2)
  })

  it('两个来源给出互相矛盾的答案 → disputed，不给建议答案', () => {
    const out = analyzeSearchResults(q, [
      { ...base, url: 'https://a.example.com/1', snippet: '正确答案：B' },
      { ...base, url: 'https://b.example.com/2', snippet: '正确答案：A' },
    ])
    expect(out.verdict).toBe('disputed')
    expect(out.suggestedAnswer).toBe('')
    expect(out.summary).toContain('不一致')
  })

  it('官方/教材来源（.edu.cn）明确给出答案 → official', () => {
    const out = analyzeSearchResults(q, [
      { title: '开放大学《电子商务概论》教材 B2C电子商务是指', url: 'https://www.ougd.cn/book/1', snippet: '正确答案：B' },
    ])
    expect(out.verdict).toBe('official')
    expect(out.suggestedAnswer).toBe('B')
  })

  it('答案与当前题目不同时照实给出 suggestedAnswer，但不改题', () => {
    const out = analyzeSearchResults(q, [
      { ...base, url: 'https://a.example.com/1', snippet: '正确答案：A' },
      { ...base, url: 'https://b.example.com/2', snippet: '正确答案：A' },
    ])
    expect(out.verdict).toBe('cross')
    expect(out.suggestedAnswer).toBe('A')
    expect(q.correctAnswer).toBe('B') // 原对象不变
  })

  it('buildQuery 含题干和选项关键词', () => {
    const s = buildQuery(q)
    expect(s).toContain('B2C 电子商务是指')
    expect(s).toContain('答案')
  })

  it('classifySource 识别官方与教材', () => {
    expect(classifySource('https://www.ougd.cn/x', '开放大学')).toBe('official')
    expect(classifySource('https://www.example.edu.cn/a', '教材')).toBe('official')
    expect(classifySource('https://www.example.com/a', '题库答案')).toBe('exam')
    expect(classifySource('https://zhihu.com/q/1', '随便聊聊')).toBe('other')
  })

  it('verdictToStatus 映射到核查状态', () => {
    expect(verdictToStatus('official')).toBe('verified-official')
    expect(verdictToStatus('cross')).toBe('cross-checked')
    expect(verdictToStatus('single')).toBe('single-source')
    expect(verdictToStatus('disputed')).toBe('source-answer')
    expect(verdictToStatus('unverified')).toBe('unverified')
  })

  it('looksRelevant 用题干指纹判断', () => {
    expect(looksRelevant('B2C 电子商务是指企业与消费者之间的电子商务活动', q)).toBe(true)
    expect(looksRelevant('今天天气很好适合出去玩', q)).toBe(false)
  })
})

describe('题库薄弱知识点归类', () => {
  it('inferKnowledgePoint 有显式知识点优先，其次章节名，其次关键词', async () => {
    const { inferKnowledgePoint } = await import('../pages/WeakAnalysisPage')
    expect(inferKnowledgePoint({ content: 'x', knowledgePoint: '自定义点' })).toBe('自定义点')
    expect(inferKnowledgePoint({ content: '题干讲的是时间序列预测法', explanation: '第九章时间序列预测法' })).toBe('时间序列预测法')
    expect(inferKnowledgePoint({ content: 'B2C 电子商务是指什么' })).toBe('电子商务模式与概念')
    expect(inferKnowledgePoint({ content: '完全无关的其他内容' })).toBe('其他综合')
  })
})
