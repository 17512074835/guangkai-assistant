import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, Plus, Pencil, Trash2, Search, X, Star } from 'lucide-react'
import { db, addCourse, updateCourse, deleteCourse, toggleCourseStar } from '../db'
import type { Course } from '../db/types'
import { useUIState } from '../lib/router'

interface Props {
  onOpen: (id: string) => void
  notify: (m: string) => void
}

export function CoursesPage({ onOpen, notify }: Props) {
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.toArray(), [], [])
  const history = useLiveQuery(() => db.answerHistory.toArray(), [], [])

  const [search, setSearch] = useUIState<string>('courses:search', '')
  const [sort, setSort] = useUIState<'name' | 'created'>('courses:sort', 'name')
  const [editing, setEditing] = useState<Course | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Course | null>(null)

  const qCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions ?? []) m.set(q.courseId, (m.get(q.courseId) ?? 0) + 1)
    return m
  }, [questions])

  const pCount = useMemo(() => {
    const m = new Map<string, { done: Set<string>; correct: number; judged: number }>()
    const qc = new Map<string, string>()
    for (const q of questions ?? []) qc.set(q.id, q.courseId)
    for (const a of history ?? []) {
      const cid = qc.get(a.questionId); if (!cid) continue
      const r = m.get(cid) ?? { done: new Set<string>(), correct: 0, judged: 0 }
      r.done.add(a.questionId); if (!a.pending) { r.judged += 1; if (a.isCorrect) r.correct += 1 }
      m.set(cid, r)
    }
    return m
  }, [history, questions])

  const wCount = useMemo(() => {
    const m = new Map<string, number>()
    for (const w of wrongs ?? []) {
      if (!w.mastered) m.set(w.courseId, (m.get(w.courseId) ?? 0) + 1)
    }
    return m
  }, [wrongs])

  const list = useMemo(() => {
    const kw = search.trim().toLowerCase()
    let arr = [...(courses ?? [])]
    if (kw) arr = arr.filter((c) => c.name.toLowerCase().includes(kw) || c.description.toLowerCase().includes(kw))
    arr.sort((a, b) => {
      // v1.6.0：重点课程（标星）置顶
      const sa = a.starred ? 0 : 1, sb = b.starred ? 0 : 1
      if (sa !== sb) return sa - sb
      if (sort === 'name') return a.name.localeCompare(b.name, 'zh-Hans-CN')
      return b.createdAt - a.createdAt
    })
    return arr
  }, [courses, search, sort])

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>我的课程</h1>
          <p className="subtitle">每门课程拥有独立的题库、错题与学习记录</p>
        </div>
        <div className="header-actions">
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            <Plus size={18} />
            添加课程
          </button>
        </div>
      </div>

      <div className="toolbar-row">
        <label className="search-field">
          <Search size={17} />
          <input
            type="search"
            placeholder="搜索课程名称或描述"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="搜索课程"
          />
          {search && (
            <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => setSearch('')} aria-label="清空搜索">
              <X size={15} />
            </button>
          )}
        </label>
        <select className="sort-select" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'created')} aria-label="排序方式">
          <option value="name">按名称排序</option>
          <option value="created">按添加时间</option>
        </select>
      </div>

      {list.length === 0 ? (
        <div className="card">
          <div className="empty" style={{ padding: '32px 16px' }}>
            <div className="empty-icon">
              <BookOpen size={28} />
            </div>
            {search ? (
              <>
                <h3>没有匹配「{search}」的课程</h3>
                <p>换个关键词试试，或清空搜索。</p>
                <button className="btn btn-secondary" onClick={() => setSearch('')}>清空搜索</button>
              </>
            ) : (
              <>
                <h3>还没有课程</h3>
                <p>添加第一门课程，例如「经济学基础」「管理学基础」，然后就可以在课程详情里管理题目。</p>
                <button className="btn btn-primary" onClick={() => setEditing('new')}>
                  <Plus size={17} /> 添加课程
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div>
          {list.map((c) => (
            <div className="course-card" key={c.id}>
              <button className="course-main" onClick={() => onOpen(c.id)} title="查看课程详情">
                <div className="course-name">{c.starred ? '★ ' : ''}{c.name}</div>
                <div className="course-desc">{c.description || '没有描述'}</div>
                <div className="course-meta">
                  <span className="chip blue">题目 {qCount.get(c.id) ?? 0}</span>
                  <span className={`chip ${(wCount.get(c.id) ?? 0) > 0 ? 'red' : ''}`}>
                    错题 {wCount.get(c.id) ?? 0}
                  </span>
                  {(() => { const p = pCount.get(c.id); const t = qCount.get(c.id) ?? 0; if (!p || !t) return null; return <span className="chip">已答 {p.done.size}/{t}{p.judged ? ` · 正确率 ${Math.round((p.correct / p.judged) * 100)}%` : ''}</span> })()}
                </div>
              </button>
              <div className="course-actions">
                <button
                  className="icon-btn"
                  onClick={async () => { const u = await toggleCourseStar(c.id); notify(u.starred ? `「${c.name}」已标为重点课程` : `已取消「${c.name}」的标星`) }}
                  aria-label={c.starred ? `取消 ${c.name} 重点标星` : `把 ${c.name} 标为重点`}
                  aria-pressed={!!c.starred}
                  title={c.starred ? '重点课程（点击取消）' : '标为重点课程'}
                  style={c.starred ? { color: '#f5a623' } : undefined}
                >
                  <Star size={17} fill={c.starred ? 'currentColor' : 'none'} />
                </button>
                <button className="icon-btn" onClick={() => setEditing(c)} aria-label={`编辑 ${c.name}`} title="编辑课程">
                  <Pencil size={17} />
                </button>
                <button className="icon-btn danger" onClick={() => setDeleting(c)} aria-label={`删除 ${c.name}`} title="删除课程">
                  <Trash2 size={17} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing !== null && (
        <CourseSheet
          course={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null)
            notify(msg)
          }}
        />
      )}

      {deleting && (
        <ConfirmDeleteCourse
          course={deleting}
          questionCount={qCount.get(deleting.id) ?? 0}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null)
            notify(`已删除「${deleting.name}」及其关联数据`)
          }}
        />
      )}
    </div>
  )
}

