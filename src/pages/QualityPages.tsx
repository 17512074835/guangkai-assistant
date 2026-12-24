/** 题库质量管理页（v1.1）：统计 / 异常题目列表 / 筛选 / 编辑 / 历史 / 恢复 / 人工确认 / 用户反馈 / 搜题入口 */
import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronLeft, RefreshCw, Wrench, Search as SearchIcon, AlertTriangle, CheckCircle2, History, RotateCcw, X, Save, MessageSquare, Eye,
} from 'lucide-react'
import { db } from '../db'
import type { Question } from '../db/types'
import { VERIFICATION_LABELS } from '../db/types'
import {
  runQualityAudit, listQuestionEdits, restoreQuestionSnapshot, undoQuestionEdit, effectiveQuality, markQuestionOk,
  editQuestionWithHistory, listFeedback, resolveFeedback, loadQualityStats, findSearchCandidates,
  type QualityStats,
} from '../db/quality'
import {
  QUALITY_LABELS, QUALITY_COLORS, ISSUE_LABELS, FEEDBACK_LABELS,
  type QualityStatus, type QualityIssue, type QuestionEdit, type UserFeedback,
} from '../db/quality-types'
import { inspectAll } from '../lib/quality'
import type { Tab } from '../App'
import { back, useUIState } from '../lib/router'

export type QualitySub = 'home' | 'issues' | 'review' | 'feedback'

interface Props {
  sub: QualitySub
  go: (tab: Tab, arg?: any) => void
  notify: (m: string) => void
}

const QUALITY_FILTERS: (QualityStatus | 'all' | 'abnormal' | 'missing-answer' | 'options')[] = [
  'all', 'abnormal', 'pending-verify', 'stem-abnormal', 'options-abnormal', 'answer-abnormal', 'explain-abnormal', 'suspected-dup', 'manual-ok', 'normal', 'missing-answer', 'options',
]

function filterLabel(f: string): string {
  if (f === 'all') return '全部'
  if (f === 'abnormal') return '异常题目'
  if (f === 'missing-answer') return '缺答案'
  if (f === 'options') return '选项异常'
  return QUALITY_LABELS[f as QualityStatus] ?? f
}

function fmtTime(t: number): string {
  return new Date(t).toLocaleString('zh-CN')
}

