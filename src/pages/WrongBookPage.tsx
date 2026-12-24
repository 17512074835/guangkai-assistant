import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookX, Flag, ChevronDown, ChevronUp, CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react'
import { db, submitAnswer } from '../db'
import { QUESTION_TYPE_LABELS, type Question, type WrongQuestion } from '../db/types'
import type { Tab } from '../App'

export function WrongBookPage({ go }: { go: (tab: Tab, courseId?: string | null) => void }) {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const [courseId, setCourseId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)

  const qMap = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions])

  const perCourse = useMemo(() => {
    const m = new Map<string, { total: number; pending: number }>()
    for (const w of wrongs ?? []) {
      const cur = m.get(w.courseId) ?? { total: 0, pending: 0 }
      cur.total += 1
      if (!w.mastered) cur.pending += 1
      m.set(w.courseId, cur)
    }
    return m
  }, [wrongs])

  const list = useMemo(() => {
    let arr = (wrongs ?? []).filter((w) => (courseId ? w.courseId === courseId : false))
    arr = [...arr].sort((a, b) => {
      if (a.mastered !== b.mastered) return a.mastered ? 1 : -1
      return b.errorCount - a.errorCount || b.updatedAt - a.updatedAt
    })
    return arr
  }, [wrongs, courseId])

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>错题本</h1>
          <p className="subtitle">每门课程独立的错题，答错自动收录</p>
        </div>
      </div>

      <div className="card">
        <label htmlFor="wrong-course" style={{ fontWeight: 600, fontSize: 15 }}>选择课程</label>
        <p className="permission-hint" style={{ marginBottom: 8 }}>错题按课程隔离，只显示所选课程的错题</p>
        <select id="wrong-course" className="input" value={courseId ?? ''} onChange={(e) => { setCourseId(e.target.value || null); setExpanded(null) }}>
          <option value="">请选择课程</option>
          {(courses ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}（错题 {perCourse.get(c.id)?.total ?? 0}）
            </option>
          ))}
        </select>
        {courseId && (
          <div className="sheet-actions" style={{ marginTop: 12 }}>
            <button
              className="btn btn-secondary"
              disabled={(perCourse.get(courseId)?.pending ?? 0) === 0}
              onClick={() => {
                // 跳到答题页的错题模式：AnswerPage 接收 initialCourseId，用户点「刷本课错题」
                go('answer', courseId)
              }}
            >
              <Flag size={16} /> 去刷本课错题
            </button>
          </div>
        )}
      </div>

      {!courseId ? (
        <div className="card mt-12">
          <div className="empty" style={{ padding: '24px 12px' }}>
            <div className="empty-icon"><BookX size={28} /></div>
            <h3>先选择一门课程</h3>
            <p>选择课程后，这里会列出该课程累计答错的题目，按错误次数从多到少排序。</p>
          </div>
        </div>
      ) : list.length === 0 ? (
        <div className="card mt-12">
          <div className="empty" style={{ padding: '24px 12px' }}>
            <div className="empty-icon">
              <CheckCircle2 size={28} />
            </div>
            <h3>这门课还没有错题</h3>
            <p>刷题时答错的题目会自动收进来。</p>
          </div>
        </div>
      ) : (
        <div className="section-title">
          <span>错题列表 · {list.length} 题</span>
        </div>
      )}

      {courseId && list.length > 0 && (
        <div>
          {list.map((w) => {
            const q = qMap.get(w.questionId)
            if (!q) return null
            const open = expanded === w.id
            return (
              <div className="course-card" key={w.id} style={{ alignItems: 'flex-start' }}>
                <div className="course-main">
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span className="chip">{QUESTION_TYPE_LABELS[q.type]}</span>
                    <span className={`chip ${w.mastered ? 'green' : 'red'}`}>错误 {w.errorCount} 次</span>
                    {w.mastered && <span className="chip green">已掌握</span>}
                    {q.verificationStatus === 'unverified' && <span className="chip orange"><AlertTriangle size={12} /> 答案待核实</span>}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{q.content}</div>
                  <div style={{ marginTop: 8 }}>
                    <button
                      className="link-btn"
                      onClick={() => setExpanded(open ? null : w.id)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      {open ? '收起' : '查看答案、解析与重做'} {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                  {open && <WrongDetail w={w} q={q} />}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function WrongDetail({ w, q }: { w: WrongQuestion; q: Question }) {
  const [picked, setPicked] = useState<string[]>([])
  const [feedback, setFeedback] = useState<string>('')
  const [busy, setBusy] = useState(false)

  const options: { key: string; label: string; text: string }[] =
    q.type === 'judge'
      ? [
          { key: '对', label: '对', text: '正确' },
          { key: '错', label: '错', text: '错误' },
        ]
      : (q.options ?? []).map((o, i) => ({ key: String.fromCharCode(65 + i), label: String.fromCharCode(65 + i), text: o }))

  const pending = q.verificationStatus === 'unverified' || !q.correctAnswer.trim()

  const toggle = (k: string) => {
    if (q.type === 'multiple') setPicked((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k].sort()))
    else setPicked([k])
    setFeedback('')
  }

  const redo = async () => {
    if (picked.length === 0 || busy) return
    setBusy(true)
    try {
      await submitAnswer({ courseId: w.courseId, questionId: q.id, userAnswer: picked.join('') })
      setFeedback(pending ? '已记录作答；该题答案待核实，暂不判分。' : '已提交，结果已记录；答对后该题会标记为已掌握。')
      setPicked([])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: 10, borderTop: '0.5px solid var(--separator)', paddingTop: 10 }}>
      <div className="answer-line"><b>我的作答：</b>{w.userAnswer || '（未作答）'}</div>
      <div className="answer-line"><b>正确答案：</b>{pending ? '答案待核实' : q.type === 'judge' ? q.correctAnswer : q.correctAnswer}</div>
      {q.explanation && <div className="answer-line"><b>解析：</b>{q.explanation}</div>}

      <div className="section-title" style={{ margin: '12px 0 6px', fontSize: 12 }}>重新作答</div>
      <div className="redo-options">
        {options.map((o) => {
          const sel = picked.includes(o.key)
          return (
            <button type="button" key={o.key} className={`redo-option ${sel ? 'selected' : ''}`} onClick={() => toggle(o.key)} aria-pressed={sel}>
              <span className="opt-mark">{o.label}</span>
              <span className="opt-text">{o.text}</span>
            </button>
          )
        })}
      </div>
      {feedback && <p className="permission-hint" style={{ color: 'var(--green)' }}>{feedback}</p>}
      <div className="sheet-actions" style={{ marginTop: 8 }}>
        <button className="btn btn-primary btn-sm" onClick={redo} disabled={picked.length === 0 || busy}>
          <RotateCcw size={14} /> 提交重做答案
        </button>
      </div>
    </div>
  )
}
