import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, Triangle, RefreshCw } from 'lucide-react'
import { db, ROUND_SIZE } from '../db'
import { classifyByCourse } from '../lib/courseTopics'

/**
 * 薄弱知识点分析：按课程聚合答题历史与错题，推测知识点，生成薄弱知识点列表。
 * 知识点来源：题目上显式填写的 knowledgePoint > 解析中以「第X章」开头的章节名 > 题干关键词推断。
 */

const KEYWORDS: { re: RegExp; label: string }[] = [
  { re: /电子商务|B2C|C2C|B2B|O2O|跨境电商|网络零售|电商/, label: '电子商务模式与概念' },
  { re: /市场调查|问卷调查|抽样|样本|访问法|观察法|实验法|市场预测|时间序列|回归分析|德尔菲|专家预测|定量预测|定性预测/, label: '市场调查与预测方法' },
  { re: /营销|4P|产品策略|定价|渠道|促销|品牌|广告|消费者行为|市场细分|目标市场|定位/, label: '市场营销' },
  { re: /人力资源|招聘|培训|绩效|薪酬|福利|员工|劳动关系|岗位分析|甄选|考核/, label: '人力资源管理与开发' },
  { re: /客户|服务|投诉|满意度|忠诚|关系管理|CRM|服务补救/, label: '客户关系与服务管理' },
  { re: /经济|GDP|GNP|需求|供给|弹性|均衡|价格|货币|通胀|失业|边际|财政|宏观|微观|贸易/, label: '经济学基础' },
  { re: /统计|概率|分布|均值|方差|标准差|中位数|抽样误差|假设检验|相关|回归|指数|描述统计/, label: '统计基础与统计方法' },
  { re: /财务|会计|资产|负债|所有者权益|利润表|资产负债表|现金流|股利|资本|投资|融资|成本|折旧|存货/, label: '财务管理与会计基础' },
]

export function inferKnowledgePoint(q: { content: string; explanation?: string; knowledgePoint?: string }): string {
  if (q.knowledgePoint && q.knowledgePoint.trim()) return q.knowledgePoint.trim()
  const exp = q.explanation ?? ''
  const chapter = /第[一二三四五六七八九十\d]+章\s*([^。；;，,\n]{2,14})/.exec(exp)
  if (chapter && chapter[1]) return chapter[1].trim()
  for (const k of KEYWORDS) if (k.re.test(q.content)) return k.label
  return '其他综合'
}

interface WeakRow {
  name: string
  total: number
  wrong: number
  pending: number
  rate: number | null
  topStem: string
}