function CourseSheet({
  course,
  onClose,
  onSaved,
}: {
  course: Course | null
  onClose: () => void
  onSaved: (msg: string) => void
}) {
  const [name, setName] = useState(course?.name ?? '')
  const [description, setDescription] = useState(course?.description ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setError('')
    try {
      setSaving(true)
      if (course) {
        await updateCourse(course.id, { name, description })
        onSaved(`已保存「${name.trim()}」`)
      } else {
        const c = await addCourse({ name, description })
        onSaved(`已添加「${c.name}」`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} role="dialog" aria-modal="true" aria-label={course ? '编辑课程' : '添加课程'}>
        <h2>{course ? '编辑课程' : '添加课程'}</h2>
        <p className="sheet-sub">{course ? '修改课程名称与描述' : '课程名称不能重复，保存后自动写入本机数据库'}</p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="field">
          <label htmlFor="course-name">课程名称</label>
          <input
            id="course-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：经济学基础（专）"
            maxLength={60}
            required
            autoFocus
          />
        </div>
        <div className="field">
          <label htmlFor="course-desc">课程描述（可选）</label>
          <textarea
            id="course-desc"
            className="textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="例如：广东开放大学 2026 秋季 · 期末考试复习"
            maxLength={200}
          />
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>取消</button>
          <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>
    </div>
  )
}

function ConfirmDeleteCourse({
  course,
  questionCount,
  onClose,
  onDeleted,
}: {
  course: Course
  questionCount: number
  onClose: () => void
  onDeleted: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const confirm = async () => {
    if (busy) return
    try {
      setBusy(true)
      await deleteCourse(course.id)
      onDeleted()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
      setBusy(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="确认删除课程">
        <h2>删除课程？</h2>
        <p className="sheet-sub">
          将删除「{course.name}」以及它的 {questionCount} 道题目、关联的错题和答题记录。此操作无法撤销，建议先在「我的 → 导出备份」保存一份。
        </p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="sheet-actions">
          <button className="btn btn-secondary" onClick={onClose}>取消</button>
          <button className="btn btn-danger" onClick={confirm} disabled={busy}>
            {busy ? '删除中…' : '确认删除'}
          </button>
        </div>
      </div>
    </div>
  )
}
