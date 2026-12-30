import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, XCircle, ChevronLeft, ChevronRight, RotateCcw, Flag, ListChecks, AlertTriangle, Play, BookOpen } from 'lucide-react'
import { back } from '../lib/router'
import { db, startRound, startKnowledgePointRound, submitAnswer, finishRound, ROUND_SIZE, shuffle, getResumableRound, firstUnansweredIndex, toggleCourseStar, abandonRound, type JudgeResult } from '../db'
import { levelQuestions } from '../db/adventure'
import { QUESTION_TYPE_LABELS, type Question, type Round } from '../db/types'
import { explainQuestion } from '../lib/ai'
import { loadPrefs, playTone } from '../lib/prefs'
import { listFavorites, toggleFavorite } from '../db/appdata'
import { FeedbackSheet } from '../components/FeedbackSheet'
import { QUALITY_LABELS } from '../db/quality-types'
import { inferKnowledgePoint } from './WeakAnalysisPage'
import { classifyByCourse } from '../lib/courseTopics'

interface Props {
  initialCourseId?: string | null
  onCourseChange?: (id: string | null) => void
  /** 来自薄弱知识点分析的专项刷题请求 */
  kpRequest?: { courseId: string; knowledgePoint: string; seq: number } | null
  onKpHandled?: () => void
  /** 打开模拟考试（带上当前所选课程） */
  onStartExam?: (courseId: string | null) => void
  /** v1.6.0：轻提示（课程标星等） */
  notify?: (m: string) => void
}

function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