export function WeakAnalysisPage({
  courseId,
  onBack,
  onPractice,
}: {
  courseId: string
  onBack: () => void
  onPractice: (courseId: string, knowledgePoint: string) => void
}) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId])
  const questions = useLiveQuery(() => db.questions.where('courseId').equals(courseId).toArray(), [courseId], [])
  const history = useLiveQuery(() => db.answerHistory.where('courseId').equals(courseId).toArray(), [courseId], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.where('courseId').equals(courseId).toArray(), [courseId], [])

  const rows: WeakRow[] = useMemo(() => {
    const qm = new Map((questions ?? []).map((q) => [q.id, q]))
    const perQ = new Map<string, { total: number; wrong: number; pending: number }>()
    for (const a of history ?? []) {
      const cur = perQ.get(a.questionId) ?? { total: 0, wrong: 0, pending: 0 }
      cur.total += 1
      if (a.pending) cur.pending += 1
      else if (!a.isCorrect) cur.wrong += 1
      perQ.set(a.questionId, cur)
    }
    for (const w of wrongs ?? []) {
      const pq = qm.get(w.questionId)
      if (!pq) continue
      const cur = perQ.get(w.questionId) ?? { total: 0, wrong: 0, pending: 0 }
      cur.wrong = Math.max(cur.wrong, w.errorCount)
      perQ.set(w.questionId, cur)
    }
    const byKp = new Map<string, { total: number; wrong: number; pending: number; topStem: string; topWrong: number }>()
    for (const [qid, s] of perQ) {
      const q = qm.get(qid)
      if (!q) continue
      const kp = classifyByCourse(q, course?.name) ?? inferKnowledgePoint(q)
      const cur = byKp.get(kp) ?? { total: 0, wrong: 0, pending: 0, topStem: '', topWrong: 0 }
      cur.total += s.total
      cur.wrong += s.wrong
      cur.pending += s.pending
      if (s.wrong > cur.topWrong) { cur.topWrong = s.wrong; cur.topStem = q.content }
      byKp.set(kp, cur)
    }
    return Array.from(byKp.entries())
      .map(([name, s]) => {
        const judged = s.total - s.pending
        return { name, total: s.total, wrong: s.wrong, pending: s.pending, topStem: s.topStem, rate: judged > 0 ? Math.round(((judged - s.wrong) / judged) * 100) : null }
      })
      .sort((a, b) => b.wrong - a.wrong || (a.rate ?? 100) - (b.rate ?? 100))
  }, [questions, history, wrongs])

  const total = rows.reduce((n, r) => n + r.total, 0)
  const totalWrong = rows.reduce((n, r) => n + r.wrong, 0)
  const totalPending = rows.reduce((n, r) => n + r.pending, 0)
  const judged = total - totalPending
  const overall = judged > 0 ? Math.round(((judged - totalWrong) / judged) * 100) : null

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ArrowLeft size={18} /> 返回课程</button>
      </div>
      <div className="page-header">
        <div>
          <h1>薄弱知识点分析</h1>
          <p className="subtitle">{course?.name ?? '课程'} · 按错题次数与正确率识别薄弱点</p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-top"><span>已答题次</span></div><div className="stat-value">{total}<span className="stat-unit">次</span></div></div>
        <div className="stat-card"><div className="stat-top"><span>错误次数</span></div><div className="stat-value" style={{ color: 'var(--red)' }}>{totalWrong}</div></div>
        <div className="stat-card"><div className="stat-top"><span>课程正确率</span></div><div className="stat-value">{overall === null ? '—' : overall}{overall !== null && <span className="stat-unit">%</span>}</div></div>
        <div className="stat-card"><div className="stat-top"><span>涉及知识点</span></div><div className="stat-value">{rows.length}</div></div>
      </div>

      {rows.length === 0 ? (
        <div className="card mt-12"><div className="center muted" style={{ padding: 16 }}>这门课还没有答题记录。先做几轮刷题或一次模拟考试，再来查看薄弱知识点。</div></div>
      ) : (
        <>
          <div className="section-title">薄弱知识点列表（按错误次数排序）</div>
          <div className="list">
            {rows.map((r) => (
              <div key={r.name} className="card" style={{ padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className={`chip ${r.wrong > 0 ? 'red' : 'green'}`}>{r.wrong > 0 ? <Triangle size={12} /> : null} 错 {r.wrong} 次</span>
                  <span className="chip">{r.total} 次作答</span>
                  {r.rate !== null && <span className="chip blue">正确率 {r.rate}%</span>}
                  <span style={{ fontWeight: 700 }}>{r.name}</span>
                </div>
                {r.topStem && <div className="verify-snippet" style={{ marginTop: 6 }}>最常错：{r.topStem.slice(0, 60)}</div>}
                {r.wrong > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <button className="btn btn-primary btn-sm" onClick={() => onPractice(courseId, r.name)}>
                      <RefreshCw size={14} /> 按此知识点专项刷题
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <p className="permission-hint" style={{ marginTop: 12 }}>
        知识点通过题干关键词、解析章节名或题目上填写的知识点自动归类；错误次数来自错题本与答题历史，答对后仍保留历史错误用于薄弱分析。
      </p>
    </div>
  )
}

export { ROUND_SIZE }
