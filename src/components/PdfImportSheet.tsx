import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Upload, AlertTriangle, CheckCircle2, X, Loader2, RefreshCw } from 'lucide-react'
import { db, addQuestion, newId } from '../db'
import { extractPdfText } from '../lib/pdfText'
import { parseQuestionsFromText, isLikelyScanned, type ParsedQuestion } from '../lib/pdfImport'
import { QUESTION_TYPE_LABELS, type QuestionType, type VerificationStatus } from '../db/types'

interface Props {
  defaultCourseId?: string
  onClose: () => void
  onDone: (msg: string) => void
}

interface PreviewItem extends ParsedQuestion {
  selected: boolean
  duplicate: boolean
  /** 用户可修正 */
  done?: boolean
}

const TYPE_OPTIONS: { value: QuestionType; label: string }[] = [
  { value: 'single', label: '单选题' },
  { value: 'multiple', label: '多选题' },
  { value: 'judge', label: '判断题' },
  { value: 'fill', label: '填空题' },
  { value: 'short', label: '简答题' },
]

export function PdfImportSheet({ defaultCourseId, onClose, onDone }: Props) {
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const [courseId, setCourseId] = useState(defaultCourseId ?? '')
  const [stage, setStage] = useState<'pick' | 'parsing' | 'preview' | 'importing'>('pick')
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [items, setItems] = useState<PreviewItem[]>([])
  const [result, setResult] = useState<{ success: number; failed: number; duplicate: number; pending: number } | null>(null)
  const [showFailed, setShowFailed] = useState(false)
  const [text, setText] = useState('')

  const reset = () => {
    setStage('pick'); setFileName(''); setError(''); setMessage(''); setItems([]); setResult(null); setText('')
  }

  const handleFile = async (file: File | null) => {
    if (!file) return
    if (!courseId) { setError('请先选择要导入到哪一门课程'); return }
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { setError('请选择 PDF 文件（.pdf）'); return }
    setError(''); setMessage(''); setResult(null); setFileName(file.name); setStage('parsing')
    try {
      const buf = await file.arrayBuffer()
      const { pageCount, text: extracted } = await extractPdfText(buf)
      setText(extracted)
      if (isLikelyScanned(extracted, pageCount)) {
        setStage('pick')
        setError(`这份 PDF 共 ${pageCount} 页，几乎提取不到文字，可能是扫描图片型 PDF。当前版本不支持 OCR，无法自动识别；请改用文字版 PDF 或手动录入。`)
        return
      }
      const parsed = parseQuestionsFromText(extracted, file.name)
      if (parsed.length === 0) {
        setStage('pick')
        setError(`已读取 ${pageCount} 页文字，但没有识别出题目。请检查 PDF 是否为「题号 + 题干 + 选项 + 答案」的常规题库格式。`)
        return
      }
      // 检查与当前课程已有题目的重复
      const existing = await db.questions.where('courseId').equals(courseId).toArray()
      const existingKeys = new Set(existing.map((q) => q.content.replace(/\s+/g, '').toLowerCase()))
      const seen = new Set<string>()
      const preview: PreviewItem[] = parsed.map((p) => {
        const key = p.content.replace(/\s+/g, '').toLowerCase()
        const duplicate = existingKeys.has(key) || seen.has(key)
        seen.add(key)
        return { ...p, selected: !duplicate, duplicate }
      })
      setItems(preview)
      setStage('preview')
      const dupCount = preview.filter((p) => p.duplicate).length
      setMessage(`已识别 ${preview.length} 道题${dupCount ? `（其中 ${dupCount} 道与已有题库重复，默认不勾选）` : ''}。确认后才会写入题库。`)
    } catch (e) {
      setStage('pick')
      setError(`PDF 解析失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  const update = (i: number, patch: Partial<PreviewItem>) => {
    setItems((cur) => cur.map((it, k) => (k === i ? { ...it, ...patch } : it)))
  }

  const toggle = (i: number) => update(i, { selected: !items[i].selected })

  const doImport = async () => {
    if (!courseId) return
    const chosen = items.filter((it) => it.selected && (it.done || isImportable(it)))
    const failedList = items.filter((it) => !isImportable(it))
    const duplicateCount = items.filter((it) => it.duplicate).length
    if (chosen.length === 0) {
      setError('没有可导入的题目：请至少勾选一道有效题目。')
      return
    }
    setStage('importing'); setError('')
    let success = 0, failed = 0, pending = 0
    const now = Date.now()
    const updated = [...items]
    // 先检查重复（导入前已勾选的非重复），按题干去重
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
        const pendingAns = !clean || it.issues.includes('未找到答案')
        const question = {
          id: newId('q'),
          courseId,
          type: it.type,
          content: it.content,
          options: it.options,
          correctAnswer: pendingAns ? '' : clean,
          explanation: it.explanation,
          source: `PDF：${fileName}`,
          verificationStatus: (pendingAns ? 'unverified' : 'source-answer') as VerificationStatus,
          createdAt: now,
          updatedAt: now,
        }
        await addQuestion(question)
        success++
        if (pendingAns) pending++
        known.add(key)
        updated[i] = { ...it, selected: false, done: true }
      } catch {
        failed++
      }
      setItems([...updated])
    }
    void failedList
    setResult({ success, failed, duplicate: duplicateCount, pending })
    setStage('preview')
    setText('')
    void parseQuestionsFromText
  }

  const selectedCount = items.filter((it) => it.selected && isImportable(it)).length
  const failedCount = items.filter((it) => !isImportable(it)).length
  const dupCount = items.filter((it) => it.duplicate && !it.done).length

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="导入 PDF 题库" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2 style={{ margin: 0 }}>导入 PDF 题库</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <p className="sheet-sub">文字型 PDF 自动提取题干、选项、答案与解析；导入前先预览，确认才写入。</p>

        {error && <div className="form-error" role="alert">{error}</div>}

        {/* 第一步：选课程 + 选文件 */}
        <div className="field">
          <label htmlFor="pdf-course">导入到哪门课程</label>
          <select id="pdf-course" className="input" value={courseId} onChange={(e) => { setCourseId(e.target.value); setError('') }} disabled={stage === 'parsing' || stage === 'importing'}>
            <option value="">请选择课程</option>
            {(courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {!courses?.length && <p className="permission-hint">还没有课程。请关闭本窗口，先到「我的课程」添加课程。</p>}
        </div>

        <label className="file-drop">
          {stage === 'parsing' ? <Loader2 size={22} className="spin" /> : <Upload size={22} />}
          <div>
            <div style={{ fontWeight: 600 }}>{stage === 'parsing' ? '正在解析 PDF…' : fileName ? `已选择：${fileName}` : '选择 PDF 文件'}</div>
            <div className="permission-hint">支持手机、iPad、Windows 选择本地文件</div>
          </div>
          <input type="file" accept=".pdf,application/pdf" style={{ display: 'none' }} disabled={stage === 'parsing' || stage === 'importing' || !courseId} onChange={(e) => { const f = e.target.files?.[0] ?? null; handleFile(f); e.target.value = '' }} />
        </label>

        {/* 预览 */}
        {stage === 'preview' && items.length > 0 && (
          <>
            {result && (
              <div className="import-msg ok" role="status">
                <b>导入完成：</b>成功 {result.success} 题；失败 {result.failed} 题；重复跳过 {result.duplicate} 题；其中 {result.pending} 题答案待核实。
              </div>
            )}
            {!result && message && <div className="import-msg" role="status">{message}</div>}
            <div className="preview-toolbar">
              <span className="chip blue">选择 {selectedCount}</span>
              <span className="chip">重复 {dupCount}</span>
              <span className={`chip ${failedCount ? 'orange' : ''}`}>待处理 {failedCount}</span>
              {failedCount > 0 && (
                <button className="link-btn" onClick={() => setShowFailed((v) => !v)}>{showFailed ? '隐藏失败项' : '查看失败项'}</button>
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
                            <input className="input" style={{ height: 34, padding: '4px 8px', fontSize: 13, flex: 1, minWidth: 80 }} placeholder="答案" value={it.correctAnswer} onChange={(e) => update(i, { correctAnswer: e.target.value, issues: it.issues.filter((x) => x !== '未找到答案') })} />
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
                <button className="btn btn-secondary" onClick={reset}><RefreshCw size={15} /> 重新选择</button>
                <button className="btn btn-primary" disabled={selectedCount === 0} onClick={doImport}>
                  <CheckCircle2 size={16} /> 确认导入 {selectedCount} 题
                </button>
              </div>
            ) : (
              <div className="sheet-actions" style={{ marginTop: 12 }}>
                <button className="btn btn-primary" onClick={() => { if (!result || result.success === 0) onClose(); else onDone(`已导入 ${result.success} 道题到课程`) }}>完成</button>
              </div>
            )}
          </>
        )}

        {stage !== 'preview' && (
          <div className="sheet-actions" style={{ marginTop: 12 }}>
            <button className="btn btn-secondary" onClick={onClose}>取消</button>
            {text && <button className="btn btn-secondary" onClick={reset}>清空</button>}
          </div>
        )}
      </div>
    </div>
  )
}

/** 能导入的最基本条件：题干非空且是 supported 类型；没有答案允许导入，但标为答案待核实 */
function isImportable(it: ParsedQuestion): boolean {
  if (!it.content.trim()) return false
  if (it.type === 'single' || it.type === 'multiple') return it.options.length >= 2
  return true
}
