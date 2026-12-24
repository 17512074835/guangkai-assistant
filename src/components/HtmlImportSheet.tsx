import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Upload, AlertTriangle, CheckCircle2, X, Link2, Bookmark, ClipboardPaste } from 'lucide-react'
import { db, addQuestion, newId } from '../db'
import { parseMoodleReviewHtml, parseGuangkaiQuestionsJson, BOOKMARKLET_CODE } from '../lib/htmlImport'
import type { ParsedQuestion } from '../lib/pdfImport'
import { QUESTION_TYPE_LABELS, type QuestionType, type VerificationStatus } from '../db/types'

interface Props {
  defaultCourseId?: string
  onClose: () => void
  onDone: (msg: string) => void
}

interface PreviewItem extends ParsedQuestion {
  selected: boolean
  duplicate: boolean
  done?: boolean
}

const TYPE_OPTIONS: { value: QuestionType; label: string }[] = [
  { value: 'single', label: '单选题' },
  { value: 'multiple', label: '多选题' },
  { value: 'judge', label: '判断题' },
  { value: 'fill', label: '填空题' },
  { value: 'short', label: '简答题' },
]

function isImportable(it: ParsedQuestion): boolean {
  if (!it.content.trim()) return false
  if (it.type === 'single' || it.type === 'multiple') return it.options.length >= 2
  return true
}

/**
 * 网页抓题：把试答回顾页（review.php）的 HTML 源码粘贴进来，或导入书签工具导出的 JSON，
 * 解析成题目 → 预览 → 确认后写入当前课程。
 */
