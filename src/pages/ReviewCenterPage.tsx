/** 答案审核中心（v1.1）：联网搜题 → 展示搜索结果与 AI 审核 → 用户人工确认才允许写入题库
 *  任何搜索/AI 结果都不会自动写入；批量搜题只保存待审核记录。 */
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ChevronLeft, Search as SearchIcon, ShieldCheck, CheckCircle2, XCircle, RefreshCw, Loader2, ExternalLink,
  History, HelpCircle, Pencil,
} from 'lucide-react'
import { db } from '../db'
import type { Question } from '../db/types'
import { VERIFICATION_LABELS } from '../db/types'
import {
  adoptSuggestion, saveLookup, dismissLookup, markUnverifiable, listPendingReviews, loadQualityStats,
  findSearchCandidates,
} from '../db/quality'
import {
  lookupQuestion,
  type ConfirmOutcome, type LookupOutcome,
} from '../lib/lookup'
import { isSearchConfigured, loadSearchSettings, PROVIDER_LABELS } from '../lib/search'
import { loadAiSettings } from '../lib/ai'
import {
  CONFIDENCE_LABELS as CONF_LABELS, type Confidence, type LookupRecord, type LookupSource, type SearchCandidate,
} from '../db/quality-types'
import { QUALITY_LABELS } from '../db/quality-types'
import type { Tab } from '../App'
import { back, useUIState } from '../lib/router'

void (0 as unknown as ConfirmOutcome)
void (0 as unknown as LookupOutcome)

function fmt(t: number): string { return new Date(t).toLocaleString('zh-CN') }

const CONF_STYLE: Record<Confidence, string> = { high: 'green', medium: 'blue', low: 'orange', conflict: 'red', none: '' }

function kindLabel(k: LookupSource['kind']): string {
  return k === 'official' ? '官方/教材' : k === 'textbook' ? '教材/资料' : k === 'exam' ? '题库/试题' : '其他网页'
}

interface Props {
  go: (tab: Tab, arg?: any) => void
  notify: (m: string) => void
  /** 从质量管理进入时带上的题目 */
  questionId?: string | null
}