/** 题目编辑弹窗：题干/选项/答案/解析/知识点/质量状态 */
function EditSheet({ question, onClose, onSaved }: { question: Question; onClose: () => void; onSaved: (msg: string) => void }) {
  const [content, setContent] = useState(question.content)
  const [options, setOptions] = useState<string[]>([...(question.options ?? [])])
  const [correctAnswer, setCorrectAnswer] = useState(question.correctAnswer)
  const [explanation, setExplanation] = useState(question.explanation ?? '')
  const [verificationStatus, setVerificationStatus] = useState(question.verificationStatus)
  const [qualityStatus, setQualityStatus] = useState<QualityStatus>(effectiveQuality(question))
  const [qualityNote, setQualityNote] = useState(question.qualityNote ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const history = useLiveQuery(() => listQuestionEdits(question.id), [question.id], [] as QuestionEdit[])

  const isChoice = question.type === 'single' || question.type === 'multiple'
  const setOpt = (i: number, v: string) => setOptions((cur) => { const n = [...cur]; n[i] = v; return n })
  const addOpt = () => setOptions((cur) => [...cur, ''])
  const removeOpt = (i: number) => setOptions((cur) => cur.filter((_, j) => j !== i))

  const save = async () => {
    if (busy) return
    setBusy(true); setError('')
    try {
      if (!content.trim()) throw new Error('题干不能为空')
      if (isChoice && options.some((o) => !o.trim())) throw new Error('选项不能为空（可删除多余的选项）')
      await editQuestionWithHistory(question.id, {
        content: content.trim(), options: isChoice ? options.map((o) => o.trim()) : [], correctAnswer: correctAnswer.trim(),
        explanation: explanation, verificationStatus, qualityStatus, qualityNote,
      }, { reason: reason.trim() || '人工编辑题目' })
      onSaved('已保存修改（原内容已存入修改历史，可随时恢复）')
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败') } finally { setBusy(false) }
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="编辑题目" style={{ maxWidth: 700 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>编辑题目</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <p className="sheet-sub">修改会完整记录前后内容（修改历史），可恢复任意版本；不会改动答题历史、错题本与积分。</p>

        <div className="field">
          <label htmlFor="qe-content">题干</label>
          <textarea id="qe-content" className="textarea" rows={3} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
        {isChoice && (
          <div className="field">
            <label>选项（{options.length} 个）</label>
            {options.map((o, i) => (
              <div key={i} className="row" style={{ marginBottom: 6 }}>
                <span className="opt-tag">{String.fromCharCode(65 + i)}</span>
                <input className="input" value={o} onChange={(e) => setOpt(i, e.target.value)} aria-label={`选项 ${String.fromCharCode(65 + i)}`} />
                <button className="btn btn-ghost btn-sm" onClick={() => removeOpt(i)} aria-label="删除选项"><X size={14} /></button>
              </div>
            ))}
            <button className="btn btn-secondary btn-sm" onClick={addOpt}>+ 添加选项</button>
          </div>
        )}
        <div className="quad">
          <div className="field"><label htmlFor="qe-ans">标准答案</label><input id="qe-ans" className="input" value={correctAnswer} onChange={(e) => setCorrectAnswer(e.target.value)} placeholder={isChoice ? '如 B 或 AC' : '对 / 错 或参考答案'} /></div>
          <div className="field"><label htmlFor="qe-ver">答案可信度</label>
            <select id="qe-ver" className="input" value={verificationStatus} onChange={(e) => setVerificationStatus(e.target.value as Question['verificationStatus'])}>
              {(Object.keys(VERIFICATION_LABELS) as Question['verificationStatus'][]).map((k) => <option key={k} value={k}>{VERIFICATION_LABELS[k]}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="qe-qs">质量状态</label>
            <select id="qe-qs" className="input" value={qualityStatus} onChange={(e) => setQualityStatus(e.target.value as QualityStatus)}>
              {(Object.keys(QUALITY_LABELS) as QualityStatus[]).map((k) => <option key={k} value={k}>{QUALITY_LABELS[k]}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="qe-note">质量备注</label><input id="qe-note" className="input" value={qualityNote} onChange={(e) => setQualityNote(e.target.value)} placeholder="可选" /></div>
        </div>
        <div className="field"><label htmlFor="qe-exp">解析</label><textarea id="qe-exp" className="textarea" rows={3} value={explanation} onChange={(e) => setExplanation(e.target.value)} /></div>
        <div className="field"><label htmlFor="qe-reason">修改原因（会写进历史）</label><input id="qe-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="如：按平台答案修正 / 人工核对题干" /></div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="sheet-actions">
          <button className="btn btn-secondary" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}><Save size={15} /> {busy ? '保存中…' : '保存修改'}</button>
        </div>

        <div className="section-title" style={{ margin: '14px 0 6px' }}>
          <span>修改历史（{(history ?? []).length} 条）</span>
          <button className="link-btn" onClick={() => setShowHistory((v) => !v)}><History size={13} /> {showHistory ? '收起' : '展开'}</button>
        </div>
        {(history ?? []).length === 0 ? <p className="permission-hint">还没有修改历史。</p> : showHistory && (
          <div className="history-list">
            {(history ?? []).map((h) => (
              <div key={h.id} className="history-item">
                <div className="history-head"><span className="chip">{h.kind === 'restore' ? '恢复' : h.kind === 'confirm-ok' ? '确认正常' : h.kind === 'adopt-suggestion' ? '人工确认采用' : '人工修改'}</span><span className="chip">{fmtTime(h.at)}</span></div>
                <div className="history-reason">{h.reason}</div>
                <div className="history-diff">
                  <div><b>修改前：</b>答案「{h.before.correctAnswer || '空'}」 · 题干 {(h.before.content || '').slice(0, 30)}…</div>
                  <div><b>修改后：</b>答案「{h.after.correctAnswer || '空'}」 · 题干 {(h.after.content || '').slice(0, 30)}…</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={async () => { await undoQuestionEdit(h.id); onSaved('已恢复修改前的版本'); onClose() }}><RotateCcw size={13} /> 恢复到这个版本</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** 单题质量面板（查看异常、历史、恢复、标记正常） */
function QualityDetailSheet({ question, courseName, issues, onClose, onChanged }: { question: Question; courseName: string; issues: { issue: QualityIssue; detail: string }[]; onClose: () => void; onChanged: (m: string) => void }) {
  const [showEdit, setShowEdit] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const history = useLiveQuery(() => listQuestionEdits(question.id), [question.id], [] as QuestionEdit[])
  const feedbacks = useLiveQuery(() => listFeedback(question.id), [question.id], [] as UserFeedback[])
  // 实时读取最新题目（编辑后刷新）
  const live = useLiveQuery(() => db.questions.get(question.id), [question.id])
  const q = live ?? question
  const qs = effectiveQuality(q)

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="题目质量详情" style={{ maxWidth: 700 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>题目质量详情</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div style={{ margin: '8px 0' }}>
          <span className={`chip ${QUALITY_COLORS[qs]}`}>{QUALITY_LABELS[qs]}</span>
          <span className="chip" style={{ marginLeft: 6 }}>{VERIFICATION_LABELS[q.verificationStatus]}</span>
          <span className="chip" style={{ marginLeft: 6 }}>{courseName}</span>
        </div>
        <div className="q-preview">
          <div className="q-preview-stem">{q.content}</div>
          {(q.options ?? []).length > 0 && (
            <div className="q-preview-opts">
              {q.options.map((o, i) => <div key={i}><b>{String.fromCharCode(65 + i)}.</b> {o || '（空）'}</div>)}
            </div>
          )}
          <div className="answer-line"><b>标准答案：</b>{q.correctAnswer || '（空）'} <span className="chip" style={{ marginLeft: 6 }}>{VERIFICATION_LABELS[q.verificationStatus]}</span></div>
          {q.explanation && <div className="answer-line"><b>解析：</b>{q.explanation}</div>}
          <div className="answer-line"><b>来源：</b>{q.source || '未标注'}</div>
        </div>
        {issues.length > 0 && (
          <div className="issue-list">
            <div className="section-title" style={{ margin: '8px 0 6px', fontSize: 13 }}>检测到的问题（{issues.length}）</div>
            {issues.map((i, k) => <div key={k} className="issue-row"><AlertTriangle size={14} /> <b>{ISSUE_LABELS[i.issue]}</b>：{i.detail}</div>)}
          </div>
        )}
        {q.qualityNote && <p className="permission-hint">备注：{q.qualityNote}</p>}
        <div className="sheet-actions" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" onClick={() => setShowEdit(true)}><Wrench size={14} /> 编辑题目</button>
          <button className="btn btn-secondary btn-sm" onClick={async () => { await markQuestionOk(q.id); onChanged('已标记为「人工确认无误」'); }}><CheckCircle2 size={14} /> 人工确认正常</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setShowHistory((v) => !v)}><History size={14} /> 修改历史（{(history ?? []).length}）</button>
        </div>

        {showHistory && (
          <div className="history-list">
            {(history ?? []).length === 0 ? <p className="permission-hint">还没有修改历史。</p> : (history ?? []).map((h) => (
              <div key={h.id} className="history-item">
                <div className="history-head"><span className="chip">{h.kind === 'restore' ? '恢复' : h.kind === 'adopt-suggestion' ? '人工确认采用' : h.kind === 'confirm-ok' ? '确认正常' : '人工修改'}</span><span className="chip">{fmtTime(h.at)}</span></div>
                <div className="history-reason">{h.reason}</div>
                <div className="history-diff"><div>前：答案「{h.before.correctAnswer || '空'}」· 题干 {h.before.content.slice(0, 24)}…</div><div>后：答案「{h.after.correctAnswer || '空'}」· 题干 {h.after.content.slice(0, 24)}…</div></div>
                <button className="btn btn-secondary btn-sm" onClick={async () => { await restoreQuestionSnapshot(q.id, h.before, '从修改历史恢复'); onChanged('已恢复到这个版本'); }}><RotateCcw size={13} /> 恢复到这个版本</button>
              </div>
            ))}
          </div>
        )}
        {feedbacks && feedbacks.length > 0 && (
          <div className="issue-list">
            <div className="section-title" style={{ margin: '8px 0 6px', fontSize: 13 }}>用户反馈（{feedbacks.length}）</div>
            {feedbacks.map((f) => (
              <div key={f.id} className="issue-row"><MessageSquare size={14} /> <b>{FEEDBACK_LABELS[f.type]}</b>：{f.content || '（无补充说明）'} <span className="muted">· {fmtTime(f.submittedAt)} · {f.status === 'open' ? '待处理' : '已处理'}</span></div>
            ))}
          </div>
        )}
        {showEdit && <EditSheet question={q} onClose={() => setShowEdit(false)} onSaved={(m) => { onChanged(m); onClose() }} />}
      </div>
    </div>
  )
}

/** 题库质量管理首页：统计 + 课程筛选 + 数字点击进入列表 */
function QualityHome({ go, notify }: Props) {
  const [stats, setStats] = useState<QualityStats | null>(null)
  const [running, setRunning] = useState(false)
  const [courses, setCourses] = useState<{ id: string; name: string }[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [pending, setPending] = useState<{ lookup: any; question: Question }[]>([])
  const [candidateCount, setCandidateCount] = useState(0)

  const reload = async () => {
    const [s, cs, qs] = await Promise.all([loadQualityStats(), db.courses.toArray(), db.questions.toArray()])
    setStats(s); setCourses(cs.map((c) => ({ id: c.id, name: c.name }))); setQuestions(qs)
    setCandidateCount(findSearchCandidates(qs).length)
    const { listPendingReviews } = await import('../db/quality')
    setPending(await listPendingReviews())
  }
  useEffect(() => {
    void reload()
    const onAudited = () => { void reload() }
    window.addEventListener('gk-quality-audited', onAudited)
    return () => window.removeEventListener('gk-quality-audited', onAudited)
  }, [])

  const audit = async () => {
    if (running) return
    setRunning(true)
    try {
      const r = await runQualityAudit()
      notify(`巡检完成：共 ${r.total} 题，异常 ${r.abnormal}、待核实 ${r.pending}、正常 ${r.normal}（不会修改任何答案）`)
      await reload()
    } catch (e) { notify(e instanceof Error ? e.message : '巡检失败') } finally { setRunning(false) }
  }

  if (!stats) return <div className="page"><div className="card muted center">加载中…</div></div>

  const openList = (arg: any) => go('quality', { sub: 'issues', ...arg })

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={() => back()}><ChevronLeft size={18} /> 返回</button>
      </div>
      <div className="page-header">
        <div><h1>题库质量管理</h1><p className="subtitle">全量质检 · 编辑留痕 · 联网搜题 · 人工审核（AI 永不自动改题）</p></div>
        <button className="btn btn-secondary btn-sm" onClick={reload}><RefreshCw size={14} /> 刷新</button>
      </div>

      <div className="card" style={{ marginBottom: 10 }}>
        <div className="stats-grid" style={{ marginBottom: 8 }}>
          <div className="stat-card"><div className="stat-top"><span>题库总题数</span></div><div className="stat-value">{stats.total}</div></div>
          <div className="stat-card"><div className="stat-top"><span>正常题目</span></div><div className="stat-value" style={{ color: 'var(--green)' }}>{stats.normal}</div></div>
          <div className="stat-card"><div className="stat-top"><span>异常题目</span></div><div className="stat-value" style={{ color: 'var(--red)' }}>{stats.abnormal}</div></div>
          <div className="stat-card"><div className="stat-top"><span>待核实</span></div><div className="stat-value" style={{ color: 'var(--blue)' }}>{stats.pending}</div></div>
        </div>
        <div className="quality-stat-chips">
          <button className="qstat-chip" onClick={() => openList({ filter: 'missing-answer' })}>缺失答案 <b>{stats.answerMissing}</b></button>
          <button className="qstat-chip" onClick={() => openList({ filter: 'options' })}>选项异常 <b>{stats.optionsAbnormal}</b></button>
          <button className="qstat-chip" onClick={() => openList({ filter: 'explain-missing' })}>解析缺失 <b>{stats.explainMissing}</b></button>
          <button className="qstat-chip" onClick={() => go('quality', { sub: 'feedback' })}>用户反馈 <b>{stats.feedbackOpen}</b></button>
          <button className="qstat-chip" onClick={() => go('quality', { sub: 'review' })}>等待人工审核 <b>{stats.awaitingReview}</b></button>
          <button className="qstat-chip" onClick={() => openList({ filter: 'confirmed' })}>人工确认补全 <b>{stats.confirmedFilled}</b></button>
        </div>
        <div className="sheet-actions" style={{ marginTop: 10 }}>
          <button className="btn btn-primary btn-sm" onClick={audit} disabled={running}><Wrench size={14} /> {running ? '巡检中…' : '运行全量巡检（不改答案）'}</button>
          <button className="btn btn-secondary btn-sm" onClick={() => openList({ filter: 'all' })}><Eye size={14} /> 查看全部题目</button>
        </div>
      </div>

      <div className="section-title"><span>按课程查看</span><span className="set-tag">COURSES</span></div>
      <div className="list">
        {stats.byCourse.map((c) => (
          <button key={c.courseId} className="list-row" onClick={() => openList({ courseId: c.courseId, filter: 'all' })}>
            <span className="icon-badge blue"><AlertTriangle size={16} /></span>
            <div className="grow">
              <div className="title">{c.name}</div>
              <div className="sub">{c.total} 题 · 正常 {c.normal} · 异常 {c.abnormal} · 待核实 {c.pending} · 缺答案 {c.answerMissing} · 反馈 {c.feedbackOpen} · 待审核 {c.awaitingReview}</div>
            </div>
            <ChevronLeft size={16} style={{ transform: 'rotate(180deg)', opacity: 0.4 }} />
          </button>
        ))}
      </div>

      <div className="section-title"><span>已检索到建议、等待人工确认的题目（{pending.length}）</span><button className="link-btn" onClick={() => go('quality', { sub: 'review' })}>去审核中心</button></div>
      {pending.length === 0 ? <div className="card muted center" style={{ padding: 14, fontSize: 13 }}>暂无待审核记录。可在「答案审核中心」里对缺答案/待核实题发起联网搜题。</div> : (
        <div className="list">
          {pending.slice(0, 5).map((p) => (
            <button key={p.lookup.id} className="list-row" onClick={() => go('quality', { sub: 'review', questionId: p.question.id })}>
              <span className="icon-badge orange"><SearchIcon size={16} /></span>
              <div className="grow"><div className="title">{p.question.content.slice(0, 42)}</div><div className="sub">建议答案：{p.lookup.suggestedAnswer} · {new Date(p.lookup.at).toLocaleDateString('zh-CN')} · 未采用</div></div>
            </button>
          ))}
        </div>
      )}

      <div className="section-title">需要联网搜题的题（{candidateCount}）</div>
      <div className="list">
        <button className="list-row" onClick={() => go('quality', { sub: 'review' })}>
          <span className="icon-badge purple"><SearchIcon size={16} /></span>
          <div className="grow"><div className="title">进入答案审核中心</div><div className="sub">无答案 / 答案待核实 / 可信度较低的题可以单题或批量联网搜题；结果只保存为待审核记录，不会改动题目</div></div>
        </button>
      </div>
      {questions.length === 0 && <p className="permission-hint" style={{ marginTop: 12 }}>还没有题目，先到「我的课程」导入题库。</p>}
      {courses.length === 0 && <p className="permission-hint">还没有课程。</p>}
    </div>
  )
}

/** 题目列表（筛选 + 搜索 + 点题看详情） */
function IssueList({ notify, initialFilter, initialCourseId }: Omit<Props, 'go'> & { initialFilter?: string; initialCourseId?: string }) {
  // 筛选条件按「进入入口」分开记忆：从不同入口进来不会互相覆盖；返回时恢复原筛选
  const uiKey = `quality:issues:${initialFilter ?? 'all'}:${initialCourseId ?? 'all'}`
  const [courseId, setCourseId] = useUIState<string>(uiKey + ':course', initialCourseId ?? 'all')
  const [type, setType] = useUIState<string>(uiKey + ':type', 'all')
  const [filter, setFilter] = useUIState<string>(uiKey + ':filter', initialFilter ?? 'all')
  const [verify, setVerify] = useUIState<string>(uiKey + ':verify', 'all')
  const [kw, setKw] = useUIState<string>(uiKey + ':kw', '')
  const [limit, setLimit] = useUIState<number>(uiKey + ':limit', 60)
  const [detail, setDetail] = useState<Question | null>(null)
  const [detailIssues, setDetailIssues] = useState<{ issue: QualityIssue; detail: string }[]>([])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const feedbacks = useLiveQuery(() => db.userFeedback.toArray(), [], [] as UserFeedback[])
  const edits = useLiveQuery(() => db.questionEdits.toArray(), [], [] as QuestionEdit[])

  const { inspection, rows } = useMemo(() => {
    const ins = inspectAll(questions ?? [])
    const qs = (questions ?? []).map((q) => ({ q, r: ins.get(q.id)!, st: effectiveQuality(q) }))
    const kwLow = kw.trim().toLowerCase()
    const filtered = qs.filter(({ q, r, st }) => {
      if (courseId !== 'all' && q.courseId !== courseId) return false
      if (type !== 'all' && q.type !== type) return false
      if (verify !== 'all' && q.verificationStatus !== verify) return false
      if (filter === 'abnormal') { if (st === 'normal' || st === 'manual-ok' || st === 'pending-verify') return false }
      else if (filter === 'missing-answer') { if ((q.correctAnswer ?? '').trim()) return false }
      else if (filter === 'options') { if (!r.issues.some((i) => i.issue.startsWith('options-'))) return false }
      else if (filter === 'explain-missing') { if ((q.explanation ?? '').trim()) return false }
      else if (filter === 'confirmed') { if (!edits.some((e) => e.questionId === q.id && e.kind === 'adopt-suggestion')) return false }
      else if (filter !== 'all') { if (st !== filter) return false }
      if (kwLow && !`${q.content}\n${(q.options ?? []).join('\n')}\n${q.explanation ?? ''}`.toLowerCase().includes(kwLow)) return false
      return true
    })
    return { inspection: ins, rows: filtered }
  }, [questions, courseId, type, verify, filter, kw, edits])

  const courseName = (id: string) => courses.find((c) => c.id === id)?.name ?? '已删除课程'

  const openDetail = (q: Question) => {
    const r = inspection.get(q.id)
    setDetail(q); setDetailIssues(r?.issues ?? [])
  }

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={() => back()}><ChevronLeft size={18} /> 返回质量管理</button>
      </div>
      <div className="page-header">
        <div><h1>题目列表</h1><p className="subtitle">筛选 {filterLabel(filter)} · 共 {rows.length} 题</p></div>
      </div>

      <div className="qfilter-grid">
        <select className="input" value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="课程筛选">
          <option value="all">全部课程</option>
          {(courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label="题型筛选">
          <option value="all">全部题型</option>
          <option value="single">单选题</option><option value="multiple">多选题</option><option value="judge">判断题</option><option value="fill">填空题</option><option value="short">简答题</option>
        </select>
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="异常类型筛选">
          {QUALITY_FILTERS.map((f) => <option key={f} value={f}>{filterLabel(f)}</option>)}
        </select>
        <select className="input" value={verify} onChange={(e) => setVerify(e.target.value)} aria-label="答案可信度筛选">
          <option value="all">全部可信度</option>
          {(Object.keys(VERIFICATION_LABELS) as Question['verificationStatus'][]).map((k) => <option key={k} value={k}>{VERIFICATION_LABELS[k]}</option>)}
        </select>
      </div>
      <div className="search-bar" style={{ marginTop: 8 }}>
        <SearchIcon size={16} className="search-ic" />
        <input className="search-input" value={kw} onChange={(e) => setKw(e.target.value)} placeholder="按题干/选项/解析关键词筛选" aria-label="关键词筛选" />
      </div>

      <div className="list" style={{ marginTop: 10 }}>
        {rows.length === 0 && <div className="muted center" style={{ padding: 18 }}>没有符合条件的题目</div>}
        {rows.slice(0, limit).map(({ q, r, st }) => {
          const fbs = (feedbacks ?? []).filter((f) => f.questionId === q.id && f.status === 'open').length
          return (
            <button key={q.id} className="list-row q-list-row" onClick={() => openDetail(q)}>
              <span className={`icon-badge ${QUALITY_COLORS[st]}`}>{st === 'normal' || st === 'manual-ok' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}</span>
              <div className="grow">
                <div className="title q-list-title">{q.content.slice(0, 64) || '（题干为空）'}</div>
                <div className="sub">
                  {courseName(q.courseId)} · {({ single: '单选', multiple: '多选', judge: '判断', fill: '填空', short: '简答' } as Record<string, string>)[q.type]} · {QUALITY_LABELS[st]}
                  {r.issues.length > 0 && ' · 问题：' + r.issues.slice(0, 3).map((i) => ISSUE_LABELS[i.issue]).join('、')}
                  {!q.correctAnswer && ' · 无答案'}
                  {fbs > 0 && ` · 反馈 ${fbs}`}
                </div>
              </div>
              <ChevronLeft size={16} style={{ transform: 'rotate(180deg)', opacity: 0.4 }} />
            </button>
          )
        })}
      </div>
      {rows.length > limit && <div className="sheet-actions"><button className="btn btn-secondary btn-block" onClick={() => setLimit(limit + 100)}>加载更多（已显示 {limit}/{rows.length}）</button></div>}

      {detail && (
        <QualityDetailSheet
          question={detail}
          courseName={courseName(detail.courseId)}
          issues={detailIssues}
          onClose={() => setDetail(null)}
          onChanged={(m) => { notify(m); setDetail(null) }}
        />
      )}
    </div>
  )
}

/** 用户反馈列表 */
function FeedbackList({ notify }: Omit<Props, 'go'>) {
  const feedbacks = useLiveQuery(() => db.userFeedback.orderBy('submittedAt').reverse().toArray(), [], [] as UserFeedback[])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [] as Question[])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const qm = new Map(questions.map((q) => [q.id, q])); const cm = new Map(courses.map((c) => [c.id, c.name]))
  const [status, setStatus] = useUIState<'all' | 'open' | 'resolved' | 'dismissed'>('quality:feedback:status', 'all')
  const list = (feedbacks ?? []).filter((f) => status === 'all' || f.status === status)
  const [detail, setDetail] = useState<UserFeedback | null>(null)

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={() => back()}><ChevronLeft size={18} /> 返回质量管理</button>
      </div>
      <div className="page-header"><div><h1>用户反馈</h1><p className="subtitle">刷题时点「题目有问题？」提交的纠错记录；反馈不会自动改题</p></div></div>
      <div className="seg-control">
        {(['all', 'open', 'resolved', 'dismissed'] as const).map((s) => <button key={s} className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>{s === 'all' ? '全部' : s === 'open' ? '待处理' : s === 'resolved' ? '已解决' : '忽略'}</button>)}
      </div>
      {list.length === 0 ? <div className="empty"><div className="empty-icon"><MessageSquare size={24} /></div><h3>暂无反馈记录</h3><p>刷题遇到题目问题时可点题目下方的「题目有问题？」提交</p></div> : (
        <div className="list">
          {list.map((f) => (
            <button key={f.id} className="list-row" onClick={() => setDetail(f)}>
              <span className={`icon-badge ${f.status === 'open' ? 'orange' : 'green'}`}><MessageSquare size={16} /></span>
              <div className="grow">
                <div className="title">{(qm.get(f.questionId)?.content ?? '题目已删除').slice(0, 46)}</div>
                <div className="sub">{FEEDBACK_LABELS[f.type]} · {cm.get(f.courseId) ?? '已删除课程'} · {fmtTime(f.submittedAt)} · {f.status === 'open' ? '待处理' : f.status === 'resolved' ? '已解决' : '已忽略'}</div>
              </div>
            </button>
          ))}
        </div>
      )}
      {detail && (
        <div className="overlay" onClick={() => setDetail(null)} role="presentation">
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="反馈详情" style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>反馈详情</h2><button className="icon-btn" onClick={() => setDetail(null)} aria-label="关闭"><X size={18} /></button></div>
            <div className="q-preview">
              <div className="q-preview-stem">{qm.get(detail.questionId)?.content ?? '题目已删除'}</div>
              <div className="answer-line"><b>问题类型：</b>{FEEDBACK_LABELS[detail.type]}</div>
              <div className="answer-line"><b>补充说明：</b>{detail.content || '（无）'}</div>
              <div className="answer-line"><b>提交时间：</b>{fmtTime(detail.submittedAt)}</div>
              <div className="answer-line"><b>当前状态：</b>{detail.status === 'open' ? '待处理' : detail.status === 'resolved' ? '已解决' : '已忽略'}</div>
            </div>
            {detail.status === 'open' && (
              <div className="sheet-actions">
                <button className="btn btn-secondary" onClick={async () => { await resolveFeedback(detail.id, 'dismissed'); notify('已忽略该反馈'); setDetail(null) }}>忽略</button>
                <button className="btn btn-primary" onClick={async () => { await resolveFeedback(detail.id, 'resolved'); notify('已标记为解决（可到题目列表继续编辑题目）'); setDetail(null) }}><CheckCircle2 size={15} /> 标记已解决</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function QualityPages({ sub, go, notify, initialFilter, initialCourseId }: Props & { initialFilter?: string; initialCourseId?: string }) {
  if (sub === 'issues') return <IssueList notify={notify} sub={sub} initialFilter={initialFilter} initialCourseId={initialCourseId} />
  if (sub === 'feedback') return <FeedbackList notify={notify} sub={sub} />
  return <QualityHome go={go} notify={notify} sub={sub} />
}
