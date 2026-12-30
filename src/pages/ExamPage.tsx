import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Clock, Flag, Play, Send, CheckCircle2, XCircle, ChevronLeft, ChevronRight, ListChecks, History,
} from 'lucide-react'
import { db, startExam, saveExamAnswers, submitExam, gradeExamText, deleteExam, ROUND_SIZE, type ExamSubmitSummary } from '../db'
import { QUESTION_TYPE_LABELS, type Exam, type Question } from '../db/types'
import { explainQuestion } from '../lib/ai'
import { useUIState } from '../lib/router'

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}

interface Draft {
  answer: string
  flagged?: boolean
}

export function ExamPage({ initialCourseId = null }: { initialCourseId?: string | null }) {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const allQuestions = useLiveQuery(() => db.questions.toArray(), [], [])
  const [courseId, setCourseId] = useUIState<string>('exam:courseId', initialCourseId ?? '')
  const [duration, setDuration] = useUIState<number>('exam:duration', 60)
  const [count, setCount] = useUIState<number>('exam:count', ROUND_SIZE)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [activeExam, setActiveExam] = useState<Exam | null>(null)
  const [viewExamId, setViewExamId] = useState<string | null>(null)

  useEffect(() => { if (initialCourseId) setCourseId(initialCourseId) }, [initialCourseId])

  const qCountByCourse = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of allQuestions ?? []) m.set(q.courseId, (m.get(q.courseId) ?? 0) + 1)
    return m
  }, [allQuestions])

  const begin = async () => {
    if (!courseId || starting) return
    setError('')
    setStarting(true)
    try {
      const { exam, poolSize } = await startExam({ courseId, durationMinutes: duration, questionCount: count })
      if (exam.questionIds.length === 0) {
        setError('这门课还没有题目，请先到课程详情添加或导入题目。')
        return
      }
      if (poolSize < count) setError(`该课程只有 ${poolSize} 道题，本场考试抽全部 ${poolSize} 道。`)
      setActiveExam(exam)
    } catch (e) {
      setError(e instanceof Error ? e.message : '开始失败')
    } finally {
      setStarting(false)
    }
  }

  if (activeExam) {
    return (
      <ExamTaking
        key={activeExam.id}
        exam={activeExam}
        onExit={(finishedId) => {
          setActiveExam(null)
          setViewExamId(finishedId)
        }}
      />
    )
  }

  if (viewExamId) {
    return <ExamResult examId={viewExamId} onBack={() => setViewExamId(null)} />
  }

  return <ExamPick onBegin={begin} onResume={(e) => setActiveExam(e)} error={error} starting={starting} {...{ courses, qCountByCourse, courseId, setCourseId, duration, setDuration, count, setCount, setViewExamId }} />
}

