import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  X, ShieldCheck, AlertTriangle, CheckCircle2, Loader2, RefreshCw, Image as ImageIcon, History,
} from 'lucide-react'
import { db, latestVerification, adoptVerification, savePlatformAnswer, listVerifications, changeAnswer } from '../db'
import { CHECK_VERDICT_LABELS, VERIFICATION_LABELS, type CheckSource, type Question, type VerificationRecord } from '../db/types'
import { verifyQuestionOnline } from '../lib/verify'
import { isSearchConfigured } from '../lib/search'

const VERDICT_STYLE: Record<string, string> = {
  official: 'green',
  cross: 'green',
  single: 'blue',
  disputed: 'red',
  unverified: 'orange',
}

function sourceKindLabel(k: CheckSource['kind']): string {
  return k === 'official' ? '官方/教材' : k === 'textbook' ? '教材/资料' : k === 'exam' ? '题库/试题' : '其他网页'
}

/** 单题答案核查面板：联网搜索 → 展示来源与结论 → 用户确认后才可修改答案 */
export function VerifySheet({ question, onClose, onChanged }: { question: Question; onClose: () => void; onChanged: (msg: string) => void }) {
  const latest = useLiveQuery(() => latestVerification(question.id), [question.id])
  const history = useLiveQuery(() => listVerifications(question.courseId).then((l) => l.filter((r) => r.questionId === question.id)), [question.id, question.courseId], [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [platformAnswer, setPlatformAnswer] = useState('')
  const [platformNote, setPlatformNote] = useState('')
  const [platformImage, setPlatformImage] = useState<string | undefined>(undefined)
  const [showPlatform, setShowPlatform] = useState(false)
  const [confirmAdopt, setConfirmAdopt] = useState(false)
  const [editingAnswer, setEditingAnswer] = useState<string | null>(null)
  const configured = isSearchConfigured()

  const current = useLiveQuery(() => db.questions.get(question.id), [question.id])
  const q = current ?? question

  const runCheck = async () => {
    if (busy) return
    setError('')
    if (!configured) { setError('还没有配置联网搜索：请到「我的 → 答案核查设置」选择搜索方式'); return }
    setBusy(true)
    try {
      const outcome = await verifyQuestionOnline(q)
      await db.verifications.add({
        id: `vr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        questionId: q.id, courseId: q.courseId, checkedAt: Date.now(),
        verdict: outcome.verdict, originalAnswer: q.correctAnswer, suggestedAnswer: outcome.suggestedAnswer,
        summary: outcome.summary, sources: outcome.sources, mode: 'single',
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '联网核查失败')
    } finally {
      setBusy(false)
    }
  }

  const adopt = async () => {
    if (!latest || !latest.suggestedAnswer) return
    if (!confirmAdopt) { setConfirmAdopt(true); return }
    try {
      await adoptVerification(latest, true)
      setConfirmAdopt(false)
      onChanged('已采用核查答案，原答案已保存在修改历史中')
    } catch (e) {
      setError(e instanceof Error ? e.message : '采用失败')
    }
  }

  const submitPlatform = async () => {
    if (!platformAnswer.trim()) { setError('请填写平台公布的标准答案'); return }
    try {
      await savePlatformAnswer({ questionId: q.id, courseId: q.courseId, answer: platformAnswer.trim(), note: platformNote.trim(), imageDataUrl: platformImage })
      setShowPlatform(false)
      setPlatformAnswer(''); setPlatformNote(''); setPlatformImage(undefined)
      onChanged('已记录平台答案（最高优先级）')
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
    }
  }

  const saveManual = async () => {
    if (!editingAnswer || editingAnswer.trim() === q.correctAnswer) { setEditingAnswer(null); return }
    await changeAnswer(q.id, { to: editingAnswer.trim(), action: 'manual-edit', note: '人工核对后修改', verificationStatus: editingAnswer.trim() ? 'source-answer' : 'unverified' })
    setEditingAnswer(null)
    onChanged('答案已修改，修改历史已保存')
  }

  const pickImage = (file: File | null) => {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) { setError('截图太大（超过 2MB），请压缩后再选'); return }
    const reader = new FileReader()
    reader.onload = () => setPlatformImage(String(reader.result))
    reader.readAsDataURL(file)
  }

  const rec: VerificationRecord | undefined = latest
  const sources = rec?.sources ?? []

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="答案核查" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>答案核查</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <p className="sheet-sub">联网搜索教材/官方资料/题库，给出核查结论与来源链接。不会自动改答案，也不会用 AI 猜测。</p>

        <div className="card" style={{ marginBottom: 10 }}>
          <div className="chip blue" style={{ marginBottom: 6 }}>{q.content.length > 60 ? q.content.slice(0, 60) + '…' : q.content}</div>
          <div className="answer-line"><b>当前答案：</b>{q.correctAnswer || '（暂无）'} <span className="chip">{VERIFICATION_LABELS[q.verificationStatus]}</span></div>
          <div className="answer-line"><b>核查状态：</b>{CHECK_VERDICT_LABELS[rec?.verdict ?? 'unverified']}{rec ? ` · ${new Date(rec.checkedAt).toLocaleString('zh-CN')}` : ' · 尚未核查'}</div>
        </div>

        <div className="sheet-actions" style={{ marginBottom: 8 }}>
          <button className="btn btn-primary" disabled={busy} onClick={runCheck}>
            {busy ? <><Loader2 size={16} className="spin" /> 正在联网搜索…</> : <><RefreshCw size={16} /> {rec ? '重新核查' : '联网核查这道题'}</>}
          </button>
          <button className="btn btn-secondary" onClick={() => setShowPlatform((v) => !v)}>
            <ImageIcon size={16} /> 平台答案（最高优先级）
          </button>
        </div>
        {!configured && <p className="permission-hint" style={{ color: 'var(--orange)' }}>尚未配置联网搜索，请先到「我的 → 答案核查设置」选择搜索方式（默认 SearXNG 免 Key）。</p>}
        {error && <div className="form-error" role="alert">{error}</div>}

        {rec && (
          <div className="card" style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className={`chip ${VERDICT_STYLE[rec.verdict] ?? 'blue'}`}>
                {rec.verdict === 'disputed' ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
                {CHECK_VERDICT_LABELS[rec.verdict]}
              </span>
              {rec.adopted && <span className="chip green"><CheckCircle2 size={12} /> 已采用</span>}
            </div>
            <div className="answer-line">{rec.summary}</div>
            {rec.suggestedAnswer && (
              <div className="answer-line" style={{ marginTop: 4 }}>
                <b>核查给出的答案：</b><span style={{ fontWeight: 700 }}>{rec.suggestedAnswer}</span>
                {rec.suggestedAnswer !== q.correctAnswer && <span className="chip orange" style={{ marginLeft: 6 }}>与当前答案不同</span>}
              </div>
            )}
            {rec.verdict === 'disputed' && (
              <p className="permission-hint" style={{ color: 'var(--red)' }}>多个来源给出的答案不一致，请人工核对后再决定，系统不会自动采用。</p>
            )}

            {sources.length > 0 && (
              <>
                <div className="section-title" style={{ fontSize: 12, margin: '10px 0 4px' }}>参考来源（{sources.length}）</div>
                <div className="verify-sources">
                  {sources.map((s, i) => (
                    <div key={i} className="verify-source">
                      <div className="verify-source-head">
                        <span className="chip">{sourceKindLabel(s.kind)}</span>
                        {s.answer && <span className="chip green">给出答案：{s.answer}</span>}
                      </div>
                      <div className="verify-title">{s.title || '（无标题）'}</div>
                      {s.url ? (
                        <a className="verify-url" href={s.url} target="_blank" rel="noreferrer noopener">{s.url}</a>
                      ) : <span className="verify-url">（本地记录：无链接）</span>}
                      {s.snippet && <div className="verify-snippet">{s.snippet}</div>}
                    </div>
                  ))}
                </div>
              </>
            )}

            {rec.suggestedAnswer && rec.suggestedAnswer !== q.correctAnswer && !rec.adopted && (
              <div className="sheet-actions" style={{ marginTop: 10 }}>
                {confirmAdopt ? (
                  <>
                    <button className="btn btn-secondary" onClick={() => setConfirmAdopt(false)}>取消</button>
                    <button className="btn btn-primary" onClick={adopt}>确认采用「{rec.suggestedAnswer}」</button>
                  </>
                ) : (
                  <button className="btn btn-primary" onClick={adopt}>
                    <CheckCircle2 size={16} /> 采用这个答案（需确认）
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {showPlatform && (
          <div className="card" style={{ marginTop: 8 }}>
            <div className="section-title" style={{ fontSize: 13, margin: '0 0 6px' }}>上传平台公布的标准答案 / 考试反馈截图</div>
            <p className="permission-hint" style={{ marginBottom: 6 }}>
              你在平台（学习网/考试系统）里看到的标准答案或考试反馈，优先级高于所有联网来源。填写答案文字（必填）并可附截图；保存后会把该答案作为本题标准答案，并记录来源与历史。
            </p>
            <div className="field">
              <label htmlFor="plat-answer">平台标准答案（如 B、AC、对/错 或文字）</label>
              <input id="plat-answer" className="input" value={platformAnswer} onChange={(e) => setPlatformAnswer(e.target.value)} placeholder="按平台原样填写" />
            </div>
            <div className="field">
              <label htmlFor="plat-note">说明（可选，如「期末考试第 12 题平台反馈」）</label>
              <input id="plat-note" className="input" value={platformNote} onChange={(e) => setPlatformNote(e.target.value)} placeholder="来源说明" />
            </div>
            <label className="file-drop" style={{ marginBottom: 8 }}>
              <ImageIcon size={20} />
              <div>
                <div style={{ fontWeight: 600 }}>{platformImage ? '已选择截图（点击可更换）' : '附平台答案截图（可选，仅存本机，≤2MB）'}</div>
                <div className="permission-hint">截图会作为来源凭证保存在本机，不会上传服务器</div>
              </div>
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { pickImage(e.target.files?.[0] ?? null); e.target.value = '' }} />
            </label>
            {platformImage && <img src={platformImage} alt="平台答案截图" style={{ maxWidth: '100%', borderRadius: 10, marginBottom: 8 }} />}
            <div className="sheet-actions">
              <button className="btn btn-secondary" onClick={() => setShowPlatform(false)}>取消</button>
              <button className="btn btn-primary" onClick={submitPlatform}><CheckCircle2 size={16} /> 确认这是平台公布的答案，采用</button>
            </div>
          </div>
        )}

        {!showPlatform && (
          <div className="card" style={{ marginTop: 8 }}>
            <div className="section-title" style={{ fontSize: 12, margin: '0 0 6px' }}>人工修改（留痕）</div>
            {editingAnswer === null ? (
              <button className="btn btn-ghost btn-sm" onClick={() => setEditingAnswer(q.correctAnswer)}>直接修改本题答案…</button>
            ) : (
              <div className="sheet-actions">
                <input className="input" style={{ flex: 1, minWidth: 100 }} value={editingAnswer} onChange={(e) => setEditingAnswer(e.target.value)} aria-label="新答案" />
                <button className="btn btn-secondary btn-sm" onClick={() => setEditingAnswer(null)}>取消</button>
                <button className="btn btn-primary btn-sm" onClick={saveManual}>保存修改</button>
              </div>
            )}
            {(q.answerHistory?.length ?? 0) > 0 && (
              <>
                <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setShowHistory((v) => !v)}>
                  <History size={14} /> 修改历史（{q.answerHistory?.length} 次）{q.originalAnswer !== undefined && ` · 原答案：${q.originalAnswer || '空'}`}
                </button>
                {showHistory && (
                  <div className="verify-sources" style={{ marginTop: 6 }}>
                    {q.answerHistory!.map((h, i) => (
                      <div key={i} className="verify-source">
                        <div className="verify-source-head"><span className="chip">{h.action === 'adopt-check' ? '采用核查答案' : h.action === 'adopt-platform' ? '平台答案' : '人工修改'}</span><span className="chip">{new Date(h.at).toLocaleString('zh-CN')}</span></div>
                        <div className="answer-line">{h.from || '（空）'} → {h.to || '（空）'}</div>
                        {h.note && <div className="verify-snippet">{h.note}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {rec && (
          <div className="sheet-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setShowHistory((v) => !v)}><History size={14} /> 历史核查记录（{history.length}）</button>
          </div>
        )}
        {showHistory && history.length > 0 && (
          <div className="verify-sources" style={{ marginTop: 6 }}>
            {history.map((h) => (
              <div key={h.id} className="verify-source">
                <div className="verify-source-head">
                  <span className={`chip ${VERDICT_STYLE[h.verdict] ?? 'blue'}`}>{CHECK_VERDICT_LABELS[h.verdict]}</span>
                  <span className="chip">{new Date(h.checkedAt).toLocaleString('zh-CN')}</span>
                  {h.adopted && <span className="chip green">已采用</span>}
                </div>
                <div className="answer-line">{h.summary}</div>
                <div className="verify-snippet">当时答案：{h.originalAnswer || '（空）'} · 核查给出：{h.suggestedAnswer || '（无）'}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** 批量核查当前科目：逐题联网搜索，保存核查记录（不自动改答案） */
export function BatchVerifyPanel({ courseId, onClose, onChanged }: { courseId: string; onClose: () => void; onChanged: (msg: string) => void }) {
  const questions = useLiveQuery(() => db.questions.where('courseId').equals(courseId).toArray(), [courseId], [])
  const [limit, setLimit] = useState(20)
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const [totalRun, setTotalRun] = useState(0)
  const [log, setLog] = useState<{ id: string; stem: string; verdict: string; summary: string; suggested: string }[]>([])
  const [error, setError] = useState('')
  const [uncheckedOnly, setUncheckedOnly] = useState(false)
  const configured = isSearchConfigured()
  const [existing, setExisting] = useState<Set<string>>(new Set())

  useEffect(() => {
    db.verifications.where('courseId').equals(courseId).toArray().then((list) => setExisting(new Set(list.map((v) => v.questionId))))
  }, [courseId])

  const target = (questions ?? []).filter((q) => !uncheckedOnly || !existing.has(q.id)).slice(0, Math.max(1, Math.min(200, limit)))
  const cancelRef = useRef(false)

  const run = async () => {
    if (running) return
    setError('')
    if (!configured) { setError('还没有配置联网搜索：请先到「我的 → 答案核查设置」'); return }
    if (target.length === 0) { setError('没有要核查的题目'); return }
    cancelRef.current = false
    setRunning(true); setDone(0); setTotalRun(target.length); setLog([]); setExisting(new Set(existing))
    let ok = 0, failed = 0
    for (let i = 0; i < target.length; i++) {
      if (cancelRef.current) break
      const q = target[i]
      try {
        const outcome = await verifyQuestionOnline(q)
        await db.verifications.add({
          id: `vr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          questionId: q.id, courseId: q.courseId, checkedAt: Date.now(), verdict: outcome.verdict,
          originalAnswer: q.correctAnswer, suggestedAnswer: outcome.suggestedAnswer, summary: outcome.summary,
          sources: outcome.sources, mode: 'batch',
        })
        ok++
        setLog((l) => [{ id: q.id, stem: q.content.slice(0, 40), verdict: outcome.verdict, summary: outcome.summary, suggested: outcome.suggestedAnswer }, ...l].slice(0, 100))
        setExisting((s) => new Set(s).add(q.id))
      } catch (e) {
        failed++
        setError(`第 ${i + 1} 题出错：${e instanceof Error ? e.message : '未知错误'}`)
        if (failed >= 3) break
      }
      setDone(i + 1)
      await new Promise((r) => setTimeout(r, 800)) // 限速，避免搜索服务封禁
    }
    setRunning(false)
    onChanged(`批量核查结束：完成 ${ok} 题，失败 ${failed} 题（不会自动修改任何答案）`)
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="批量核查答案" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>批量核查当前科目</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <p className="sheet-sub">逐题联网搜索并保存核查记录；只记录核查结论与来源，<b>不会自动修改任何题目答案</b>。你可以之后在题目上点「答案核查」查看来源并确认采用。</p>
        {!configured && <p className="permission-hint" style={{ color: 'var(--orange)' }}>尚未配置联网搜索，请先到「我的 → 答案核查设置」。</p>}
        <div className="field">
          <label htmlFor="batch-limit">本轮核查题数</label>
          <input id="batch-limit" className="input" type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} disabled={running} />
          <div className="permission-hint">每科共 {questions?.length ?? 0} 题；建议每轮 20 题（每题一次搜索，约 2~5 秒，有 0.8 秒间隔限速）。</div>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, fontSize: 14 }}>
          <input type="checkbox" checked={uncheckedOnly} onChange={(e) => setUncheckedOnly(e.target.checked)} disabled={running} />
          只核查还没有核查记录的题
        </label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="sheet-actions" style={{ marginBottom: 8 }}>
          <button className="btn btn-primary" disabled={running || target.length === 0} onClick={run}>
            {running ? <><Loader2 size={16} className="spin" /> 核查中 {done}/{totalRun}…</> : <><ShieldCheck size={16} /> 开始批量核查（{target.length} 题）</>}
          </button>
          {running && <button className="btn btn-secondary" onClick={() => { cancelRef.current = true }}>停止</button>}
        </div>
        {running && <div className="progress"><div className="progress-bar" style={{ width: `${totalRun ? (done / totalRun) * 100 : 0}%` }} /></div>}
        {log.length > 0 && (
          <div className="verify-sources" style={{ marginTop: 8, maxHeight: '40vh', overflowY: 'auto' }}>
            {log.map((l, i) => (
              <div key={i} className="verify-source">
                <div className="verify-source-head">
                  <span className={`chip ${VERDICT_STYLE[l.verdict] ?? 'blue'}`}>{CHECK_VERDICT_LABELS[l.verdict as keyof typeof CHECK_VERDICT_LABELS]}</span>
                  {l.suggested && <span className="chip">答案 {l.suggested}</span>}
                </div>
                <div className="verify-title">{l.stem}</div>
                <div className="verify-snippet">{l.summary}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
