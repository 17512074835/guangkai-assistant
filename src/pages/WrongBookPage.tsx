import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookX, Flag, ChevronDown, ChevronUp, CheckCircle2, AlertTriangle, RotateCcw, Star, History } from 'lucide-react'
import { db, submitAnswer, toggleWrongStar, reopenWrongQuestion, getQuestionAnswerHistory } from '../db'
import { QUESTION_TYPE_LABELS, WRONG_MASTERED_STREAK, type AnswerHistory, type Question, type WrongQuestion } from '../db/types'
import type { Tab } from '../App'
import { useUIState } from '../lib/router'

/** 错题专项复习：每科独立；可按错误次数/最近更新排序，只刷收藏，随机抽 50 道未掌握错题（不足全部），可重测已掌握。 */
export function WrongBookPage({ go }: { go: (tab: Tab, courseId?: string | null) => void }) {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const [courseId, setCourseId] = useUIState<string | null>('wrong:courseId', null)
  const [expanded, setExpanded] = useUIState<string | null>('wrong:expanded', null)
  const [sortBy, setSortBy] = useUIState<'errors' | 'recent' | 'unmastered'>('wrong:sortBy', 'errors')
  const [starOnly, setStarOnly] = useUIState<boolean>('wrong:starOnly', false)
  const [showMastered, setShowMastered] = useUIState<boolean>('wrong:showMastered', true)
  const [searched, setSearched] = useUIState<string>('wrong:searched', '')

  const qMap = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions])

  const perCourse = useMemo(() => {
    const m = new Map<string, { total: number; pending: number; starred: number; mastered: number }>()
    for (const w of wrongs ?? []) {
      const cur = m.get(w.courseId) ?? { total: 0, pending: 0, starred: 0, mastered: 0 }
      cur.total += 1
      if (!w.mastered) cur.pending += 1
      else cur.mastered += 1
      if (w.starred) cur.starred += 1
      m.set(w.courseId, cur)
    }
    return m
  }, [wrongs])

  const list = useMemo(() => {
    let arr = (wrongs ?? []).filter((w) => (courseId ? w.courseId === courseId : false))
    if (starOnly) arr = arr.filter((w) => w.starred)
    if (!showMastered) arr = arr.filter((w) => !w.mastered)
    if (searched.trim()) {
      const k = searched.trim().toLowerCase()
      arr = arr.filter((w) => (qMap.get(w.questionId)?.content ?? '').toLowerCase().includes(k))
    }
    arr = [...arr].sort((a, b) => {
      if (sortBy === 'errors') {
        if (a.mastered !== b.mastered) return a.mastered ? 1 : -1
        return b.errorCount - a.errorCount || b.updatedAt - a.updatedAt
      }
      if (sortBy === 'recent') return b.updatedAt - a.updatedAt
      return Number(a.mastered) - Number(b.mastered) || b.errorCount - a.errorCount
    })
    return arr
  }, [wrongs, courseId, sortBy, starOnly, showMastered, searched, qMap])

  const stats = courseId ? perCourse.get(courseId) : undefined

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>错题本</h1>
          <p className="subtitle">每门课程独立的错题，答错自动收录；<b>连续答对 {WRONG_MASTERED_STREAK} 次</b>才算掌握、移出待复习（中途答错重新计数）</p>
        </div>
      </div>

      <div className="card">
        <label htmlFor="wrong-course" style={{ fontWeight: 600, fontSize: 15 }}>选择课程</label>
        <p className="permission-hint" style={{ marginBottom: 8 }}>错题按课程隔离，只显示所选课程的错题</p>
        <select id="wrong-course" className="input" value={courseId ?? ''} onChange={(e) => { setCourseId(e.target.value || null); setExpanded(null) }}>
          <option value="">请选择课程</option>
          {(courses ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}（待复习 {perCourse.get(c.id)?.pending ?? 0} · 已掌握 {perCourse.get(c.id)?.mastered ?? 0}）
            </option>
          ))}
        </select>
        {courseId && (
          <>
            <div className="sheet-actions" style={{ marginTop: 12 }}>
              <button
                className="btn btn-secondary"
                disabled={(perCourse.get(courseId)?.pending ?? 0) === 0}
                onClick={() => go('answer', courseId)}
              >
                <Flag size={16} /> 去刷本课错题
              </button>
            </div>
            <div className="toolbar-row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
              <select className="input" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} aria-label="排序方式" style={{ flex: '1 1 120px' }}>
                <option value="errors">按错误次数（从多到少）</option>
                <option value="recent">按最近更新</option>
                <option value="unmastered">未掌握优先</option>
              </select>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <input type="checkbox" checked={starOnly} onChange={(e) => setStarOnly(e.target.checked)} /> 只看重点
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
                <input type="checkbox" checked={showMastered} onChange={(e) => setShowMastered(e.target.checked)} /> 显示已掌握
              </label>
            </div>
            <input className="input" style={{ marginTop: 8 }} placeholder="搜索错题题干…" value={searched} onChange={(e) => setSearched(e.target.value)} aria-label="搜索错题" />
          </>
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
            <h3>没有符合条件的错题</h3>
            <p>刷题时答错的题目会自动收进来。{starOnly ? '当前只看重点错题，可取消勾选「只看重点」。' : ''}</p>
          </div>
        </div>
      ) : (
        <div className="section-title">
          <span>错题列表 · {list.length} 题{stats?.pending ? `（待复习 ${stats.pending}）` : ''}</span>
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
                    <button
                      type="button"
                      className={`chip ${w.starred ? 'orange' : ''}`}
                      onClick={() => void toggleWrongStar(w.id)}
                      aria-label={w.starred ? '取消重点' : '设为重点'}
                      aria-pressed={!!w.starred}
                      title={w.starred ? '已收藏为重点错题（点击取消）' : '收藏为重点错题'}
                    >
                      <Star size={12} fill={w.starred ? 'currentColor' : 'none'} /> {w.starred ? '重点' : '收藏'}
                    </button>
                    <span className="chip">{QUESTION_TYPE_LABELS[q.type]}</span>
                    <span className={`chip ${w.mastered ? 'green' : 'red'}`}>错误 {w.errorCount} 次</span>
                    {w.mastered
                      ? <span className="chip green"><CheckCircle2 size={12} /> 已掌握</span>
                      : <span className="chip orange">连续答对 {Math.min(w.correctStreak ?? 0, WRONG_MASTERED_STREAK)}/{WRONG_MASTERED_STREAK}</span>}
                    {!w.mastered && (w.correctStreak ?? 0) > 0 && <span className="chip">答错会清零</span>}
                    {q.verificationStatus === 'unverified' && <span className="chip orange"><AlertTriangle size={12} /> 答案待核实</span>}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{q.content}</div>
                  <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      className="link-btn"
                      onClick={() => setExpanded(open ? null : w.id)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      {open ? '收起' : '查看答案、解析、历史与重做'} {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                    {w.mastered && (
                      <button className="link-btn" onClick={() => void reopenWrongQuestion(w.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <RotateCcw size={14} /> 重新测试（标为待复习）
                      </button>
                    )}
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

/** 某道题的历史答题记录 */
function HistoryList({ courseId, questionId }: { courseId: string; questionId: string }) {
  const [rows, setRows] = useState<AnswerHistory[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    getQuestionAnswerHistory(courseId, questionId).then((r) => { if (!cancelled) { setRows(r); setLoading(false) } })
    return () => { cancelled = true }
  }, [courseId, questionId, rows.length])
  if (loading) return <div className="verify-snippet">加载历史…</div>
  if (rows.length === 0) return <div className="verify-snippet">还没有答题记录</div>
  return (
    <div className="verify-sources" style={{ marginTop: 6 }}>
      {rows.slice(0, 20).map((a) => (
        <div key={a.id} className="verify-source">
          <div className="verify-source-head">
            <span className={`chip ${a.pending ? 'orange' : a.isCorrect ? 'green' : 'red'}`}>{a.pending ? '未判分' : a.isCorrect ? '答对' : '答错'}</span>
            <span className="chip">{new Date(a.answeredAt).toLocaleString('zh-CN')}</span>
            {a.examId && <span className="chip blue">模拟考试</span>}
            {a.roundId && !a.examId && <span className="chip">刷题</span>}
          </div>
          <div className="answer-line">我的答案：{a.userAnswer || '（未作答）'}</div>
        </div>
      ))}
      {rows.length > 20 && <div className="verify-snippet">仅显示最近 20 条，共 {rows.length} 条</div>}
    </div>
  )
}

function WrongDetail({ w, q }: { w: WrongQuestion; q: Question }) {
  const [picked, setPicked] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [feedback, setFeedback] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  const isText = q.type === 'short' || q.type === 'fill'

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
    if (busy) return
    if (isText && !typed.trim()) { setFeedback('请先写下你的答案'); return }
    if (!isText && picked.length === 0) { setFeedback('请先选择答案'); return }
    setBusy(true)
    try {
      const r = await submitAnswer({ courseId: w.courseId, questionId: q.id, userAnswer: isText ? typed.trim() : picked.join('') })
      if (pending) setFeedback('已记录作答；该题答案待核实，暂不判分。')
      else if (r.result === 'correct') {
        const cur = await db.wrongQuestions.get(w.id)
        const st = Math.min(cur?.correctStreak ?? 0, WRONG_MASTERED_STREAK)
        setFeedback(cur?.mastered ? `答对了！已连续答对 ${WRONG_MASTERED_STREAK} 次，移出待复习（历史错误记录保留）。` : `答对了，已连续答对 ${st}/${WRONG_MASTERED_STREAK} 次；再连续答对 ${WRONG_MASTERED_STREAK - st} 次就移出待复习。`)
      } else {
        setFeedback('答错了：连续答对已清零，错误次数已累加。')
      }
      setPicked([])
      setTyped('')
    } finally {
      setBusy(false)
    }
  }

  /** 简答/填空：文字作答后人工自评 */
  const gradeText = async (grade: 'correct' | 'wrong') => {
    if (busy || !typed.trim()) return
    setBusy(true)
    try {
      const r = await submitAnswer({ courseId: w.courseId, questionId: q.id, userAnswer: typed.trim(), selfGrade: grade })
      if (r.result === 'correct') {
        const cur = await db.wrongQuestions.get(w.id)
        const st = Math.min(cur?.correctStreak ?? 0, WRONG_MASTERED_STREAK)
        setFeedback(cur?.mastered ? `已自评答对！已连续答对 ${WRONG_MASTERED_STREAK} 次，移出待复习。` : `已自评答对，连续答对 ${st}/${WRONG_MASTERED_STREAK} 次；再连续答对 ${WRONG_MASTERED_STREAK - st} 次就移出待复习。`)
      } else setFeedback('已自评答错：连续答对清零，错误次数已累加。')
      setTyped('')
      setShowHistory(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ marginTop: 10, borderTop: '0.5px solid var(--separator)', paddingTop: 10 }}>
      <div className="answer-line"><b>我的作答：</b>{w.userAnswer || '（未作答）'}</div>
      <div className="answer-line"><b>正确答案：</b>{pending ? '答案待核实' : q.correctAnswer}</div>
      {q.explanation && <div className="answer-line"><b>解析：</b>{q.explanation}</div>}

      <div className="section-title" style={{ margin: '12px 0 6px', fontSize: 12 }}>重新作答</div>
      {isText ? (
        <textarea className="textarea" rows={3} placeholder={q.type === 'fill' ? '在此填写答案' : '在此写下你的答案'} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="重做答案" />
      ) : (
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
      )}
      {feedback && <p className="permission-hint" style={{ color: 'var(--green)' }}>{feedback}</p>}
      <div className="sheet-actions" style={{ marginTop: 8 }}>
        {isText && !pending && (
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => gradeText('wrong')} disabled={!typed.trim() || busy}>答错了</button>
            <button className="btn btn-primary btn-sm" onClick={() => gradeText('correct')} disabled={!typed.trim() || busy}>答对了</button>
          </>
        )}
        {(!isText || pending) && (
          <button className="btn btn-primary btn-sm" onClick={redo} disabled={(isText ? !typed.trim() : picked.length === 0) || busy}>
            <RotateCcw size={14} /> 提交重做答案
          </button>
        )}
      </div>

      <div className="sheet-actions" style={{ marginTop: 8 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => setShowHistory((v) => !v)}>
          <History size={14} /> 这道题的历史答题情况
        </button>
      </div>
      {showHistory && <HistoryList courseId={w.courseId} questionId={q.id} />}
    </div>
  )
}