export function HtmlImportSheet({ defaultCourseId, onClose, onDone }: Props) {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const [courseId, setCourseId] = useState(defaultCourseId ?? '')
  const [htmlText, setHtmlText] = useState('')
  const [linkInput, setLinkInput] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [items, setItems] = useState<PreviewItem[]>([])
  const [showFailed, setShowFailed] = useState(false)
  const [result, setResult] = useState<{ success: number; failed: number; duplicate: number; pending: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const openLink = () => {
    setError('')
    const raw = linkInput.trim()
    if (!raw) { setError('请粘贴试答回顾页面链接（含 review.php?attempt=...&cmid=...）'); return }
    let u: URL
    try { u = new URL(raw) } catch { setError('链接格式不正确'); return }
    if (!/\/mod\/quiz\/review\.php$/.test(u.pathname)) {
      setError('这是试答回顾页链接吗？链接应形如 https://course.ougd.cn/mod/quiz/review.php?attempt=...&cmid=...')
      return
    }
    // 改成一次显示全部题目
    u.searchParams.set('showall', '1')
    window.open(u.toString(), '_blank', 'noopener')
    setMessage('已在新标签页打开「显示全部题目」的回顾页。确认能看到题目和答案后：桌面按 Ctrl+U 查看源代码 → Ctrl+A 全选 → Ctrl+C 复制 → 回到这里粘贴。')
  }

  const reset = () => {
    setHtmlText(''); setError(''); setMessage(''); setItems([]); setResult(null); setShowFailed(false)
  }

  const applyParsed = async (parsed: ParsedQuestion[], sourceLabel: string) => {
    if (!courseId) { setError('请先选择要导入到哪一门课程'); return }
    if (parsed.length === 0) { setError('没有解析出题目。请确认粘贴的是「试答回顾」页面的 HTML 源码，或书签工具导出的 JSON。'); return }
    const existing = await db.questions.where('courseId').equals(courseId).toArray()
    const existingKeys = new Set(existing.map((q) => q.content.replace(/\s+/g, '').toLowerCase()))
    const seen = new Set<string>()
    const preview: PreviewItem[] = parsed.map((p) => {
      const key = p.content.replace(/\s+/g, '').toLowerCase()
      const duplicate = existingKeys.has(key) || seen.has(key)
      seen.add(key)
      return { ...p, source: sourceLabel, selected: !duplicate, duplicate }
    })
    setItems(preview)
    const dup = preview.filter((p) => p.duplicate).length
    setMessage(`已识别 ${preview.length} 道题${dup ? `（其中 ${dup} 道与已有题库重复，默认不勾选）` : ''}。确认后才会写入题库。`)
    setResult(null)
  }

  const parsePasted = async () => {
    setError(''); setMessage('')
    const raw = htmlText.trim()
    if (!raw) { setError('请先粘贴回顾页 HTML 源码，或选择 .html / .json 文件'); return }
    try {
      if (raw.startsWith('{')) {
        let json: unknown
        try { json = JSON.parse(raw) } catch { throw new Error('看起来是 JSON 但格式不正确') }
        await applyParsed(parseGuangkaiQuestionsJson(json, '网页抓题'), '网页抓题')
      } else {
        if (!/<html|class=["'][^"']*\bque\b/i.test(raw)) {
          throw new Error('内容看起来不是网页 HTML。请用「查看网页源代码」或 Ctrl+U 复制整页源码，而不是只复制题目文字。')
        }
        await applyParsed(parseMoodleReviewHtml(raw, '网页抓题'), '网页抓题')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '解析失败')
    }
  }

  const onFile = async (file: File | null) => {
    if (!file) return
    setError(''); setMessage('')
    try {
      const text = await file.text()
      const raw = text.trim()
      if (/\.json$/i.test(file.name) || raw.startsWith('{')) {
        let json: unknown
        try { json = JSON.parse(raw) } catch { throw new Error('JSON 文件格式不正确') }
        await applyParsed(parseGuangkaiQuestionsJson(json, `文件：${file.name}`), `文件：${file.name}`)
      } else {
        await applyParsed(parseMoodleReviewHtml(text, `文件：${file.name}`), `文件：${file.name}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取失败')
    }
  }

  const update = (i: number, patch: Partial<PreviewItem>) => setItems((cur) => cur.map((it, k) => (k === i ? { ...it, ...patch } : it)))
  const toggle = (i: number) => update(i, { selected: !items[i].selected })

  const doImport = async () => {
    if (!courseId) return
    const chosen = items.filter((it) => it.selected && isImportable(it))
    if (chosen.length === 0) { setError('没有可导入的题目：请至少勾选一道有效题目。'); return }
    setBusy(true); setError('')
    let success = 0, failed = 0, pending = 0
    const updated = [...items]
    const existing = await db.questions.where('courseId').equals(courseId).toArray()
    const known = new Set(existing.map((q) => q.content.replace(/\s+/g, '').toLowerCase()))
    for (let i = 0; i < updated.length; i++) {
      const it = updated[i]
      if (!it.selected) continue
      if (!isImportable(it)) { failed++; continue }
      const key = it.content.replace(/\s+/g, '').toLowerCase()
      if (known.has(key)) { updated[i] = { ...it, selected: false, duplicate: true }; continue }
      try {
        const clean = it.correctAnswer.trim()
        const pendingAns = !clean
        await addQuestion({
          id: newId('q'),
          courseId,
          type: it.type,
          content: it.content,
          options: it.options,
          correctAnswer: pendingAns ? '' : clean,
          explanation: it.explanation,
          source: `网页抓题：${it.source}`,
          verificationStatus: (pendingAns ? 'unverified' : 'source-answer') as VerificationStatus,
        })
        success++
        if (pendingAns) pending++
        known.add(key)
        updated[i] = { ...it, selected: false, done: true }
      } catch {
        failed++
      }
      setItems([...updated])
    }
    setResult({ success, failed, duplicate: items.filter((x) => x.duplicate).length, pending })
    setBusy(false)
  }

  const selectedCount = items.filter((it) => it.selected && isImportable(it)).length
  const failedCount = items.filter((it) => !isImportable(it)).length
  const dupCount = items.filter((it) => it.duplicate && !it.done).length

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="网页抓题" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2 style={{ margin: 0 }}>网页抓题</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <p className="sheet-sub">把「试答回顾」页面的源码贴进来，或导入书签工具导出的 JSON；先预览，确认才写入。</p>

        {error && <div className="form-error" role="alert">{error}</div>}

        <div className="field">
          <label htmlFor="review-link"><Link2 size={13} style={{ verticalAlign: '-2px' }} /> 方式 0：粘贴试答回顾链接，先打开页面</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input id="review-link" className="input" placeholder="https://course.ougd.cn/mod/quiz/review.php?attempt=…&cmid=…" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} />
            <button className="btn btn-secondary btn-sm" type="button" onClick={openLink} style={{ whiteSpace: 'nowrap', flex: 'none' }}>打开</button>
          </div>
          <div className="permission-hint">
            应用无法替你登录 ougd 或在手机浏览器里读别的标签页，所以「输入链接」这一步是帮你打开整页（自动加 showall=1），真正的抓取通过下面的书签或粘贴源码完成。网址必须是 review.php 开头（交卷后的试答回顾页）。
          </div>
        </div>

        <div className="field">
          <label htmlFor="html-course">导入到哪门课程</label>
          <select id="html-course" className="input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setError('') }} disabled={busy}>
            <option value="">请选择课程</option>
            {(courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {!courses?.length && <p className="permission-hint">还没有课程。请关闭本窗口，先到「我的课程」添加课程。</p>}
        </div>

        {/* 方式一：粘贴 HTML */}
        <div className="field">
          <label htmlFor="html-paste"><ClipboardPaste size={13} style={{ verticalAlign: '-2px' }} /> 粘贴回顾页 HTML 源码</label>
          <textarea
            id="html-paste"
            className="textarea"
            style={{ minHeight: 90, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }}
            placeholder="在回顾页按 Ctrl+U 打开「查看网页源代码」，Ctrl+A 全选、Ctrl+C 复制，然后粘贴到这里"
            value={htmlText}
            onChange={(e) => setHtmlText(e.target.value)}
            disabled={busy}
          />
          <div className="sheet-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-secondary" type="button" onClick={() => setHtmlText('')}>清空</button>
            <button className="btn btn-primary" type="button" onClick={parsePasted} disabled={busy || !htmlText.trim()}>
              <Link2 size={16} /> 解析题目
            </button>
          </div>
        </div>

        {/* 方式二：选择文件 */}
        <label className="file-drop">
          <Upload size={22} />
          <div>
            <div style={{ fontWeight: 600 }}>选择文件（.html 源码 / 书签导出的 .json）</div>
            <div className="permission-hint">手机：Safari 打开回顾页 → 分享 → 存储到「文件」后可在这里选择（需为网页源码或书签 JSON）</div>
          </div>
          <input type="file" accept=".html,.htm,.json,text/html,application/json" style={{ display: 'none' }} disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; onFile(f) }} />
        </label>

        {/* 书签工具 */}
        <details className="bookmarklet-box">
          <summary><Bookmark size={14} style={{ verticalAlign: '-2px' }} /> 更方便：用书签工具在回顾页一键抓取</summary>
          <div className="permission-hint" style={{ marginTop: 8, lineHeight: 1.7 }}>
            <b>电脑 Edge / Chrome：</b>把下面这个按钮拖到书签栏（或右键复制链接存为书签）。在已登录的「试答回顾」页面点它，会整页抓取并下载一个 JSON 文件，再回到这里选这个 JSON 文件导入。<br />
            <b>手机 Safari：</b>可以先在电脑上抓成 JSON 传过去，或在回顾页长按「查看网页源代码」复制全文后粘贴到上面的输入框。
          </div>
          <div style={{ marginTop: 8 }}>
            <a className="btn btn-secondary btn-sm" href={BOOKMARKLET_CODE} onClick={(e) => e.preventDefault()} draggable
              onDragStart={(e) => e.dataTransfer.setData('text/uri-list', BOOKMARKLET_CODE)}>
              📎 拖我到书签栏：抓取回顾页题目
            </a>
            <button className="btn btn-ghost btn-sm" type="button" style={{ marginLeft: 6 }} onClick={async () => {
              try { await navigator.clipboard.writeText(BOOKMARKLET_CODE); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { setError('复制失败，请手动拖拽') }
            }}>{copied ? '已复制' : '复制书签代码'}</button>
          </div>
        </details>

        {/* 预览 */}
        {items.length > 0 && (
          <>
            {result ? (
              <div className="import-msg ok" role="status">
                <b>导入完成：</b>成功 {result.success} 题；失败 {result.failed} 题；重复跳过 {result.duplicate} 题；其中 {result.pending} 题答案待核实。
              </div>
            ) : (
              message && <div className="import-msg" role="status">{message}</div>
            )}
            <div className="preview-toolbar">
              <span className="chip blue">选择 {selectedCount}</span>
              <span className="chip">重复 {dupCount}</span>
              <span className={`chip ${failedCount ? 'orange' : ''}`}>待处理 {failedCount}</span>
              {failedCount > 0 && (
                <button className="link-btn" type="button" onClick={() => setShowFailed((v) => !v)}>{showFailed ? '隐藏失败项' : '查看失败项'}</button>
              )}
            </div>
            <div className="preview-list">
              {items.map((it, i) => {
                if (it.done) return null
                const bad = !isImportable(it)
                if (bad && !showFailed) return null
                return (
                  <div key={i} className={`preview-item ${it.selected ? 'selected' : ''} ${bad ? 'bad' : ''}`}>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                      <input type="checkbox" checked={it.selected} disabled={!!result} onChange={() => toggle(i)} style={{ marginTop: 4, width: 18, height: 18 }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="preview-meta">
                          <span className="chip">{it.number} 号</span>
                          <span className="chip blue">{QUESTION_TYPE_LABELS[it.type]}</span>
                          {it.duplicate && <span className="chip">重复</span>}
                          {it.issues.map((x) => <span key={x} className="chip orange"><AlertTriangle size={12} />{x}</span>)}
                        </div>
                        <div className="preview-stem">{it.content || '（空题干）'}</div>
                        {it.options.length > 0 && (
                          <div className="preview-opts">
                            {it.options.map((o, k) => <div key={k}>{String.fromCharCode(65 + k)}. {o}</div>)}
                          </div>
                        )}
                        {!result && (
                          <div className="preview-edit">
                            <select className="input" style={{ height: 34, padding: '4px 6px', fontSize: 13, width: 'auto' }} value={it.type} onChange={(e) => update(i, { type: e.target.value as QuestionType })}>
                              {TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                            <input className="input" style={{ height: 34, padding: '4px 8px', fontSize: 13, flex: 1, minWidth: 80 }} placeholder="答案（如 B 或 AC 或 对/错）" value={it.correctAnswer} onChange={(e) => update(i, { correctAnswer: e.target.value, issues: it.issues.filter((x) => x !== '未找到答案') })} />
                          </div>
                        )}
                        <div className="preview-ans">
                          答案：{it.correctAnswer ? it.correctAnswer : <span style={{ color: 'var(--orange)' }}>未识别，导入后标为「答案待核实」</span>}
                        </div>
                        {it.explanation && <div className="preview-exp">{it.explanation}</div>}
                      </div>
                    </label>
                  </div>
                )
              })}
            </div>
            {!result ? (
              <div className="sheet-actions" style={{ marginTop: 12 }}>
                <button className="btn btn-secondary" type="button" onClick={reset}>重新来</button>
                <button className="btn btn-primary" type="button" disabled={busy || selectedCount === 0} onClick={doImport}>
                  <CheckCircle2 size={16} /> 确认导入 {selectedCount} 题
                </button>
              </div>
            ) : (
              <div className="sheet-actions" style={{ marginTop: 12 }}>
                <button className="btn btn-primary" type="button" onClick={() => { if (!result || result.success === 0) onClose(); else onDone(`已导入 ${result.success} 道题到课程`) }}>完成</button>
              </div>
            )}
          </>
        )}

        {items.length === 0 && (
          <div className="sheet-actions" style={{ marginTop: 12 }}>
            <button className="btn btn-secondary" type="button" onClick={onClose}>取消</button>
          </div>
        )}
      </div>
    </div>
  )
}