function ExamPick(props: {
  onBegin: () => void
  onResume: (e: Exam) => void
  error: string
  starting: boolean
  courses: any[]
  qCountByCourse: Map<string, number>
  courseId: string
  setCourseId: (v: string) => void
  duration: number
  setDuration: (v: number) => void
  count: number
  setCount: (v: number) => void
  setViewExamId: (id: string | null) => void
}) {
  const { courses, qCountByCourse, courseId, setCourseId, duration, setDuration, count, setCount } = props
  const [historyCourse, setHistoryCourse] = useUIState<string>('exam:historyCourse', '')
  const exams = useLiveQuery(async () => {
    const list = await db.exams.toArray()
    return list.sort((a, b) => b.startedAt - a.startedAt).slice(0, 30)
  }, [], [])
  const shown = (exams ?? []).filter((e) => !historyCourse || e.courseId === historyCourse)
  const courseName = (id: string) => courses.find((c) => c.id === id)?.name ?? '已删除的课程'

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>模拟考试</h1>
          <p className="subtitle">每科独立出卷 · 交卷后统一判分 · 不显示即时答案</p>
        </div>
      </div>

      <div className="card">
        <div className="field">
          <label htmlFor="exam-course">考试科目</label>
          <select id="exam-course" className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">请选择课程</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}（{qCountByCourse.get(c.id) ?? 0} 题）</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="exam-duration">考试时间（分钟）</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            {[10, 30, 45, 60, 90, 120].map((d) => (
              <button key={d} type="button" className={`btn btn-sm ${duration === d ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setDuration(d)}>{d} 分钟</button>
            ))}
          </div>
          <input id="exam-duration" className="input" type="number" min={1} max={600} value={duration} onChange={(e) => setDuration(Math.max(1, Math.min(600, Number(e.target.value) || 1)))} />
        </div>
        <div className="field">
          <label htmlFor="exam-count">题目数量</label>
          <input id="exam-count" className="input" type="number" min={1} max={200} value={count} onChange={(e) => setCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} />
          <div className="permission-hint">默认随机抽 {ROUND_SIZE} 题；题库不足则抽全部。只从所选科目抽题，不混入其他课程。</div>
        </div>
        {props.error && <div className="form-error" role="alert" style={{ marginTop: 8 }}>{props.error}</div>}
        <div className="sheet-actions" style={{ marginTop: 12 }}>
          <button className="btn btn-primary btn-block" disabled={!courseId || props.starting} onClick={props.onBegin}>
            <Play size={17} /> {props.starting ? '正在出卷…' : '开始模拟考试'}
          </button>
        </div>
        <p className="permission-hint" style={{ marginTop: 10 }}>
          考试中：可上一题/下一题/跳题/标记不确定；不显示正确答案和解析。交卷后统一判分并保存成绩历史；简答题与填空题在交卷后对照参考答案自评。
        </p>
      </div>

      <div className="section-title">
        <span>模拟考试历史</span>
      </div>
      <div className="toolbar-row">
        <select className="input" value={historyCourse} onChange={(e) => setHistoryCourse(e.target.value)} aria-label="按课程筛选考试历史">
          <option value="">全部课程</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {shown.length === 0 ? (
        <div className="card muted center" style={{ padding: 18 }}>还没有模拟考试记录</div>
      ) : (
        <div className="list">
          {shown.map((e) => {
            if (e.status !== 'finished') {
              const left = Math.max(0, e.startedAt + e.durationMinutes * 60000 - Date.now())
              return (
                <button key={e.id} className="list-row" onClick={() => props.onResume(e)}>
                  <span className="icon-badge orange"><Clock size={17} /></span>
                  <div className="grow">
                    <div className="title">{courseName(e.courseId)} · {e.questionIds.length} 题 · 进行中</div>
                    <div className="sub">{new Date(e.startedAt).toLocaleString('zh-CN')} · 剩余 {fmt(left)} · 点击继续作答</div>
                  </div>
                  <ChevronRight size={18} className="chevron" />
                </button>
              )
            }
            const res = e.results ?? []
            const judged = res.filter((r) => r.status !== 'pending')
            const correct = res.filter((r) => r.status === 'correct').length
            const rate = judged.length ? Math.round((correct / judged.length) * 100) : 0
            return (
              <button key={e.id} className="list-row" onClick={() => props.setViewExamId(e.id)}>
                <span className="icon-badge purple"><History size={17} /></span>
                <div className="grow">
                  <div className="title">{courseName(e.courseId)} · {e.questionIds.length} 题 · {e.durationMinutes} 分钟</div>
                  <div className="sub">
                    {new Date(e.startedAt).toLocaleString('zh-CN')} · 得分 {rate}%（答对 {correct}/{judged.length}）
                  </div>
                </div>
                <ChevronRight size={18} className="chevron" />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** 考试进行中：不判分、不显示答案；倒计时到点自动交卷 */
function ExamTaking({ exam, onExit }: { exam: Exam; onExit: (finishedExamId: string) => void }) {
  const questions = useLiveQuery(async () => {
    const list = await db.questions.bulkGet(exam.questionIds)
    return list.filter(Boolean) as Question[]
  }, [exam.id], [])
  const [idx, setIdx] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => ({ ...(exam.answers ?? {}) }))
  const [now, setNow] = useState(Date.now())
  const [submitting, setSubmitting] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [error, setError] = useState('')
  const [summary, setSummary] = useState<ExamSubmitSummary | null>(null)
  const autoRef = useRef(false)
  const total = exam.questionIds.length
  const deadline = exam.startedAt + exam.durationMinutes * 60000
  const remaining = Math.max(0, deadline - now)

  // 考试中保存草稿：按题保存，避免高频重写整场考试
  useEffect(() => {
    const t = setTimeout(() => { saveExamAnswers(exam.id, drafts).catch(() => {}) }, 300)
    return () => clearTimeout(t)
  }, [drafts, exam.id])

  // 每 15 秒也保存一次（切后台/切应用时浏览器可能不再触发定时器）
  useEffect(() => {
    const t = setInterval(() => { saveExamAnswers(exam.id, drafts).catch(() => {}) }, 15000)
    const onHide = () => { if (document.visibilityState === 'hidden') saveExamAnswers(exam.id, drafts).catch(() => {}) }
    document.addEventListener('visibilitychange', onHide)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onHide) }
  }, [drafts, exam.id])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const doSubmit = async (auto = false) => {
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      await saveExamAnswers(exam.id, drafts)
      const s = await submitExam(exam.id, { autoSubmit: auto })
      setSummary(s)
      setConfirmSubmit(false)
      onExit(exam.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : '交卷失败')
    } finally {
      setSubmitting(false)
    }
  }

  // 时间到自动交卷
  useEffect(() => {
    if (remaining <= 0 && !autoRef.current && !summary) {
      autoRef.current = true
      void doSubmit(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, summary])

  const q = questions[idx]
  const qid = exam.questionIds[idx]
  const draft = drafts[qid] ?? { answer: '', flagged: false }
  const setDraft = (patch: Partial<Draft>) => setDrafts((cur) => ({ ...cur, [qid]: { ...(cur[qid] ?? { answer: '' }), ...patch } }))

  const answeredCount = exam.questionIds.filter((id) => (drafts[id]?.answer ?? '').trim().length > 0).length
  const unanswered = total - answeredCount
  const flaggedCount = exam.questionIds.filter((id) => drafts[id]?.flagged).length

  const toggleOption = (key: string) => {
    if (!q) return
    if (q.type === 'multiple') {
      const cur = draft.answer ? draft.answer.split('') : []
      const next = cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key].sort()
      setDraft({ answer: next.join('') })
    } else {
      setDraft({ answer: key })
    }
  }

  if (!q) {
    return (
      <div className="page">
        <div className="card muted center">题目加载中…</div>
      </div>
    )
  }

  const isText = q.type === 'short' || q.type === 'fill'
  const optionList: { key: string; label: string; text: string }[] =
    q.type === 'judge'
      ? [{ key: '对', label: '对', text: '正确' }, { key: '错', label: '错', text: '错误' }]
      : q.options.map((opt, i) => ({ key: String.fromCharCode(65 + i), label: String.fromCharCode(65 + i), text: opt }))

  return (
    <div className="page exam-page exam-mode" data-exam-mode="on">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <button className="back-btn" onClick={() => { if (window.confirm('确定要退出考试吗？退出后本场考试作废。')) { void deleteExam(exam.id); onExit('') } }}>
          <ChevronLeft size={20} /> 退出考试
        </button>
        <div className={`chip ${remaining < 60000 ? 'red' : 'blue'}`} aria-label="剩余时间">
          <Clock size={14} /> 剩余 {fmt(remaining)}
        </div>
        <div className="chip"><ListChecks size={14} /> 第 {idx + 1} / {total} 题</div>
      </div>
      <div className="progress"><div className="progress-bar" style={{ width: `${total ? (answeredCount / total) * 100 : 0}%` }} /></div>
      <div className="sheet-sub" style={{ margin: '8px 2px 0', fontSize: 14, fontWeight: 700, color: 'var(--text)', letterSpacing: 0 }}>
        已答 {answeredCount} · 未答 {unanswered} · 标记不确定 {flaggedCount} · 交卷前不显示答案
      </div>

      {/* 题号导航：跳题 + 标记 */}
      <div className="exam-grid" aria-label="题号导航">
        {exam.questionIds.map((id, i) => {
          const d = drafts[id]
          const done = (d?.answer ?? '').trim().length > 0
          return (
            <button
              key={id}
              type="button"
              className={`exam-cell ${i === idx ? 'current' : ''} ${done ? 'done' : ''} ${d?.flagged ? 'flagged' : ''}`}
              onClick={() => setIdx(i)}
              aria-label={`第 ${i + 1} 题${done ? '已作答' : '未作答'}${d?.flagged ? '，已标记' : ''}`}
            >
              {i + 1}
              {d?.flagged && <span className="exam-dot" />}
            </button>
          )
        })}
      </div>

      <div className="q-card" style={{ marginTop: 12 }}>
        <div className="q-head">
          <span className="chip blue">{QUESTION_TYPE_LABELS[q.type]}</span>
          <button type="button" className={`chip ${draft.flagged ? 'orange' : ''}`} onClick={() => setDraft({ flagged: !draft.flagged })} aria-pressed={!!draft.flagged}>
            <Flag size={12} /> {draft.flagged ? '已标记不确定' : '标记不确定'}
          </button>
        </div>
        <h2 className="q-content">{q.content}</h2>

        {isText ? (
          <div className="text-answer">
            <textarea className="textarea" rows={3} placeholder={q.type === 'fill' ? '在此填写答案' : '在此写下你的答案'}
              value={draft.answer} onChange={(e) => setDraft({ answer: e.target.value })} aria-label="你的答案" />
            <div className="permission-hint">交卷后对照参考答案人工自评。</div>
          </div>
        ) : (
          <div className="q-options" role={q.type === 'multiple' ? 'group' : 'radiogroup'} aria-label="选项">
            {optionList.map((o) => {
              const sel = draft.answer.includes(o.key)
              return (
                <button key={o.key} type="button" className={`option ${sel ? 'selected' : ''}`} onClick={() => toggleOption(o.key)} aria-pressed={sel}>
                  <span className="opt-mark">{o.label}</span>
                  <span className="opt-text">{o.text}</span>
                </button>
              )
            })}
          </div>
        )}
        {q.type === 'multiple' && <p className="permission-hint">多选题：选全且不选错才算对。</p>}
      </div>

      {error && <div className="form-error" role="alert" style={{ marginTop: 10 }}>{error}</div>}

      <div className="nav-row">
        <button className="btn btn-secondary" disabled={idx === 0} onClick={() => setIdx(idx - 1)}><ChevronLeft size={18} /> 上一题</button>
        {idx < total - 1 ? (
          <button className="btn btn-primary" onClick={() => setIdx(idx + 1)}>下一题 <ChevronRight size={18} /></button>
        ) : (
          <button className="btn btn-primary" onClick={() => setConfirmSubmit(true)}><Send size={16} /> 交卷</button>
        )}
      </div>
      <div className="sheet-actions" style={{ marginTop: 10 }}>
        <button className="btn btn-secondary btn-block" onClick={() => setConfirmSubmit(true)}>
          <Send size={16} /> 交卷（未答 {unanswered} 题）
        </button>
      </div>

      {confirmSubmit && (
        <div className="overlay" onClick={() => setConfirmSubmit(false)} role="presentation">
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="确认交卷">
            <h2>确认交卷？</h2>
            <p className="sheet-sub">
              共 {total} 题，已答 {answeredCount} 题，<b>未作答 {unanswered} 题</b>（未作答按答错计），标记不确定 {flaggedCount} 题。
              交卷后将统一判分，不能再修改答案。
            </p>
            <div className="sheet-actions">
              <button className="btn btn-secondary" onClick={() => setConfirmSubmit(false)}>再检查一下</button>
              <button className="btn btn-primary" onClick={() => doSubmit(false)} disabled={submitting}>{submitting ? '交卷中…' : '确认交卷'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** 考试结果页：成绩、正确率、用时、错题、简答自评、逐题回看 */
function ExamResult({ examId, onBack }: { examId: string; onBack: () => void }) {
  const exam = useLiveQuery(() => db.exams.get(examId), [examId])
  const questions = useLiveQuery(async () => {
    if (!exam) return []
    const list = await db.questions.bulkGet(exam.questionIds)
    return list.filter(Boolean) as Question[]
  }, [exam?.id], [])
  const course = useLiveQuery(async () => (exam ? db.courses.get(exam.courseId) : undefined), [exam?.courseId])
  const [openId, setOpenId] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'wrong' | 'pending'>('all')
  const [aiFor, setAiFor] = useState<string | null>(null)
  const [aiText, setAiText] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!exam) return <div className="page"><div className="card muted center">加载中…</div></div>
  const results = exam.results ?? []
  const qMap = new Map(questions.map((q) => [q.id, q]))
  const correct = results.filter((r) => r.status === 'correct').length
  const wrong = results.filter((r) => r.status === 'wrong').length
  const pending = results.filter((r) => r.status === 'pending').length
  const judged = correct + wrong
  const rate = judged ? Math.round((correct / judged) * 100) : 0
  const selfPending = results.filter((r) => r.selfGrade === null)
  const elapsed = exam.elapsedMs ?? (exam.finishedAt ? exam.finishedAt - exam.startedAt : Date.now() - exam.startedAt)

  const askAi = async (q: Question) => {
    setAiFor(q.id); setAiText(''); setAiError(''); setAiLoading(true)
    try {
      const t = await explainQuestion({ content: q.content, type: QUESTION_TYPE_LABELS[q.type], options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation })
      setAiText(t)
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'AI 请求失败')
    } finally { setAiLoading(false) }
  }

  const selfGrade = async (qid: string, grade: 'correct' | 'wrong') => {
    if (busy) return
    setBusy(true)
    try { await gradeExamText(exam.id, qid, grade) } finally { setBusy(false) }
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronLeft size={20} /> 返回模拟考试</button>
      </div>
      <div className="page-header">
        <div>
          <h1>考试结果</h1>
          <p className="subtitle">{course?.name ?? '已删除的课程'} · {new Date(exam.startedAt).toLocaleString('zh-CN')}</p>
        </div>
      </div>

      <div className="card summary-card">
        <div className="summary-grid">
          <div><div className="v" style={{ color: rate >= 60 ? 'var(--green)' : 'var(--red)', fontSize: 34 }}>{rate}<span style={{ fontSize: 16 }}> 分</span></div><div className="l">得分（满分 100 · {rate >= 60 ? '及格' : '不及格'}，60 分及格）</div></div>
          <div><div className="v" style={{ color: 'var(--blue)' }}>{rate}%</div><div className="l">正确率（已判分）</div></div>
          <div><div className="v">{exam.questionIds.length}</div><div className="l">总题数</div></div>
          <div><div className="v" style={{ color: 'var(--green)' }}>{correct}</div><div className="l">答对</div></div>
          <div><div className="v" style={{ color: 'var(--red)' }}>{wrong}</div><div className="l">答错</div></div>
          <div><div className="v" style={{ color: 'var(--orange)' }}>{pending}</div><div className="l">待自评/未判分</div></div>
          <div><div className="v">{fmt(elapsed)}</div><div className="l">用时（限时 {exam.durationMinutes} 分钟）</div></div>
        </div>
        {pending > 0 && <p className="permission-hint">有 {pending} 道题尚未判分（简答/填空需对照参考答案自评；答案待核实的题不判分）。</p>}
      </div>

      {selfPending.length > 0 && (
        <>
          <div className="section-title">待自评（简答 / 填空）</div>
          <div className="list">
            {selfPending.map((r) => {
              const q = qMap.get(r.questionId)
              if (!q) return null
              return (
                <div key={r.questionId} className="card">
                  <div className="chip">{QUESTION_TYPE_LABELS[q.type]}</div>
                  <div style={{ fontWeight: 600, margin: '6px 0', lineHeight: 1.5 }}>{q.content}</div>
                  <div className="result-exp" style={{ whiteSpace: 'pre-wrap' }}><span className="result-exp-label">我的答案</span>{r.answer || '（未作答）'}</div>
                  <div className="result-exp" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}><span className="result-exp-label">参考答案</span>{q.correctAnswer || '（暂无）'}</div>
                  <div className="sheet-actions" style={{ marginTop: 10 }}>
                    <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => selfGrade(r.questionId, 'wrong')}><XCircle size={15} /> 答错了</button>
                    <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => selfGrade(r.questionId, 'correct')}><CheckCircle2 size={15} /> 答对了</button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      <div className="section-title">逐题回看 · 错题 {wrong} 道</div>
      <div className="toolbar-row" style={{ marginBottom: 8 }}>
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="筛选回看题目">
          <option value="all">全部 {results.length} 题</option>
          <option value="wrong">只看错题 {wrong} 道</option>
          <option value="pending">只看待自评/未判分 {pending} 道</option>
        </select>
      </div>
      <div className="list">
        {results.filter((r) => (filter === 'all' ? true : filter === 'wrong' ? r.status === 'wrong' : r.status === 'pending')).map((r) => {
          const i = results.indexOf(r)
          const q = qMap.get(r.questionId)
          const open = openId === r.questionId
          const statusLabel = r.status === 'correct' ? '答对' : r.status === 'wrong' ? '答错' : '未判分'
          return (
            <div className="list-row" key={r.questionId} style={{ alignItems: 'flex-start', display: 'block' }}>
              <button type="button" className="link-btn" style={{ display: 'flex', gap: 8, width: '100%', textAlign: 'left', alignItems: 'flex-start', color: 'var(--text)' }} onClick={() => setOpenId(open ? null : r.questionId)}>
                <span className={`chip ${r.status === 'correct' ? 'green' : r.status === 'wrong' ? 'red' : 'orange'}`}>{i + 1} · {statusLabel}</span>
                <span style={{ flex: 1, fontWeight: 500, lineHeight: 1.4 }}>{q?.content ?? '（题目已删除）'}</span>
              </button>
              {open && q && (
                <div style={{ marginTop: 10 }}>
                  <div className="answer-line"><b>我的答案：</b>{r.answer || '（未作答）'}</div>
                  <div className="answer-line"><b>正确答案：</b>{r.correctAnswer || '答案待核实'}</div>
                  {q.options.length > 0 && (
                    <div className="preview-opts" style={{ marginTop: 6 }}>
                      {q.options.map((o, k) => <div key={k}>{String.fromCharCode(65 + k)}. {o}</div>)}
                    </div>
                  )}
                  {q.explanation && <div className="answer-line" style={{ marginTop: 6 }}><b>解析：</b>{q.explanation}</div>}
                  <div className="sheet-actions" style={{ marginTop: 8 }}>
                    <button className="btn btn-secondary btn-sm" disabled={aiLoading} onClick={() => askAi(q)}>{aiLoading && aiFor === q.id ? 'AI 正在思考…' : '让 AI 讲解这道题'}</button>
                  </div>
                  {aiFor === q.id && (
                    <>
                      {aiError && <div className="form-error" style={{ marginTop: 8 }} role="alert">{aiError}</div>}
                      {aiText && <div className="ai-answer"><span className="ai-badge">AI 讲解</span><div className="ai-answer-text">{aiText}</div></div>}
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
