import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, BookOpen, Pencil, Plus, Upload, FileDown, Search, PencilLine, Trash2, Link2, ShieldCheck } from 'lucide-react'
import { db, addQuestion, deleteQuestion, updateCourse, updateQuestion, findDuplicateQuestion } from '../db'
import { QUESTION_TYPE_LABELS, VERIFICATION_LABELS, type Question, type QuestionType, type VerificationStatus } from '../db/types'
import { QUALITY_LABELS } from '../db/quality-types'
import { PdfImportSheet } from '../components/PdfImportSheet'
import { HtmlImportSheet } from '../components/HtmlImportSheet'
import { VerifySheet, BatchVerifyPanel } from '../components/VerifySheets'
import { saveNativeText, isNativeApp } from '../lib/nativeApp'

export function CourseDetailPage({
  courseId,
  onBack,
  notify,
  onWeakAnalysis,
}: {
  courseId: string
  onBack: () => void
  notify: (m: string) => void
  onWeakAnalysis?: (courseId: string) => void
}) {
  const course = useLiveQuery(() => db.courses.get(courseId), [courseId])
  const questions = useLiveQuery(
    () => db.questions.where('courseId').equals(courseId).sortBy('createdAt'),
    [courseId],
    [],
  )
  const wrongCount = useLiveQuery(
    () => db.wrongQuestions.where('courseId').equals(courseId).filter((w) => !w.mastered).count(),
    [courseId],
    0,
  )
  const history = useLiveQuery(
    () => db.answerHistory.where('courseId').equals(courseId).toArray(),
    [courseId],
    [],
  )

  const [editingName, setEditingName] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [nameError, setNameError] = useState('')
  const [editingQuestion, setEditingQuestion] = useState<Question | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [webImporting, setWebImporting] = useState(false)
  const [verifyQuestion, setVerifyQuestion] = useState<Question | null>(null)
  const [batchVerifying, setBatchVerifying] = useState(false)
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (course) {
      setName(course.name)
      setDesc(course.description)
    }
  }, [course])

  if (course === undefined) {
    return (
      <div className="page">
        <div className="card muted center">加载中…</div>
      </div>
    )
  }

  if (course === null) {
    return (
      <div className="page">
        <div className="back-row">
          <button className="back-btn" onClick={onBack}>
            <ArrowLeft size={18} /> 我的课程
          </button>
        </div>
        <div className="card muted center">课程不存在或已被删除</div>
      </div>
    )
  }

  const saveEdit = async () => {
    setNameError('')
    try {
      await updateCourse(course.id, { name, description: desc })
      setEditingName(false)
      notify('课程已保存')
    } catch (err) {
      setNameError(err instanceof Error ? err.message : '保存失败')
    }
  }

  const kw = search.trim().toLowerCase()
  const filtered = (questions ?? []).filter((q) => !kw || q.content.toLowerCase().includes(kw))
  const judged = (history ?? []).filter((a) => !a.pending)
  const acc = judged.length ? Math.round((judged.filter((a) => a.isCorrect).length / judged.length) * 100) : null

  const exportCourseJson = async () => {
    const [qs, ws, hs] = await Promise.all([
      db.questions.where('courseId').equals(course.id).toArray(),
      db.wrongQuestions.where('courseId').equals(course.id).toArray(),
      db.answerHistory.where('courseId').equals(course.id).toArray(),
    ])
    const data = {
      course: { id: course.id, name: course.name, description: course.description },
      questions: qs.map((q) => ({ type: q.type, content: q.content, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, source: q.source, verificationStatus: q.verificationStatus })),
      wrongQuestions: ws,
      answerHistory: hs,
      exportedAt: Date.now(),
    }
    const text = JSON.stringify(data, null, 2)
    const name = `${course.name}-课程数据.json`
    const nativeRes = await saveNativeText(name, text)
    if (nativeRes === 'shared') {
      notify('已导出本课程数据（原生分享：可「存储到文件」）')
      return
    }
    if (nativeRes === 'cancel') { notify('已取消分享（未导出文件）'); return }
    if (nativeRes === 'error' && isNativeApp()) { notify('原生分享不可用，正在改用浏览器下载'); }
    const blob = new Blob([text], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    notify('已导出本课程数据')
  }

  return (
    <div className="page">
      <div className="back-row">
        <button className="back-btn" onClick={onBack}>
          <ArrowLeft size={18} /> 我的课程
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h1 className="detail-title">{course.name}</h1>
          <p className="detail-desc">{course.description || '没有课程描述'}</p>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={() => setEditingName((v) => !v)}>
          <Pencil size={15} />
          编辑
        </button>
      </div>

      {editingName && (
        <div className="card" style={{ marginBottom: 16 }}>
          {nameError && <div className="form-error" role="alert">{nameError}</div>}
          <div className="field">
            <label htmlFor="detail-name">课程名称</label>
            <input id="detail-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </div>
          <div className="field">
            <label htmlFor="detail-desc">课程描述</label>
            <textarea id="detail-desc" className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={200} />
          </div>
          <div className="sheet-actions">
            <button className="btn btn-secondary" onClick={() => { setEditingName(false); setName(course.name); setDesc(course.description); setNameError('') }}>取消</button>
            <button className="btn btn-primary" onClick={saveEdit}>保存</button>
          </div>
        </div>
      )}

      <div className="detail-stats">
        <div className="mini-stat">
          <div className="v">{questions?.length ?? 0}</div>
          <div className="l">题目</div>
        </div>
        <div className="mini-stat">
          <div className="v" style={{ color: (wrongCount ?? 0) > 0 ? 'var(--red)' : undefined }}>{wrongCount ?? 0}</div>
          <div className="l">待复习错题</div>
        </div>
        <div className="mini-stat">
          <div className="v">{history?.length ?? 0}</div>
          <div className="l">累计答题{acc === null ? '' : ` · ${acc}%`}</div>
        </div>
      </div>

      <div className="sheet-actions" style={{ marginBottom: 6 }}>
        <button className="btn btn-primary" onClick={() => setEditingQuestion('new')}>
          <Plus size={17} /> 手动添加题目
        </button>
        <button className="btn btn-secondary" onClick={() => setImporting(true)}>
          <Upload size={17} /> 导入 PDF 题库
        </button>
        <button className="btn btn-secondary" onClick={() => setWebImporting(true)}>
          <Link2 size={17} /> 网页抓题
        </button>
      </div>
      <div style={{ marginBottom: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button className="btn btn-ghost btn-sm" onClick={exportCourseJson}>
          <FileDown size={15} /> 导出本课程 JSON
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => setBatchVerifying(true)}>
          <ShieldCheck size={15} /> 批量核查答案
        </button>
        {onWeakAnalysis && (
          <button className="btn btn-ghost btn-sm" onClick={() => onWeakAnalysis(courseId)}>
            <ShieldCheck size={15} /> 薄弱知识点分析
          </button>
        )}
      </div>

      <div className="section-title">
        <span>课程题库 · {questions?.length ?? 0} 题</span>
      </div>

      {(questions?.length ?? 0) > 0 && (
        <label className="search-field" style={{ marginBottom: 10 }}>
          <Search size={17} />
          <input type="search" placeholder="搜索本课程题目" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="搜索本课程题目" />
        </label>
      )}

      {questions?.length === 0 ? (
        <div className="card">
          <div className="empty" style={{ padding: '28px 16px' }}>
            <div className="empty-icon">
              <BookOpen size={26} />
            </div>
            <h3>这门课还没有题目</h3>
            <p>可以手动添加题目，也可以导入文字版 PDF 题库（先预览，确认后才写入）。</p>
            <div className="sheet-actions" style={{ justifyContent: 'center' }}>
              <button className="btn btn-primary" onClick={() => setEditingQuestion('new')}>
                <Plus size={17} /> 手动添加
              </button>
              <button className="btn btn-secondary" onClick={() => setImporting(true)}>
                <Upload size={17} /> 导入 PDF
              </button>
            </div>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card muted center" style={{ padding: 20 }}>没有匹配「{search}」的题目</div>
      ) : (
        <div className="list">
          {filtered.map((q, i) => (
            <div className="list-row" key={q.id} style={{ alignItems: 'flex-start' }}>
              <span className="icon-badge blue" style={{ width: 30, height: 30, borderRadius: 8, fontSize: 12, fontWeight: 700, marginTop: 2 }}>
                {i + 1}
              </span>
              <div className="grow">
                <div className="title" style={{ whiteSpace: 'normal', fontWeight: 500, lineHeight: 1.4 }}>{q.content}</div>
                <div className="sub" style={{ whiteSpace: 'normal' }}>
                  {QUESTION_TYPE_LABELS[q.type]} · 答案：{q.correctAnswer || '答案待核实'}
                  {q.verificationStatus === 'unverified' && '（答案待核实）'}{q.qualityStatus && q.qualityStatus !== 'normal' && q.qualityStatus !== 'manual-ok' && '（' + QUALITY_LABELS[q.qualityStatus] + '）'}
                </div>
                {q.options.length > 0 && (
                  <div className="sub" style={{ whiteSpace: 'normal', marginTop: 4 }}>
                    {q.options.map((o, k) => `${String.fromCharCode(65 + k)}. ${o}`).join('  ')}
                  </div>
                )}
                {q.explanation && <div className="sub" style={{ whiteSpace: 'normal', marginTop: 4 }}>解析：{q.explanation}</div>}
                {(q.source || q.verificationStatus !== 'unverified') && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {q.source && <span className="chip">来源：{q.source}</span>}
                    <span className="chip">{VERIFICATION_LABELS[q.verificationStatus]}</span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 'none' }}>
                <button className="icon-btn" title="答案核查" aria-label="答案核查" onClick={() => setVerifyQuestion(q)}>
                  <ShieldCheck size={16} />
                </button>
                <button className="icon-btn" title="编辑题目" aria-label="编辑题目" onClick={() => setEditingQuestion(q)}>
                  <PencilLine size={16} />
                </button>
                <button
                  className="icon-btn danger"
                  title="删除题目"
                  aria-label="删除题目"
                  onClick={async () => {
                    if (window.confirm('确定删除这道题目？（关联的错题与答题记录也会删除）')) {
                      await deleteQuestion(q.id)
                      notify('题目已删除')
                    }
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editingQuestion !== null && (
        <QuestionSheet
          courseId={courseId}
          question={editingQuestion === 'new' ? null : editingQuestion}
          onClose={() => setEditingQuestion(null)}
          onSaved={(msg) => {
            setEditingQuestion(null)
            notify(msg)
          }}
        />
      )}

      {verifyQuestion && (
        <VerifySheet
          question={verifyQuestion}
          onClose={() => setVerifyQuestion(null)}
          onChanged={(msg) => { notify(msg) }}
        />
      )}
      {batchVerifying && (
        <BatchVerifyPanel
          courseId={courseId}
          onClose={() => setBatchVerifying(false)}
          onChanged={(msg) => notify(msg)}
        />
      )}

      {webImporting && (
        <HtmlImportSheet
          defaultCourseId={courseId}
          onClose={() => setWebImporting(false)}
          onDone={(msg) => {
            setWebImporting(false)
            notify(msg)
          }}
        />
      )}

      {importing && (
        <PdfImportSheet
          defaultCourseId={courseId}
          onClose={() => setImporting(false)}
          onDone={(msg) => {
            setImporting(false)
            notify(msg)
          }}
        />
      )}
    </div>
  )
}

function QuestionSheet({
  courseId,
  question,
  onClose,
  onSaved,
}: {
  courseId: string
  question: Question | null
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const [type, setType] = useState<QuestionType>(question?.type ?? 'single')
  const [content, setContent] = useState(question?.content ?? '')
  const [optionsText, setOptionsText] = useState(question?.options?.join('\n') ?? '')
  const [answer, setAnswer] = useState(question?.correctAnswer ?? '')
  const [explanation, setExplanation] = useState(question?.explanation ?? '')
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const showOptions = type === 'single' || type === 'multiple'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setError(''); setWarning('')
    const options = optionsText.split('\n').map((s) => s.trim()).filter(Boolean)
    if (!content.trim()) return setError('题干不能为空')
    if (showOptions) {
      if (options.length < 2) return setError('选择题至少需要 2 个选项，每行一个')
      if (!answer.trim()) return setError('请填写正确答案（选项字母，如 A 或 A、C）')
      const letters = (answer.toUpperCase().match(/[A-H]/g) ?? [])
      if (letters.some((l) => l.charCodeAt(0) - 65 >= options.length)) return setError('答案字母超出了选项范围')
    }
    if (type === 'judge' && !['对', '错', '正确', '错误'].includes(answer.trim())) {
      return setError('判断题答案请填「对」或「错」')
    }
    const pending = !answer.trim()
    try {
      setSaving(true)
      const dup = await findDuplicateQuestion(courseId, content.trim(), question?.id)
      if (dup) {
        setError(`本课程已有相同题目：${dup.content.slice(0, 40)}…（重复题目不会保存）`)
        setSaving(false)
        return
      }
      const payload = {
        courseId,
        type,
        content: content.trim(),
        options: showOptions ? options : [],
        correctAnswer: answer.trim(),
        explanation: explanation.trim(),
        source: question?.source ?? '手动添加',
        verificationStatus: (pending ? 'unverified' : question?.verificationStatus === 'unverified' || !question ? 'source-answer' : question.verificationStatus) as VerificationStatus,
      }
      if (question) {
        const next = await updateQuestion(question.id, payload)
        if (next.type !== type) await updateQuestion(question.id, {})
        onSaved('题目已保存')
      } else {
        await addQuestion(payload)
        onSaved('题目已添加')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-modal="true" aria-label={question ? '编辑题目' : '添加题目'}>
        <h2>{question ? '编辑题目' : '添加题目'}</h2>
        <p className="sheet-sub">保存后题目归属当前课程，其他课程看不到它</p>
        {error && <div className="form-error" role="alert">{error}</div>}
        {warning && <div className="permission-hint">{warning}</div>}
        <div className="field">
          <label htmlFor="q-type">题型</label>
          <select id="q-type" className="input" value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
            {Object.entries(QUESTION_TYPE_LABELS).filter(([k]) => ['single', 'multiple', 'judge', 'fill', 'short'].includes(k)).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="q-content">题干</label>
          <textarea id="q-content" className="textarea" value={content} onChange={(e) => setContent(e.target.value)} placeholder="输入题目内容" required />
        </div>
        {showOptions && (
          <div className="field">
            <label htmlFor="q-options">选项（每行一个，不加字母前缀）</label>
            <textarea id="q-options" className="textarea" value={optionsText} onChange={(e) => setOptionsText(e.target.value)} placeholder={'选项 A\n选项 B\n选项 C\n选项 D'} />
            <div className="permission-hint">按行序自动标为 A、B、C、D…</div>
          </div>
        )}
        <div className="field">
          <label htmlFor="q-answer">{type === 'judge' ? '正确答案（对/错）' : '正确答案'}</label>
          <input id="q-answer" className="input" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={showOptions ? '例如：B 或 AC' : type === 'judge' ? '对 或 错' : '填写参考答案（可留空，保存后标为答案待核实）'} />
        </div>
        <div className="field">
          <label htmlFor="q-exp">解析（可选）</label>
          <textarea id="q-exp" className="textarea" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="答案解析，可留空" />
          <label className="permission-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', color: 'var(--blue)', marginTop: 6 }}>
            <Upload size={13} /> 从 PDF 文件提取解析文字
            <input type="file" accept=".pdf,application/pdf" style={{ display: 'none' }} onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) {
                try {
                  const { extractPdfText } = await import('../lib/pdfText')
                  const { text } = await extractPdfText(await f.arrayBuffer())
                  setExplanation(text.trim())
                  setWarning('已从 PDF 读入文字（可能包含整份文件内容），请删减到本题解析后再保存')
                } catch (err) {
                  setError(err instanceof Error ? err.message : '读取 PDF 失败')
                }
              }
            }} />
          </label>
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? '保存中…' : '保存题目'}</button>
        </div>
      </form>
    </div>
  )
}