/** 单题审核卡：题目、原答案、搜索建议、来源列表、AI 审核、人工操作按钮 */
function ReviewCard({ q, courseName, record, initialRecording, onRefresh, notify, onOpenQuestion }: {
  q: Question; courseName: string; record: LookupRecord | undefined; initialRecording?: boolean
  onRefresh: () => void; notify: (m: string) => void; onOpenQuestion: (id: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showAllSources, setShowAllSources] = useState(false)
  const [editing, setEditing] = useState<{ answer: string; explanation: string } | null>(null)
  const [confirmAnswer, setConfirmAnswer] = useState<string | null>(null)
  const [confirmManual, setConfirmManual] = useState<{ answer: string; explanation: string } | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const history = useLiveQuery(async () => {
    const edits = await db.questionEdits.where('questionId').equals(q.id).toArray()
    return edits.sort((a, b) => b.at - a.at)
  }, [q.id], [])

  const runLookup = async () => {
    if (busy) return
    if (!isSearchConfigured()) { setError('还没有配置联网搜索：请到「我的 → 答案核查设置」选择搜索方式'); return }
    setBusy(true); setError('')
    try {
      const rec = await lookupQuestion(q, { courseName })
      await saveLookup(rec)
      notify(rec.confidence === 'none' ? '搜题完成：没有找到有效答案（未编造）' : `搜题完成：找到建议答案 ${rec.suggestedAnswer}（待你人工确认，题库未改动）`)
      onRefresh()
    } catch (e) { setError(e instanceof Error ? e.message : '搜题失败') } finally { setBusy(false) }
  }

  /** 人工确认采用（唯一写入入口）：必须用户点击 buttons 才调用 */
  const doAdopt = async (answer: string, explanation: string | undefined, reason: string, sourceNote?: string) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await adoptSuggestion({ questionId: q.id, newAnswer: answer, newExplanation: explanation, reason, lookupId: record?.id, sourceNote, confirm: true })
      setConfirmAnswer(null); setConfirmManual(null)
      notify('已确认并写入题库（原答案已保存，可在修改历史里恢复）')
      onRefresh()
    } catch (e) { setError(e instanceof Error ? e.message : '写入失败') } finally { setBusy(false) }
  }

  const dismiss = async () => {
    if (!record) return
    await dismissLookup(record.id)
    notify('已标记为「暂不采用」，题目未改动')
    onRefresh()
  }

  const markUnverifiable = async () => {
    await markUnverifiableSafe(q.id, record?.id)
    notify('已标记为「暂时无法核实」，题目未改动')
    onRefresh()
  }

  const suggestion = record?.suggestedAnswer ?? ''
  const confidence = record?.confidence ?? 'none'
  const differs = !!suggestion && suggestion !== (q.correctAnswer ?? '')
  const opts = (q.options ?? [])
  const suggestionText = suggestion && (q.type === 'single' || q.type === 'multiple') ? `${suggestion}${q.type === 'single' || q.type === 'multiple' ? opts[ suggestion.charCodeAt(0) - 65 ] ? ' · ' + opts[suggestion.charCodeAt(0) - 65] : '' : ''}` : suggestion

  return (
    <div className="card review-card">
      <div className="review-head">
        <div className="chip blue">{courseName}</div>
        <div className={`chip ${CONF_STYLE[confidence]}`}>{record ? CONF_LABELS[confidence] : '尚未搜题'}</div>
        {q.qualityStatus && q.qualityStatus !== 'normal' && <div className="chip orange">{QUALITY_LABELS[q.qualityStatus]}</div>}
        <div className="chip">{VERIFICATION_LABELS[q.verificationStatus]}</div>
      </div>

      <div className="q-preview">
        <div className="q-preview-stem">{q.content}</div>
        {opts.length > 0 && (
          <div className="q-preview-opts">
            {opts.map((o, i) => <div key={i}><b>{String.fromCharCode(65 + i)}.</b> {o || '（空）'}</div>)}
          </div>
        )}
        <div className="answer-line"><b>原答案：</b>{q.correctAnswer || '（暂无答案）'}</div>
        {q.explanation && <div className="answer-line"><b>原解析：</b>{q.explanation}</div>}
      </div>

      {record && (
        <>
          <div className="review-block">
            <div className="review-block-title"><SearchIcon size={15} /> 联网搜索结果</div>
            <div className="review-meta">搜索时间 {fmt(record.at)} · 搜索服务 {PROVIDER_LABELS[record.provider as keyof typeof PROVIDER_LABELS] ?? record.provider} · 搜索词「{record.query}」</div>
            <div className="answer-line"><b>确定性比对结论：</b>{record.summary}</div>
            {record.suggestedAnswer ? (
              <div className="answer-line"><b>搜索到的建议答案：</b><span style={{ fontWeight: 800 }}>{suggestionText}</span> {differs ? <span className="chip orange">与当前答案不同</span> : <span className="chip green">与当前答案一致</span>}</div>
            ) : (
              <div className="answer-line"><b>搜索到的建议答案：</b><span className="muted">（没有找到有效答案，不会编造）</span></div>
            )}
            <div className="review-sources">
              {(showAllSources ? record.sources : record.sources.slice(0, 3)).map((s, i) => (
                <div key={i} className="review-source">
                  <div className="review-source-head">
                    <span className="chip">{kindLabel(s.kind)}</span>
                    <span className="chip">匹配度 {Math.round(s.matchScore * 100)}%</span>
                    {s.answer && <span className={`chip ${s.differs ? 'orange' : 'green'}`}>给出答案：{s.answer}</span>}
                  </div>
                  <div className="verify-title">{s.title}</div>
                  {s.url ? <a className="verify-url" href={s.url} target="_blank" rel="noreferrer noopener">{s.url} <ExternalLink size={11} /></a> : <span className="verify-url">（无链接）</span>}
                  {s.snippet && <div className="verify-snippet">{s.snippet}</div>}
                </div>
              ))}
              {record.sources.length === 0 && <div className="muted" style={{ fontSize: 12.5 }}>没有搜索到相关网页</div>}
              {record.sources.length > 3 && <button className="link-btn" onClick={() => setShowAllSources((v) => !v)}>{showAllSources ? '收起来源' : `查看全部 ${record.sources.length} 条来源`}</button>}
            </div>
          </div>
          <div className="review-block">
            <div className="review-block-title"><ShieldCheck size={15} /> AI 审核（仅分析，不改题库）</div>
            {record.ai.ran ? (
              <>
                <div className="answer-line"><b>AI 置信度：</b>{record.ai.confidence ? CONF_LABELS[record.ai.confidence] : '—'} · 匹配当前题目：{record.ai.matchesQuestion ? '是' : '否'}</div>
                <div className="answer-line"><b>审核理由：</b>{record.ai.reasoning}</div>
                {record.ai.suggestedAnswer && <div className="answer-line"><b>AI 建议答案：</b>{record.ai.suggestedAnswer}{record.ai.suggestedAnswer !== suggestion && '（与确定性结果不同，已取更保守结论）'}</div>}
                {record.ai.suggestedExplanation && <div className="answer-line"><b>AI 建议解析：</b>{record.ai.suggestedExplanation}</div>}
              </>
            ) : (
              <div className="answer-line muted">{record.ai.error ?? 'AI 未运行（未配置 DeepSeek Key 或调用失败），以上为纯搜索结果与确定性比对。'}</div>
            )}
          </div>
        </>
      )}

      {error && <div className="form-error" role="alert">{error}</div>}

      {/* 人工操作按钮 */}
      <div className="review-actions">
        <button className="btn btn-secondary btn-sm" onClick={runLookup} disabled={busy}>
          {busy ? <><Loader2 size={14} className="spin" /> 正在联网搜题…</> : <><RefreshCw size={14} /> {record ? '重新联网搜索' : '联网搜题 + AI 审核'}</>}
        </button>
        {record && suggestion && (
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => setConfirmAnswer(suggestion)}>
            <CheckCircle2 size={14} /> 确认并采用这个答案
          </button>
        )}
        {record && (
          <button className="btn btn-secondary btn-sm" onClick={dismiss} disabled={busy}><XCircle size={14} /> 暂不采用</button>
        )}
        <button className="btn btn-secondary btn-sm" onClick={() => setEditing({ answer: q.correctAnswer ?? '', explanation: q.explanation ?? '' })} disabled={busy}><Pencil size={14} /> 手动编辑答案</button>
        <button className="btn btn-secondary btn-sm" onClick={markUnverifiable} disabled={busy}><HelpCircle size={14} /> 标记无法核实</button>
        <button className="btn btn-secondary btn-sm" onClick={() => setShowHistory((v) => !v)}><History size={14} /> 修改历史 & 恢复（{(history ?? []).length}）</button>
        <button className="btn btn-ghost btn-sm" onClick={() => onOpenQuestion(q.id)}><ExternalLink size={13} /> 在质量管理里查看</button>
      </div>

      {confirmAnswer !== null && (
        <div className="confirm-box">
          <div><b>确认采用答案「{confirmAnswer}」？</b> 原答案「{q.correctAnswer || '空'}」会保存到修改历史与 originalAnswer，可随时恢复。</div>
          <div className="sheet-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => setConfirmAnswer(null)}>取消</button>
            <button className="btn btn-primary btn-sm" onClick={() => doAdopt(confirmAnswer, record?.ai.suggestedAnswer === confirmAnswer ? record.ai.suggestedExplanation : undefined, '人工确认采用联网搜索建议答案', record?.sources.filter((s) => s.answer).slice(0, 3).map((s) => `${s.title} ${s.url}`).join('；'))}>确认并写入题库</button>
          </div>
        </div>
      )}

      {editing && (
        <div className="confirm-box">
          <div className="field"><label>手动编辑答案</label><input className="input" value={editing.answer} onChange={(e) => setEditing({ ...editing, answer: e.target.value })} /></div>
          <div className="field"><label>解析（可选）</label><textarea className="textarea" rows={2} value={editing.explanation} onChange={(e) => setEditing({ ...editing, explanation: e.target.value })} /></div>
          <div className="sheet-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>取消</button>
            <button className="btn btn-primary btn-sm" disabled={busy || !editing.answer.trim()} onClick={() => { setConfirmManual({ ...editing }); setEditing(null) }}>下一步：确认</button>
          </div>
        </div>
      )}
      {confirmManual && (
        <div className="confirm-box">
          <div><b>确认把手动编辑的答案「{confirmManual.answer}」写入题库？</b> 原答案「{q.correctAnswer || '空'}」会被保存到修改历史。</div>
          <div className="sheet-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => setConfirmManual(null)}>取消</button>
            <button className="btn btn-primary btn-sm" onClick={() => doAdopt(confirmManual.answer.trim(), confirmManual.explanation.trim() || undefined, '人工手动编辑答案后确认', undefined)}>确认并写入题库</button>
          </div>
        </div>
      )}

      {showHistory && (
        <div className="history-list">
          {(history ?? []).length === 0 ? <p className="permission-hint">还没有修改记录。</p> : (history ?? []).map((h) => (
            <div key={h.id} className="history-item">
              <div className="history-head"><span className="chip">{h.kind === 'adopt-suggestion' ? '人工确认采用' : h.kind === 'restore' ? '恢复' : h.kind === 'confirm-ok' ? '确认正常' : '人工编辑'}</span><span className="chip">{fmt(h.at)}</span></div>
              <div className="history-reason">{h.reason}</div>
              <div className="history-diff"><div>修改前答案：{h.before.correctAnswer || '空'}</div><div>修改后答案：{h.after.correctAnswer || '空'}</div></div>
              <button className="btn btn-secondary btn-sm" onClick={async () => { const { restoreQuestionSnapshot } = await import('../db/quality'); await restoreQuestionSnapshot(q.id, h.before, '从审核中心恢复原答案'); notify('已恢复原答案'); onRefresh() }}>恢复到这个版本</button>
            </div>
          ))}
        </div>
      )}
      {initialRecording && <div className="permission-hint">（这条待审核记录来自之前的搜题，等待你确认）</div>}
      <div className="permission-hint" style={{ marginTop: 6 }}>搜题与 AI 只产生建议；只有你点「确认并写入题库」才会修改题目，原答案会保存并可恢复。</div>
    </div>
  )
}