export function AnswerPage({ initialCourseId = null, onCourseChange, kpRequest = null, onKpHandled, onStartExam, notify = () => {} }: Props) {
  const [courseId, setCourseId] = useState<string | null>(initialCourseId ?? (() => { try { return sessionStorage.getItem('gk-last-course') } catch { return null } })())
  const [round, setRound] = useState<Round | null>(null)
  const [idx, setIdx] = useState(0)
  const [mode, setMode] = useState<'normal' | 'wrong'>('normal')
  const [startError, setStartError] = useState('')
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState('')
  const [studyStart, setStudyStart] = useState(false)
  const [resumeInfo, setResumeInfo] = useState<Record<string, { answered: number; total: number; idx: number }>>({})
  const handledSeq = useRef(0)

  useEffect(() => {
    // 路由带了课程 → 用路由的；否则保留上次选过的课程（sessionStorage 记忆）
    if (initialCourseId) setCourseId(initialCourseId)
    else setCourseId((prev) => prev ?? (() => { try { return sessionStorage.getItem('gk-last-course') } catch { return null } })())
  }, [initialCourseId])

  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const allQuestions = useLiveQuery(() => db.questions.toArray(), [], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.toArray(), [], [])
  const history = useLiveQuery(() => db.answerHistory.toArray(), [], [])

  const counts = useMemo(() => {
    const total = new Map<string, number>()
    const wrongPending = new Map<string, number>()
    for (const q of allQuestions ?? []) total.set(q.courseId, (total.get(q.courseId) ?? 0) + 1)
    for (const w of wrongs ?? []) {
      if (!w.mastered) wrongPending.set(w.courseId, (wrongPending.get(w.courseId) ?? 0) + 1)
    }
    return { total, wrongPending }
  }, [allQuestions, wrongs])

  /** v1.6.0：每门课的进度（已答不重复题数 / 总题数、已判分正确率）与有没有「进行中」可恢复轮次 */
  const progress = useMemo(() => {
    const qCourse = new Map<string, string>()
    const total = new Map<string, number>()
    for (const q of allQuestions ?? []) { qCourse.set(q.id, q.courseId); total.set(q.courseId, (total.get(q.courseId) ?? 0) + 1) }
    const per = new Map<string, { done: Set<string>; correct: number; judged: number }>()
    for (const a of history ?? []) {
      const cid = qCourse.get(a.questionId)
      if (!cid) continue
      const rec = per.get(cid) ?? { done: new Set<string>(), correct: 0, judged: 0 }
      rec.done.add(a.questionId)
      if (!a.pending) { rec.judged += 1; if (a.isCorrect) rec.correct += 1 }
      per.set(cid, rec)
    }
    const out = new Map<string, { done: number; total: number; rate: number | null }>()
    for (const c of courses ?? []) {
      const rec = per.get(c.id)
      out.set(c.id, { done: rec?.done.size ?? 0, total: total.get(c.id) ?? 0, rate: rec && rec.judged ? Math.round((rec.correct / rec.judged) * 100) : null })
    }
    return out
  }, [allQuestions, history, courses])

  /** v1.6.0：加载每门课有没有进行中的可恢复轮次 */
  useEffect(() => {
    if (round) return
    let cancelled = false
    void (async () => {
      const out: Record<string, { answered: number; total: number; idx: number }> = {}
      for (const c of courses ?? []) {
        for (const m of ['normal', 'wrong'] as const) {
          const r = await getResumableRound(c.id, m)
          if (!r) continue
          const hist = await db.answerHistory.where('roundId').equals(r.id).toArray()
          out[c.id + ':' + m] = { answered: hist.length, total: r.questionIds.length, idx: (await firstUnansweredIndex(r)) + 1 }
        }
      }
      if (!cancelled) setResumeInfo(out)
    })()
    return () => { cancelled = true }
  }, [courses, round])

  /** v1.6.0：重点课程（标星）排前面，其余按名字 */
  const sortedCourses = useMemo(() => {
    return [...(courses ?? [])].sort((a, b) => {
      const sa = a.starred ? 0 : 1, sb = b.starred ? 0 : 1
      if (sa !== sb) return sa - sb
      return a.name.localeCompare(b.name, 'zh-Hans-CN')
    })
  }, [courses])
  const course = (courses ?? []).find((c) => c.id === courseId) ?? null

  const begin = async (m: 'normal' | 'wrong' = 'normal', cid: string | null = courseId, opts: { restart?: boolean; study?: boolean } = {}) => {
    if (!cid || starting) return
    setStartError('')
    setStarting(true)
    try {
      // 背题模式：独立浏览轮次（不参与进度恢复，不动正在进行的刷题进度）
      if (opts.study) {
        const { round: r, poolSize } = await startRound(cid, m)
        if (r.questionIds.length === 0) { setStartError('这门课还没有题目。'); return }
        const sr = { ...r, resumable: false }
        await db.rounds.put(sr)
        setMode(m); setRound(sr); setIdx(0); setStudyStart(true)
        setNotice(`背题模式 · 共 ${poolSize} 题，直接看题目和答案（不判分）；进度不保存`)
        return
      }
      // v1.6.0：中途退出的轮次保留进度 → 再点同一门课自动接着刷（restart=true 才重开）
      if (!opts.restart) {
        const open = await getResumableRound(cid, m)
        if (open) {
          const hist = await db.answerHistory.where('roundId').equals(open.id).toArray()
          if (hist.length < open.questionIds.length) {
            const at = await firstUnansweredIndex(open)
            setMode(m)
            setRound(open)
            setIdx(at)
            setStudyStart(!!opts.study)
            setNotice(`已恢复上次进度：已答 ${hist.length} / ${open.questionIds.length}，从第 ${at + 1} 题继续`)
            return
          }
          // 这一轮已经全部答完 → 关掉它另起一轮
          await abandonRound(open.id)
        }
      } else {
        // 重新开始：把该课程同模式的进行中轮次关掉
        for (const mm of ['normal', 'wrong'] as const) {
          let r = await getResumableRound(cid, mm)
          while (r) { await abandonRound(r.id); r = await getResumableRound(cid, mm) }
        }
      }
      const { round: r, poolSize } = await startRound(cid, m)
      if (r.questionIds.length === 0) {
        setStartError(m === 'wrong' ? '这门课目前没有待复习的错题。' : '这门课还没有题目，请先到课程详情里添加或导入题目。')
        return
      }
      setMode(m)
      setRound(r)
      setIdx(0)
      setStudyStart(!!opts.study)
      setNotice(`本课共 ${poolSize} 题，一次刷完；中途退出会保存进度`)
    } catch (e) {
      setStartError(e instanceof Error ? e.message : '开始失败')
    } finally {
      setStarting(false)
    }
  }

  // 来自薄弱知识点分析的专项刷题：自动按知识点抽题并进入答题
  useEffect(() => {
    if (!kpRequest || handledSeq.current === kpRequest.seq) return
    handledSeq.current = kpRequest.seq
    const run = async () => {
      setStartError('')
      setStarting(true)
      try {
        const { round: r, poolSize } = await startKnowledgePointRound(kpRequest.courseId, kpRequest.knowledgePoint, (q) => classifyByCourse(q, course?.name) ?? inferKnowledgePoint(q))
        if (r.questionIds.length === 0) {
          setStartError(`「${kpRequest.knowledgePoint}」下暂时没有题目。`)
          return
        }
        setCourseId(kpRequest.courseId)
        onCourseChange?.(kpRequest.courseId)
        setMode('normal')
        setRound(r)
        setIdx(0)
        setNotice(`专项刷题 · 知识点「${kpRequest.knowledgePoint}」· 共 ${poolSize} 题，最多抽 ${ROUND_SIZE} 道`)
      } catch (e) {
        setStartError(e instanceof Error ? e.message : '开始失败')
      } finally {
        setStarting(false)
        onKpHandled?.()
      }
    }
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kpRequest])

  // 来自薄弱知识点分析的专项刷题（v1.2.4 修复）：App 的 WeakAnalysisPage.onPractice 把请求写进 sessionStorage
  // 的 gk-kp-request 并跳转到这里；本页此前只认 kpRequest prop（App 从未传入），导致点了停在选课页。
  // 这里读一次即删（防止刷新/重复触发），并按知识点开一轮。
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      let req: { courseId: string; knowledgePoint: string } | null = null
      try {
        const raw = sessionStorage.getItem('gk-kp-request')
        if (raw) { sessionStorage.removeItem('gk-kp-request'); req = JSON.parse(raw) }
      } catch { req = null }
      if (!req || cancelled || !req.courseId || !req.knowledgePoint) return
      setStartError('')
      setStarting(true)
      try {
        const cname = (await db.courses.get(req.courseId))?.name
        const { round: r, poolSize } = await startKnowledgePointRound(req.courseId, req.knowledgePoint, (q) => classifyByCourse(q, cname) ?? inferKnowledgePoint(q))
        if (cancelled) return
        if (r.questionIds.length === 0) { setStartError(`「${req.knowledgePoint}」下暂时没有题目。`); return }
        setCourseId(req.courseId)
        onCourseChange?.(req.courseId)
        setMode('normal')
        setRound(r)
        setIdx(0)
        setNotice(`专项刷题 · 知识点「${req.knowledgePoint}」· 共 ${poolSize} 题，最多抽 ${ROUND_SIZE} 道`)
      } catch (e) {
        if (!cancelled) setStartError(e instanceof Error ? e.message : '开始失败')
      } finally {
        if (!cancelled) setStarting(false)
      }
    }
    void run()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 来自冒险地图关卡：读取 sessionStorage 中的关卡请求，按该关卡的题开一轮（不修改成绩数据）
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      let req: { courseId: string; levelKey: string } | null = null
      try {
        const raw = sessionStorage.getItem('gk-adv-level')
        if (raw) { sessionStorage.removeItem('gk-adv-level'); req = JSON.parse(raw) }
      } catch { req = null }
      if (!req || cancelled) return
      setStartError('')
      setStarting(true)
      try {
        const ids = await levelQuestions(req.courseId, req.levelKey)
        if (!ids.length) { setStartError('这个关卡暂时没有可用的题目。'); return }
        // 优先未答对的题
        const history = await db.answerHistory.where('courseId').equals(req.courseId).toArray()
        const correct = new Set(history.filter((a) => !a.pending && a.isCorrect).map((a) => a.questionId))
        const shuffled = shuffle(ids)
        const ordered = [...shuffled.filter((id) => !correct.has(id)), ...shuffled.filter((id) => correct.has(id))]
        const now = Date.now()
        const round: Round = { id: `round_${now.toString(36)}`, courseId: req.courseId, mode: 'normal', questionIds: ordered.slice(0, ROUND_SIZE), status: 'in_progress', startedAt: now }
        await db.rounds.add(round)
        setCourseId(req.courseId)
        onCourseChange?.(req.courseId)
        setMode('normal')
        setRound(round)
        setIdx(0)
        setNotice(`冒险关卡「${req.levelKey.replace('kp:', '').replace('wrong', '错题挑战').replace('hard', '困难关').replace('final', '最终挑战')}」· 共 ${ids.length} 题，本轮 ${round.questionIds.length} 道（未答对的优先）`)
      } catch (e) {
        setStartError(e instanceof Error ? e.message : '开始失败')
      } finally {
        setStarting(false)
      }
    }
    void run()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 来自全局搜索的「答这道题」：直接为本道题开一轮（同样写答题历史与错题本）
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      let req: { courseId: string; questionId: string } | null = null
      try {
        const raw = sessionStorage.getItem('gk-single-question')
        if (raw) { sessionStorage.removeItem('gk-single-question'); req = JSON.parse(raw) }
      } catch { req = null }
      if (!req || cancelled) return
      setStartError('')
      setStarting(true)
      try {
        const now = Date.now()
        const round: Round = { id: `round_${now.toString(36)}`, courseId: req.courseId, mode: 'normal', questionIds: [req.questionId], status: 'in_progress', startedAt: now }
        await db.rounds.add(round)
        setCourseId(req.courseId)
        onCourseChange?.(req.courseId)
        setMode('normal')
        setRound(round)
        setIdx(0)
        setNotice('来自题目搜索：单题练习（作答同样计入答题历史与错题本）')
      } catch (e) {
        setStartError(e instanceof Error ? e.message : '开始失败')
      } finally {
        setStarting(false)
      }
    }
    void run()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (round) {
    return (
      <RoundView
        round={round}
        idx={idx}
        setIdx={setIdx}
        notice={notice}
        initialStudy={studyStart}
        notify={notify}
        onExit={() => {
          // v1.6.0：退出不再结束轮次，进度保留着（下次进来接着刷）
          setRound(null)
          setStudyStart(false)
          setNotice('')
          back('learn/practice')
        }}
        onRestart={async () => {
          await finishRound(round.id)
          setRound(null)
          await begin(mode, courseId, { restart: true })
        }}
      />
    )
  }
  // ---------- 选科目（v1.4.2 指定科目顺序刷题；v1.6.0 课程标星 + 全部题 + 进度统计 + 背题模式） ----------
  const startWith = (cid: string, m: 'normal' | 'wrong' = 'normal') => {
    setCourseId(cid)
    onCourseChange?.(cid)
    void begin(m, cid)
  }
  /** 继续上次：优先找有进行中轮次的课（按 startedAt 新的排前面不需要，取第一个即可） */
  const resumeList = (() => {
    const out: { cid: string; name: string; mode: 'normal' | 'wrong'; answered: number; total: number; idx: number }[] = []
    for (const c of sortedCourses) {
      for (const m of ['normal', 'wrong'] as const) {
        const r = resumeInfo[c.id + ':' + m]
        if (r) out.push({ cid: c.id, name: c.name, mode: m, ...r })
      }
    }
    return out
  })()
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>开始刷题</h1>
          <p className="subtitle">选一门科目，按题库顺序一次刷完这门课全部题（中途退出自动保留进度）</p>
        </div>
      </div>

      {resumeList.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="section-title" style={{ margin: '0 0 6px' }}><span>继续上次</span></div>
          <div className="list">
            {resumeList.slice(0, 4).map((r) => (
              <button
                key={r.cid + r.mode}
                className="list-row"
                onClick={() => { setCourseId(r.cid); onCourseChange?.(r.cid); void begin(r.mode, r.cid) }}
              >
                <span className="icon-badge orange"><Play size={15} /></span>
                <div className="grow">
                  <div className="title">{r.name} · {r.mode === 'wrong' ? '错题复习' : '顺序刷题'}</div>
                  <div className="sub">已答 {r.answered} / {r.total} · 从第 {r.idx} 题继续</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="section-title" style={{ margin: '0 0 6px' }}><span>点一下科目，直接从这门课开始</span></div>
        <p className="permission-hint" style={{ marginBottom: 10 }}>只出这一门科目的题，不会混入其它科目。一门课<b>一次刷完全部题</b>（先出没做过的）；中途退出再进来会接着上次的题继续。点 ★ 可以标重点课程。</p>
        <div className="subj-grid">
          {sortedCourses.map((c) => {
            const n = counts.total.get(c.id) ?? 0
            const pg = progress.get(c.id)
            const rs = resumeInfo[c.id + ':normal']
            return (
              <div key={c.id} className={`subj-card ${courseId === c.id ? 'active' : ''} ${n === 0 ? 'empty' : ''}`}>
                <button
                  type="button"
                  className="subj-star"
                  aria-label={c.starred ? `取消 ${c.name} 重点标星` : `把 ${c.name} 标为重点工作`}
                  aria-pressed={!!c.starred}
                  title={c.starred ? '重点课程（点击取消）' : '标为重点课程'}
                  onClick={async (e) => { e.stopPropagation(); const u = await toggleCourseStar(c.id); if (u.starred) notify(`「${c.name}」已标为重点课程`); else notify(`已取消「${c.name}」的标星`) }}
                >{c.starred ? '★' : '☆'}</button>
                <button
                  type="button"
                  disabled={starting || n === 0}
                  onClick={() => startWith(c.id)}
                  title={n === 0 ? '这门课还没有题目' : `从「${c.name}」开始顺序刷题`}
                  style={{ width: '100%', textAlign: 'left', background: 'transparent', border: 'none', padding: 0, color: 'inherit', font: 'inherit', display: 'flex', flexDirection: 'column', gap: 3 }}
                >
                  <span className="subj-name">{c.starred ? '★ ' : ''}{c.name}</span>
                  <span className="subj-meta">{n === 0 ? '暂无题目' : `${n} 题`}{pg && pg.done > 0 ? ` · 已答 ${pg.done}` : ''}{pg && pg.rate !== null ? ` · 正确率 ${pg.rate}%` : ''}{rs ? ` · 进行中 ${rs.answered}/${rs.total}` : ''}{counts.wrongPending.get(c.id) ? ` · 错题 ${counts.wrongPending.get(c.id)}` : ''}</span>
                </button>
              </div>
            )
          })}
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <label htmlFor="pick-course" style={{ fontWeight: 600, fontSize: 15 }}>或者在下拉里选科目</label>
        <select
          id="pick-course"
          className="input"
          value={courseId ?? ''}
          onChange={(e) => {
            const v = e.target.value || null
            setCourseId(v)
            if (v) onCourseChange?.(v)
            setStartError('')
          }}
        >
          <option value="">请选择科目</option>
          {sortedCourses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.starred ? '★ ' : ''}{c.name}（{counts.total.get(c.id) ?? 0} 题）
            </option>
          ))}
        </select>
        {course && (
          <p className="permission-hint">
            「{course.name}」共 {counts.total.get(course.id) ?? 0} 道题，一次刷完全部。按题库顺序出题：先出这门课还没做过的题，没做过的出完再按顺序出做过的题。{(() => { const pg = progress.get(course.id); return pg ? ` 已完成 ${pg.done} / ${pg.total}${pg.rate !== null ? `，正确率 ${pg.rate}%` : ''}。` : '' })()}
          </p>
        )}
        <div className="sheet-actions" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={!courseId || starting} onClick={() => begin('normal')}>
            <Play size={17} /> {starting ? '准备中…' : '开始刷题'}
          </button>
          <button
            className="btn btn-secondary"
            disabled={!courseId || starting}
            onClick={() => begin('normal', null, { study: true })}
            title="进入后直接看题目和答案，快速浏览"
          >
            <BookOpen size={17} /> 背题模式
          </button>
          <button
            className="btn btn-secondary"
            disabled={!courseId || starting || (counts.wrongPending.get(courseId) ?? 0) === 0}
            onClick={() => begin('wrong')}
          >
            <Flag size={17} /> 刷本课错题（{courseId ? counts.wrongPending.get(courseId) ?? 0 : 0}）
          </button>
          {onStartExam && (
            <button className="btn btn-secondary" disabled={!courseId} onClick={() => onStartExam(courseId)}>
              <ListChecks size={17} /> 本课模拟考试
            </button>
          )}
        </div>
      </div>

      {startError && (
        <div className="form-error mt-12" role="alert">
          {startError}
        </div>
      )}

      {(courses ?? []).length === 0 && (
        <div className="card mt-12">
          <div className="center muted" style={{ padding: '8px 0' }}>还没有课程。先到「我的课程」添加一门课程，再回来刷题。</div>
        </div>
      )}
    </div>
  )
}

