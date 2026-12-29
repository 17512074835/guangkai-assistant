/** v1.5.0：并入工商企业管理题库（13 门 / 5193 题）+ 3 门新课主题 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { topicSetOf, classifyByCourse, COURSE_TOPIC_SETS } from './courseTopics'

const data = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/guangkai-backup.json', import.meta.url)), 'utf8')) as any
const courseName = new Map<string, string>(data.courses.map((c: any) => [c.id, c.name]))

describe('v1.5.0 工商企业管理题库并入', () => {
  it('内置题库 13 门课 / 5193 题；原来的 10 门课程都还在', () => {
    expect(data.courses).toHaveLength(13)
    expect(data.questions).toHaveLength(5193)
    const names = data.courses.map((c: any) => c.name)
    for (const n of ['客户服务管理', '电子商务概论', '市场调查与预测', '市场营销', '经济学基础', '统计基础', '人力资源', '财务管理', '经济法基础', '形势与政策']) expect(names).toContain(n)
    for (const n of ['供应链管理', '现代企业管理', '生产与运作管理']) expect(names).toContain(n)
  })
  it('新增 2029 题：供应链管理 486 / 现代企业管理 502 / 生产与运作管理 582；财务管理 +288 / 客户服务管理 +71 / 人力资源 +100', () => {
    const newQ = data.questions.filter((q: any) => String(q.source ?? '').startsWith('Excel'))
    expect(newQ).toHaveLength(2029)
    const by = (name: string) => newQ.filter((q: any) => courseName.get(q.courseId) === name).length
    expect(by('供应链管理')).toBe(486)
    expect(by('现代企业管理')).toBe(502)
    expect(by('生产与运作管理')).toBe(582)
    expect(by('财务管理')).toBe(288)
    expect(by('客户服务管理')).toBe(71)
    expect(by('人力资源')).toBe(100)
  })
  it('新题结构合法：题干非空、无重复、答案在选项范围内、判断题答案是对/错', () => {
    const newQ = data.questions.filter((q: any) => String(q.source ?? '').startsWith('Excel'))
    const seen = new Set<string>()
    for (const q of newQ) {
      expect(q.content.trim().length).toBeGreaterThan(0)
      expect(q.id).toMatch(/^q_/)
      expect(['single', 'multiple', 'judge']).toContain(q.type)
      if (q.type === 'judge') {
        expect(['对', '错']).toContain(q.correctAnswer)
        expect(q.options).toEqual([])
      } else {
        expect(Array.isArray(q.options)).toBe(true)
        expect(q.options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(q.options).size).toBe(q.options.length)
        for (const ch of q.correctAnswer) expect(ord(ch)).toBeLessThan(q.options.length)
      }
      const k = q.courseId + '|' + q.content.replace(/（\s*）/g, '')
      // 同课程题干不重复（新题之间）
      expect(seen.has(k)).toBe(false)
      seen.add(k)
    }
    function ord(ch: string) { return ch.charCodeAt(0) - 65 }
  })
  it('新题已清掉考试系统前缀：「彩蛋」不残留、无「答题结束」日期前缀', () => {
    const newQ = data.questions.filter((q: any) => String(q.source ?? '').startsWith('Excel'))
    expect(newQ.some((q: any) => q.content.includes('彩蛋'))).toBe(false)
    expect(newQ.some((q: any) => /答题结束|答案已保存/.test(q.content))).toBe(false)
  })
  it('3 门新课程有专属主题集合（不是通用桶）', () => {
    expect(COURSE_TOPIC_SETS.length).toBeGreaterThanOrEqual(13)
    for (const n of ['供应链管理', '现代企业管理', '生产与运作管理']) {
      const s = topicSetOf(n)
      expect(s, n).toBeTruthy()
      expect(s!.rules.length).toBeGreaterThanOrEqual(5)
    }
    expect(classifyByCourse({ content: '供应链的库存管理' }, '供应链管理')).toBeTruthy()
    expect(classifyByCourse({ content: '企业战略与组织结构' }, '现代企业管理')).toBeTruthy()
    expect(classifyByCourse({ content: '生产计划与作业排序' }, '生产与运作管理')).toBeTruthy()
  })
})