async function markUnverifiableSafe(questionId: string, lookupId?: string) {
  await markUnverifiable(questionId, lookupId)
}

/** 答案审核中心：待审核列表 + 候选题目 + 批量搜题（只保存待审核，不写入） */
export function ReviewCenterPage({ notify, go, questionId }: Props) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof loadQualityStats>> | null>(null)
  const [pending, setPending] = useState<{ lookup: LookupRecord; question: Question }[]>([])
  const [latestMap, setLatestMap] = useState<Record<string, LookupRecord>>({})
  const [candidates, setCandidates] = useState<{ candidate: SearchCandidate; question: Question }[]>([])
  const [activeId, setActiveId] = useUIState<string | null>('review:activeId', questionId ?? null)
  useEffect(() => { if (questionId) setActiveId(questionId) }, [questionId])
  const [batchBusy, setBatchBusy] = useState(false)
  const [batchDone, setBatchDone] = useState(0)
  const [batchTotal, setBatchTotal] = useState(0)
  const [batchError, setBatchError] = useState('')
  const [batchLimit, setBatchLimit] = useState(5)
  const cancelRef = useRef(false)
  const questions = useLiveQuery(() => db.questions.toArray(), [], [] as Question[])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const cm = new Map(courses.map((c) => [c.id, c.name]))
  const qm = new Map(questions.map((q) => [q.id, q]))

  const reload = async () => {
    const [s, p, allLk] = await Promise.all([loadQualityStats(), listPendingReviews(), db.lookups.toArray()])
    setStats(s); setPending(p)
    const lm: Record<string, LookupRecord> = {}
    for (const l of allLk) { const prev = lm[l.questionId]; if (!prev || l.at > prev.at) lm[l.questionId] = l }
    setLatestMap(lm)
    const found = findSearchCandidates(questions ?? []).slice(0, 200)
    setCandidates(found.map((c) => ({ candidate: c, question: qm.get(c.questionId)! })).filter((x) => x.question))
  }
  useEffect(() => { void reload() }, [questions.length])

  const activeQ = activeId ? qm.get(activeId) : null
  const activeRecord = activeId ? latestMap[activeId] : undefined

  // 批量搜题：逐题联网 + AI 审核 + 保存待审核记录（绝不写题）
  const runBatch = async () => {
    if (batchBusy) return
    if (!isSearchConfigured()) { setBatchError('还没有配置联网搜索：请到「我的 → 答案核查设置」选择搜索方式'); return }
    const target = candidates.slice(0, Math.max(1, Math.min(20, batchLimit)))
    if (!target.length) { setBatchError('没有需要搜题的题目'); return }
    cancelRef.current = false
    setBatchBusy(true); setBatchError(''); setBatchDone(0); setBatchTotal(target.length)
    let ok = 0
    for (let i = 0; i < target.length; i++) {
      if (cancelRef.current) break
      const { question } = target[i]
      try {
        const rec = await lookupQuestion(question, { courseName: cm.get(question.courseId) })
        await saveLookup(rec)
        ok++
      } catch (e) {
        setBatchError(`第 ${i + 1} 题搜题失败：${e instanceof Error ? e.message : '未知错误'}`)
      }
      setBatchDone(i + 1)
      await new Promise((r) => setTimeout(r, 900))
    }
    setBatchBusy(false)
    await reload()
    notify(`批量搜题完成 ${ok}/${target.length} 题：结果仅保存为待审核记录，没有写入任何题目答案`)
  }

  const aiReady = !!loadAiSettings().apiKey.trim() || true
  void aiReady

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={() => back()}><ChevronLeft size={18} /> 返回质量管理</button>
        <button className="back-btn" onClick={() => go('home')}><ChevronLeft size={18} /> 首页</button>
      </div>
      <div className="page-header">
        <div><h1>答案审核中心</h1><p className="subtitle">联网搜题 → AI 审核 → 你本人确认才写入（批量搜题只生成待审核记录）</p></div>
      </div>

      <div className="card" style={{ marginBottom: 10 }}>
        <div className="quality-stat-chips">
          <span className="qstat-chip">题库存量 <b>{stats?.total ?? 0}</b></span>
          <span className="qstat-chip">待核实 <b>{stats?.pending ?? 0}</b></span>
          <span className="qstat-chip">缺答案 <b>{stats?.answerMissing ?? 0}</b></span>
          <span className="qstat-chip">等待人工审核 <b>{stats?.awaitingReview ?? 0}</b></span>
        </div>
        <div className="sheet-sub" style={{ marginTop: 6 }}>
          搜索服务：{PROVIDER_LABELS[loadSearchSettings().provider]} · {isSearchConfigured() ? '已配置' : '未配置'}；AI：{loadAiSettings().apiKey.trim() ? '已配置 DeepSeek' : '未配置（AI 审核自动降级）'}
        </div>
      </div>

      {pending.length > 0 && (
        <>
          <div className="section-title"><span>待人工审核（{pending.length}）</span><span className="set-tag">REVIEW</span></div>
          <div className="review-pending-list">
            {pending.slice(0, 8).map((p) => (
              <button key={p.lookup.id} className={`review-pending-item ${activeId === p.question.id ? 'active' : ''}`} onClick={() => setActiveId(p.question.id)}>
                <span className={`chip ${CONF_STYLE[p.lookup.confidence]}`}>{CONF_LABELS[p.lookup.confidence]}</span>
                <span className="rp-stem">{p.question.content.slice(0, 34)}</span>
                <span className="rp-ans">建议 {p.lookup.suggestedAnswer}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {activeQ && (
        <div style={{ marginTop: 10 }}>
          <ReviewCard
            q={activeQ} courseName={cm.get(activeQ.courseId) ?? '已删除课程'} record={activeRecord}
            onRefresh={reload} notify={notify}
            onOpenQuestion={(id) => go('quality', { sub: 'issues', questionId: id })}
          />
        </div>
      )}

      <div className="section-title"><span>需要搜题的题目（{candidates.length}）</span><span className="set-tag">NEED SEARCH</span></div>
      <div className="card">
        <p className="permission-hint" style={{ marginBottom: 6 }}>自动识别：单选题缺答案、简答/填空缺参考答案、答案待核实、已有答案但可信度较低。点任一道题可单题搜题；批量只保存待审核记录，不会自动改任何题。</p>
        <div className="sheet-actions" style={{ flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>本轮数量
            <input className="input" type="number" min={1} max={50} value={batchLimit} onChange={(e) => setBatchLimit(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} style={{ width: 70 }} disabled={batchBusy} />
          </label>
          <button className="btn btn-primary btn-sm" disabled={batchBusy || candidates.length === 0} onClick={runBatch}>
            {batchBusy ? <><Loader2 size={14} className="spin" /> 批量搜题 {batchDone}/{batchTotal}…</> : <><SearchIcon size={14} /> 批量搜题（{Math.min(batchLimit, candidates.length)} 题，只存待审核）</>}
          </button>
          {batchBusy && <button className="btn btn-secondary btn-sm" onClick={() => { cancelRef.current = true }}>停止</button>}
        </div>
        {batchBusy && <div className="progress" style={{ marginTop: 8 }}><div className="progress-bar" style={{ width: `${batchTotal ? (batchDone / batchTotal) * 100 : 0}%` }} /></div>}
        {batchError && <div className="form-error" style={{ marginTop: 8 }}>{batchError}</div>}
      </div>
      <div className="list" style={{ marginTop: 8 }}>
        {candidates.length === 0 && <div className="muted center" style={{ padding: 16 }}>目前没有缺答案或待核实的题目</div>}
        {candidates.slice(0, 50).map(({ candidate, question }) => (
          <button key={question.id} className="list-row" onClick={() => setActiveId(question.id)}>
            <span className="icon-badge purple"><SearchIcon size={15} /></span>
            <div className="grow"><div className="title q-list-title">{question.content.slice(0, 44)}</div><div className="sub">{cm.get(question.courseId) ?? ''} · {candidate.label} · 答案「{question.correctAnswer || '空'}」</div></div>
            <span className="chip blue">搜这道题</span>
          </button>
        ))}
      </div>
      {stats && stats.awaitingReview === 0 && pending.length === 0 && <p className="permission-hint" style={{ marginTop: 10 }}>当前没有待人工审核的建议；选一道题「联网搜题 + AI 审核」试试。</p>}
    </div>
  )
}