/** 刷题界面：题目、选项、提交、结果反馈、上下题、结束本轮 */
function RoundView({
  round,
  idx,
  setIdx,
  notice,
  onExit,
  onRestart,
  initialStudy = false,
  notify = () => {},
}: {
  round: Round
  idx: number
  setIdx: (n: number) => void
  notice: string
  onExit: () => void
  onRestart: () => void
  initialStudy?: boolean
  notify?: (m: string) => void
}) {
  const total = round.questionIds.length
  const qid = round.questionIds[idx]
  const question = useLiveQuery(() => db.questions.get(qid), [qid])
  const answered = useLiveQuery(
    () => db.answerHistory.where('roundId').equals(round.id).toArray(),
    [round.id],
    [],
  )
  const [selected, setSelected] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<JudgeResult | null>(null)
  const [error, setError] = useState('')
  const [aiText, setAiText] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState('')
  /** 暂停状态：暂停时隐藏题目并保留已选答案，继续后恢复（不丢答案） */
  const [paused, setPaused] = useState(false)
  const [fbOpen, setFbOpen] = useState(false)
  /** v1.4.3：选完答案自动提交并跳下一题（默认开，可在设置里关） */
  const [autoNextPref] = useState<boolean>(() => loadPrefs().autoNext)
  /** 记录「这道题刚作答完」，用于触发自动跳到下一题（只对本次作答生效） */
  const advancePending = useRef(false)
  /** 防止同样的选项因重复渲染反复触发自动提交 */
  const autoSubmittedFor = useRef('')
  /** v1.4.3：每次作答完成 +1，触发「自动跳到下一题」的 effect（用 state 保证一定触发重渲染） */
  const [advanceTick, setAdvanceTick] = useState(0)
  /** v1.6.0：背题模式（直接显示题目和答案，不判分） */
  const [study, setStudy] = useState(!!initialStudy)
  /** v1.6.0：答题卡（网格显示每题状态，点格子跳题；可只看没做的） */
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetOnlyUndone, setSheetOnlyUndone] = useState(false)
  /** v1.6.0：收藏本题 */
  const [favQ, setFavQ] = useState(false)
  /** 题目区字号（设置页可调）由 --q-font-scale 控制，这里保留一个快捷缩放按钮 */
  const cycleFont = () => {
    const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--q-font-scale')) || 1
    const next = cur >= 1.3 ? 0.95 : Math.min(1.35, +(cur + 0.15).toFixed(2))
    document.documentElement.style.setProperty('--q-font-scale', String(next))
  }
  /** 简答/填空：已输入的文字作答 */
  const [typed, setTyped] = useState('')
  /** 简答/填空：已提交作答，正对照参考答案自评 */
  const [grading, setGrading] = useState<'correct' | 'wrong' | null>(null)
  const startedAt = useRef(round.startedAt)

  useEffect(() => {
    setAiText('')
    setAiError('')
    setAiLoading(false)
    setGrading(null)
    setTyped('')
  }, [qid])

  const askAi = async () => {
    if (aiLoading) return
    setAiError('')
    setAiLoading(true)
    try {
      const text = await explainQuestion({
        content: q.content,
        type: QUESTION_TYPE_LABELS[q.type],
        options: q.options ?? [],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        userAnswer: selected.join(''),
        isCorrect: result === null ? null : result === 'correct',
      })
      setAiText(text)
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'AI 请求失败')
    } finally {
      setAiLoading(false)
    }
  }

  const histMap = useMemo(() => {
    const m = new Map<string, (typeof answered)[number]>()
    for (const a of answered ?? []) m.set(a.questionId, a)
    return m
  }, [answered])
  const mine = histMap.get(qid)

  useEffect(() => {
    const prev = histMap.get(qid)
    if (prev) {
      setSelected(prev.userAnswer.split(''))
      setTyped(prev.userAnswer)
      setResult(prev.pending ? 'pending' : prev.isCorrect ? 'correct' : 'wrong')
      setGrading(null)
    } else {
      setSelected([])
      setTyped('')
      setResult(null)
      setGrading(null)
    }
    setError('')
  }, [qid, histMap])

  useEffect(() => {
    let cancelled = false
    void listFavorites().then((fs) => { if (!cancelled) setFavQ(fs.some((f) => f.kind === 'question' && f.refId === qid)) })
    return () => { cancelled = true }
  }, [qid])

  // v1.4.3：单选/判断题，点选项即自动提交（多选仍要点「提交答案」，简答/填空仍走自评）
  useEffect(() => {
    if (!question) return
    if (study) return
    if (autoNextPref === false) return
    if (result !== null || submitting || grading !== null) return
    const qt = question.type
    if (qt === 'multiple' || qt === 'short' || qt === 'fill') return
    if (selected.length !== 1) return
    if (autoSubmittedFor.current === qid) return
    autoSubmittedFor.current = qid
    void submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, result, submitting, grading, autoNextPref, qid, question])

  // v1.4.3：刚作答完的题 → 短暂展示结果后自动跳到下一题（最后一题/未开启/暂停时不跳）
  useEffect(() => {
    if (study || !advanceTick || autoNextPref === false) return
    if (paused || grading !== null) return
    if (idx >= total - 1) { advancePending.current = false; return }
    const t = window.setTimeout(() => {
      advancePending.current = false
      setIdx(idx + 1)
    }, 800)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advanceTick])

  if (!question) {
    return (
      <div className="page">
        <div className="card muted center">题目加载中…</div>
      </div>
    )
  }

  const q: Question = question
  const doneCount = histMap.size
  const correctCount = (answered ?? []).filter((a) => !a.pending && a.isCorrect).length
  const finished = doneCount >= total

  const toggle = (letter: string) => {
    if (result !== null) return
    if (q.type === 'multiple') {
      setSelected((cur) => (cur.includes(letter) ? cur.filter((x) => x !== letter) : [...cur, letter].sort()))
    } else {
      setSelected([letter])
    }
  }

  const isTextType = q.type === 'short' || q.type === 'fill'

  const submit = async () => {
    if (isTextType) {
      // 简答/填空：直接记录作答；若题目有参考答案且未标待核实，进入自评环节
      if (!typed.trim()) {
        setError('请先写下你的答案')
        return
      }
      if (submitting) return
      setSubmitting(true)
      setError('')
      try {
        if (q.verificationStatus !== 'unverified' && q.correctAnswer.trim()) {
          setGrading('wrong') // 先占位，等待用户选择；未选择前不落判分记录
          setResult(null)
        } else {
          const r = await submitAnswer({ roundId: round.id, courseId: round.courseId, questionId: q.id, userAnswer: typed.trim() })
          advancePending.current = true
          setResult(r.result)
          setAdvanceTick((n) => n + 1)
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '提交失败')
      } finally {
        setSubmitting(false)
      }
      return
    }
    if (selected.length === 0) {
      setError(q.type === 'judge' ? '请选择对或错' : '请先选择答案')
      return
    }
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      const userAnswer = selected.join('')
      const r = await submitAnswer({ roundId: round.id, courseId: round.courseId, questionId: q.id, userAnswer })
      advancePending.current = true
      setResult(r.result)
      setAdvanceTick((n) => n + 1)
      if (loadPrefs().sounds) playTone(r.result === 'correct' ? 'correct' : r.result === 'wrong' ? 'wrong' : 'reward')
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  /** 简答/填空自评：按用户选择的「答对了/答错了」落判定并写入记录 */
  const gradeSelf = async (grade: 'correct' | 'wrong') => {
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      const r = await submitAnswer({ roundId: round.id, courseId: round.courseId, questionId: q.id, userAnswer: typed.trim(), selfGrade: grade })
      setGrading(null)
      advancePending.current = true
      setResult(r.result)
      setAdvanceTick((n) => n + 1)
      if (loadPrefs().sounds) playTone(r.result === 'correct' ? 'correct' : 'wrong')
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  const optionList: { key: string; label: string; text: string }[] =
    q.type === 'judge'
      ? [
          { key: '对', label: '对', text: '正确' },
          { key: '错', label: '错', text: '错误' },
        ]
      : (q.options ?? []).map((opt, i) => {
          const letter = String.fromCharCode(65 + i)
          return { key: letter, label: letter, text: opt }
        })

  const correctKeys = q.type === 'judge' ? [q.correctAnswer] : (q.correctAnswer.match(/[A-H]/g) ?? [])
  const pending = q.verificationStatus === 'unverified' || !q.correctAnswer.trim() || q.qualityStatus === 'pending-verify'

  /** v1.6.0：答题卡格子状态 */
  const sheetState = (id: string): 'undone' | 'correct' | 'wrong' | 'pending' => {
    const a = histMap.get(id)
    if (!a) return 'undone'
    if (a.pending) return 'pending'
    return a.isCorrect ? 'correct' : 'wrong'
  }
  const undoneIds = round.questionIds.filter((id) => !histMap.has(id))
  /** v1.6.0：跳题 */
  const jumpTo = (n: number) => { setIdx(n); setPaused(false) }
  const toggleFavoriteQ = async () => {
    const on = await toggleFavorite({ kind: 'question', refId: q.id, title: q.content.slice(0, 40), meta: { courseId: q.courseId } })
    setFavQ(on)
    notify(on ? '已收藏这道题（我的 → 收藏里可看）' : '已取消收藏这道题')
  }

  return (
    <div className="page">
      {/* 顶部：进度 + 计时 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <button className="back-btn" onClick={onExit}>
          <ChevronLeft size={20} /> 结束本轮（保留进度）
        </button>
        <div className="chip">
          <ListChecks size={14} /> 第 {idx + 1} / {total} 题
        </div>
        <RoundTimer startedAt={startedAt.current} />
      </div>
      <div className="q-toolbar">
        <button className="btn btn-secondary btn-sm" onClick={cycleFont} title="切换题目字号">A± 字号</button>
        <button className="btn btn-secondary btn-sm" onClick={() => setSheetOpen(true)} title="查看答题卡">答题卡 {doneCount}/{total}</button>
        <button className={`btn btn-sm ${study ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setStudy((v) => !v); setPaused(false) }} title="背题模式：直接看题目和答案">{study ? '背题中' : '背题模式'}</button>
        {paused ? (
          <button className="btn btn-primary btn-sm" onClick={() => setPaused(false)}>继续答题</button>
        ) : (
          <button className="btn btn-secondary btn-sm" onClick={() => setPaused(true)} disabled={result !== null || grading !== null}>暂停一下</button>
        )}
      </div>
      {paused && (
        <div className="card q-paused" role="status">
          <div style={{ fontSize: 30 }}>⏸️</div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>已暂停</div>
          <p className="permission-hint">已选答案和已输入的内容都保留着，点「继续答题」接着做。</p>
          <button className="btn btn-primary btn-sm" onClick={() => setPaused(false)}>继续答题</button>
        </div>
      )}
      <div className="progress" aria-label={`已完成 ${doneCount} / ${total}`}>
        <div className="progress-bar" style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }} />
      </div>
      {notice && <p className="permission-hint" style={{ marginTop: 6 }}>{notice}</p>}

      <div className="sheet-sub" style={{ margin: '10px 2px 0', fontSize: 15, fontWeight: 700, color: 'var(--text)', letterSpacing: 0 }}>
        {round.mode === 'wrong' ? '错题模式' : '顺序刷题'} · 已答 {doneCount} · 正确 {correctCount}
        {autoNextPref && <span style={{ fontWeight: 400, color: 'var(--text-tertiary)', marginLeft: 8 }}>选完自动下一题</span>}
      </div>

      <div className="q-card" style={{ marginTop: 12, display: paused ? 'none' : undefined }}>
        <div className="q-head">
          <span className="chip blue">{QUESTION_TYPE_LABELS[q.type]}</span>
          <button type="button" className={`chip ${favQ ? 'orange' : ''}`} onClick={() => void toggleFavoriteQ()} aria-pressed={favQ} title={favQ ? '取消收藏这道题' : '收藏这道题'}>
            {favQ ? '★ 已收藏' : '☆ 收藏题目'}
          </button>
          {study && <span className="chip green">背题模式</span>}
          {pending && <span className="chip orange"><AlertTriangle size={12} /> 答案待核实</span>}
          {mine && result !== null && (
            <span className={`chip ${result === 'correct' ? 'green' : result === 'wrong' ? 'red' : 'orange'}`}>
              {result === 'correct' ? '已答对' : result === 'wrong' ? '已答错' : '已作答（不判分）'}
            </span>
          )}
        </div>
        {q.qualityStatus && q.qualityStatus !== 'normal' && q.qualityStatus !== 'manual-ok' && (
          <div className="q-quality-note" role="note">
            <AlertTriangle size={15} />
            <span>
              <b>{QUALITY_LABELS[q.qualityStatus]}：</b>
              {q.qualityStatus === 'pending-verify'
                ? '这道题的答案暂未核实，作答不计入正确率，也不会自动判分。'
                : q.qualityStatus === 'options-abnormal'
                  ? '这道题的选项内容可能异常（内容缺失或重复），请到题库质量管理里查看修复建议。'
                  : q.qualityStatus === 'stem-abnormal'
                    ? '这道题的题干可能异常，请到题库质量管理里查看修复建议。'
                    : q.qualityStatus === 'answer-abnormal'
                      ? '这道题的标准答案可能异常，作答结果仅供参考。'
                      : '这道题曾被用户反馈或检测到问题，请留意。'}
            </span>
          </div>
        )}
        <h2 className="q-content">{q.content}</h2>

        {isTextType ? (
          <div className="text-answer">
            <textarea
              className="textarea"
              rows={3}
              placeholder={q.type === 'fill' ? '在此填写答案' : '在此写下你的答案（可先自己作答，再对照参考答案）'}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={result !== null || grading !== null}
              aria-label="你的答案"
            />
            <div className="permission-hint">
              简答题 / 填空题按你的参考要点人工对照参考答案自评，系统不自动判分。
            </div>
          </div>
        ) : (
          <div className="q-options" role={q.type === 'multiple' ? 'group' : 'radiogroup'} aria-label="选项">
            {optionList.map((o) => {
              const isSel = selected.includes(o.key)
              const isRight = (result !== null || study) && correctKeys.includes(o.key)
              const isWrongSel = result === 'wrong' && isSel && !correctKeys.includes(o.key)
              const cls = ['option', isSel && !study ? 'selected' : '', isRight ? 'right' : '', isWrongSel ? 'wrong' : ''].join(' ').trim()
              return (
                <button
                  key={o.key}
                  type="button"
                  className={cls}
                  onClick={() => toggle(o.key)}
                  disabled={result !== null || study}
                  aria-pressed={isSel}
                >
                  <span className="opt-mark">{o.label}</span>
                  <span className="opt-text">{o.text}</span>
                  {isRight && <CheckCircle2 size={19} className="opt-icon right" />}
                  {isWrongSel && <XCircle size={19} className="opt-icon wrong" />}
                </button>
              )
            })}
          </div>
        )}

        {q.type === 'multiple' && result === null && (
          <p className="permission-hint">多选题：可选择多个选项，选全且不选错才算答对。</p>
        )}

        <div className="q-fb-row">
          <button type="button" className="q-fb-btn" onClick={() => setFbOpen(true)} aria-label="反馈题目问题">题目有问题？</button>
        </div>
        {fbOpen && <FeedbackSheet question={q} onClose={() => setFbOpen(false)} />}

        {error && <div className="form-error" style={{ marginTop: 10 }} role="alert">{error}</div>}

        {study ? (
          <div className="result-box correct" role="status" style={{ borderLeft: '4px solid var(--blue)' }}>
            <div className="result-title"><BookOpen size={20} /> 背题模式 · 直接看答案</div>
            <div className="result-line">正确答案：<b>{isTextType ? (q.correctAnswer || '（暂无参考答案）') : q.type === 'judge' ? q.correctAnswer : formatAnswer(q.type, q.correctAnswer, q.options)}</b></div>
            {q.explanation && <div className="result-exp"><span className="result-exp-label">解析</span>{q.explanation}</div>}
            <p className="permission-hint" style={{ marginTop: 8 }}>背题模式只浏览、不判分、不计入答题记录。点「下一题」继续看。</p>
          </div>
        ) : grading !== null ? (
          <div className="result-box pending" role="status">
            <div className="result-title"><AlertTriangle size={20} /> 对照参考答案，自评这道题</div>
            <div className="result-exp" style={{ whiteSpace: 'pre-wrap' }}>
              <span className="result-exp-label">你的答案</span>
              {typed}
            </div>
            <div className="result-exp" style={{ whiteSpace: 'pre-wrap' }}>
              <span className="result-exp-label">参考答案</span>
              {q.correctAnswer}
            </div>
            <div className="sheet-actions" style={{ marginTop: 12 }}>
              <button className="btn btn-danger" onClick={() => gradeSelf('wrong')} disabled={submitting}>
                <XCircle size={16} /> 答错了
              </button>
              <button className="btn btn-primary" onClick={() => gradeSelf('correct')} disabled={submitting}>
                <CheckCircle2 size={16} /> 答对了
              </button>
            </div>
            <p className="permission-hint" style={{ marginTop: 8 }}>自评结果会计入正确率，答错会自动进错题本。</p>
          </div>
        ) : result === null ? (
          study ? null : (
          <button className="btn btn-primary btn-block" style={{ marginTop: 14 }} onClick={submit} disabled={(isTextType ? !typed.trim() : selected.length === 0) || submitting}>
            {submitting ? '提交中…' : '提交答案'}
          </button>
          )
        ) : (
          <div className={`result-box ${result === 'correct' ? 'correct' : result === 'wrong' ? 'wrong' : 'pending'}`} role="status">
            <div className="result-title">
              {result === 'correct' ? <><CheckCircle2 size={20} /> 回答正确</> : result === 'wrong' ? <><XCircle size={20} /> 回答错误</> : <><AlertTriangle size={20} /> 已作答，答案待核实（不判分）</>}
            </div>
            <div className="result-line">
              {isTextType ? '参考答案：' : '正确答案：'}<b>{isTextType ? (q.correctAnswer || '（暂无参考答案）') : q.type === 'judge' ? q.correctAnswer : formatAnswer(q.type, q.correctAnswer, q.options)}</b>
            </div>
            {q.explanation && (
              <div className="result-exp">
                <span className="result-exp-label">解析</span>
                {q.explanation}
              </div>
            )}
          </div>
        )}

        {result !== null && (
          <div className="ai-block">
            <button className="btn btn-secondary btn-block" onClick={askAi} disabled={aiLoading}>
              {aiLoading ? 'AI 正在思考…' : aiText ? '重新让 AI 讲解' : '让 AI 讲解这道题'}
            </button>
            {aiError && <div className="form-error" style={{ marginTop: 8 }} role="alert">{aiError}</div>}
            {aiText && (
              <div className="ai-answer" role="status">
                <span className="ai-badge">AI 讲解</span>
                <div className="ai-answer-text">{aiText}</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 翻页 */}
      <div className="nav-row" style={{ display: paused ? 'none' : undefined }}>
        <button className="btn btn-secondary" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>
          <ChevronLeft size={18} /> 上一题
        </button>
        {idx < total - 1 ? (
          <button className="btn btn-primary" onClick={() => setIdx(idx + 1)}>
            下一题 <ChevronRight size={18} />
          </button>
        ) : (
          <button className="btn btn-primary" disabled={!finished && !mine} onClick={() => setIdx(total - 1)}>
            {doneCount < total ? '还有 ' + (total - doneCount) + ' 题未答' : '已是最后一题'}
          </button>
        )}
      </div>

      {finished && <RoundSummary round={round} onRestart={onRestart} onExit={onExit} />}

      {sheetOpen && (
        <div className="overlay" role="dialog" aria-label="答题卡" onClick={() => setSheetOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520, margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div className="section-title" style={{ margin: 0 }}>答题卡 · 已答 {doneCount}/{total}</div>
              <button type="button" className="icon-btn" onClick={() => setSheetOpen(false)} aria-label="关闭答题卡">✕</button>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13 }}>
                <input type="checkbox" checked={sheetOnlyUndone} onChange={(e) => setSheetOnlyUndone(e.target.checked)} /> 只看没做的
              </label>
              <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>绿色=对 · 红色=错 · 橙色=待核实 · 灰色=没做</span>
            </div>
            <div className="answer-sheet-grid">
              {(sheetOnlyUndone ? undoneIds : round.questionIds).map((id) => {
                const i = round.questionIds.indexOf(id)
                const st = sheetState(id)
                return (
                  <button
                    key={id}
                    type="button"
                    className={`as-cell ${st} ${i === idx ? 'current' : ''}`}
                    onClick={() => { jumpTo(i); setSheetOpen(false) }}
                    title={`第 ${i + 1} 题`}
                  >{i + 1}</button>
                )
              })}
              {(sheetOnlyUndone ? undoneIds : round.questionIds).length === 0 && (
                <div className="permission-hint">{sheetOnlyUndone ? '没有没做的题了' : '还没有题目'}</div>
              )}
            </div>
            <div className="sheet-actions" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheetOpen(false)}>关闭</button>
              {sheetOnlyUndone && undoneIds.length > 0 && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => { jumpTo(round.questionIds.indexOf(undoneIds[0])); setSheetOpen(false) }}>跳到第一道没做的</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function formatAnswer(type: string, ans: string, options: string[]): string {
  if (type === 'judge') return ans
  const letters = ans.match(/[A-H]/g) ?? []
  if (!letters.length) return ans
  return letters
    .map((L) => {
      const i = L.charCodeAt(0) - 65
      return options[i] !== undefined ? `${L}. ${options[i]}` : L
    })
    .join('；')
}

function RoundTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="chip" style={{ fontVariantNumeric: 'tabular-nums' }}>用时 {fmtTime(now - startedAt)}</span>
}

function RoundSummary({ round, onRestart, onExit }: { round: Round; onRestart: () => void; onExit: () => void }) {
  const all = useLiveQuery(() => db.answerHistory.where('roundId').equals(round.id).toArray(), [round.id], [])
  const list = all ?? []
  const total = round.questionIds.length
  const answeredCount = list.length
  const pendingCount = list.filter((a) => a.pending).length
  const judged = list.filter((a) => !a.pending)
  const correct = judged.filter((a) => a.isCorrect).length
  const wrong = judged.filter((a) => !a.isCorrect).length
  const rate = judged.length ? Math.round((correct / judged.length) * 100) : 0
  const elapsed = Math.max(0, Date.now() - round.startedAt)

  return (
    <div className="card summary-card" id="round-summary">
      <div className="section-title" style={{ margin: '0 0 10px' }}>本轮结果</div>
      <div className="summary-grid">
        <div><div className="v">{total}</div><div className="l">总题数</div></div>
        <div><div className="v">{answeredCount}</div><div className="l">已作答</div></div>
        <div><div className="v" style={{ color: 'var(--green)' }}>{correct}</div><div className="l">答对</div></div>
        <div><div className="v" style={{ color: 'var(--red)' }}>{wrong}</div><div className="l">答错</div></div>
        <div><div className="v">{rate}%</div><div className="l">正确率</div></div>
        <div><div className="v">{fmtTime(elapsed)}</div><div className="l">用时</div></div>
      </div>
      {pendingCount > 0 && (
        <p className="permission-hint">其中 {pendingCount} 题答案待核实，未参与判分。</p>
      )}
      <div className="sheet-actions" style={{ marginTop: 14 }}>
        <button className="btn btn-secondary" onClick={onExit}>退出本轮</button>
        <button className="btn btn-primary" onClick={onRestart}>
          <RotateCcw size={16} /> 下一轮
        </button>
      </div>
    </div>
  )
}
