/** 全局题目搜索页（v1.0）：关键字 + 课程 / 题型 / 核实状态 / 掌握状态筛选，按错误次数排序，结果直接进入答题 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X, ChevronLeft, Play, ChevronRight, SlidersHorizontal, CheckCircle2, AlertTriangle } from 'lucide-react'
import { db } from '../db'
import { QUESTION_TYPE_LABELS, type QuestionType } from '../db/types'
import { DEFAULT_SEARCH, searchQuestions, type SearchFilters, type SearchResult } from '../lib/insights'
import type { Tab } from '../App'
import { listFavorites, toggleFavorite } from '../db/appdata'
import { useRoute, useUIState } from '../lib/router'

export function SearchPage({ onBack, go }: { onBack: () => void; go: (tab: Tab, arg?: any) => void }) {
  const [filters, setFilters] = useUIState<SearchFilters>('search:filters', { ...DEFAULT_SEARCH })
  const [result, setResult] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [showFilters, setShowFilters] = useUIState<boolean>('search:showFilters', false)
  const [expanded, setExpanded] = useUIState<string | null>('search:expanded', null)
  const { params: routeParams } = useRoute()
  const [favIds, setFavIds] = useState<Set<string>>(new Set())
  useEffect(() => { void listFavorites().then((fs) => setFavIds(new Set(fs.filter((f) => f.kind === 'question').map((f) => f.refId)))) }, [])
  useEffect(() => { const q0 = routeParams.q; if (q0) setFilters((f) => ({ ...f, query: q0 })) }, [routeParams.q])
  const toggleQ = async (it: SearchResult['items'][number]) => {
    const on = await toggleFavorite({ kind: 'question', refId: it.q.id, title: it.q.content.slice(0, 40), meta: { courseId: it.q.courseId } })
    setFavIds((prev) => { const n = new Set(prev); if (on) n.add(it.q.id); else n.delete(it.q.id); return n })
  }
  const seq = useRef(0)
  const courses = useLiveQuery(() => db.courses.orderBy('name').toArray(), [], [])
  const debounce = useRef<number | undefined>(undefined)

  const update = (patch: Partial<SearchFilters>) => setFilters((f) => ({ ...f, ...patch }))

  useEffect(() => {
    window.clearTimeout(debounce.current)
    debounce.current = window.setTimeout(async () => {
      const my = ++seq.current
      setLoading(true)
      try {
        const r = await searchQuestions(filters)
        if (my === seq.current) setResult(r)
      } finally {
        if (my === seq.current) setLoading(false)
      }
    }, 180)
    return () => window.clearTimeout(debounce.current)
  }, [filters])

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filters.courseId !== 'all') n++
    if (filters.type !== 'all') n++
    if (filters.verify !== 'all') n++
    if (filters.mastery !== 'all') n++
    if (filters.sort !== 'relevance') n++
    return n
  }, [filters])

  const practice = (item: SearchResult['items'][number]) => {
    // 单题直接进入答题：构造一个只含这道题的轮次（记录仍写答题历史）
    sessionStorage.setItem('gk-single-question', JSON.stringify({ courseId: item.q.courseId, questionId: item.q.id }))
    go('answer', item.q.courseId)
  }

  return (
    <div className="page search-page">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <button className="back-btn" onClick={onBack}><ChevronLeft size={18} /> 返回</button>
        <h1 style={{ fontSize: 22, margin: 0, fontWeight: 800 }}>题目搜索</h1>
      </div>

      <div className="search-bar">
        <Search size={18} className="search-ic" />
        <input
          className="search-input" type="search" placeholder="搜索题干、选项、解析、知识点…"
          value={filters.query} onChange={(e) => update({ query: e.target.value })} aria-label="搜索题目" autoFocus
        />
        {filters.query && <button className="icon-btn" onClick={() => update({ query: '' })} aria-label="清空搜索"><X size={16} /></button>}
        <button className={`icon-btn ${showFilters ? 'active' : ''}`} onClick={() => setShowFilters((v) => !v)} aria-label="筛选">
          <SlidersHorizontal size={17} />
          {activeFilterCount > 0 && <span className="search-filter-dot">{activeFilterCount}</span>}
        </button>
      </div>

      {showFilters && (
        <div className="card search-filters">
          <div className="filter-row">
            <label>课程</label>
            <select className="input" value={filters.courseId} onChange={(e) => update({ courseId: e.target.value })} aria-label="课程筛选">
              <option value="all">全部课程</option>
              {(courses ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="filter-row">
            <label>题型</label>
            <select className="input" value={filters.type} onChange={(e) => update({ type: e.target.value as QuestionType | 'all' })} aria-label="题型筛选">
              <option value="all">全部题型</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => <option key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</option>)}
            </select>
          </div>
          <div className="filter-row">
            <label>答案状态</label>
            <select className="input" value={filters.verify} onChange={(e) => update({ verify: e.target.value as SearchFilters['verify'] })} aria-label="答案核实状态筛选">
              <option value="all">全部</option>
              <option value="verified">已核实/有答案</option>
              <option value="pending">待核实</option>
            </select>
          </div>
          <div className="filter-row">
            <label>掌握状态</label>
            <select className="input" value={filters.mastery} onChange={(e) => update({ mastery: e.target.value as SearchFilters['mastery'] })} aria-label="掌握状态筛选">
              <option value="all">全部</option>
              <option value="mastered">已掌握</option>
              <option value="unmastered">未掌握</option>
            </select>
          </div>
          <div className="filter-row">
            <label>排序</label>
            <select className="input" value={filters.sort} onChange={(e) => update({ sort: e.target.value as SearchFilters['sort'] })} aria-label="排序方式">
              <option value="relevance">相关度</option>
              <option value="errors">错误次数从多到少</option>
              <option value="newest">最新更新</option>
            </select>
          </div>
          <div className="sheet-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => setFilters({ ...DEFAULT_SEARCH })}>重置筛选</button>
          </div>
        </div>
      )}

      <div className="search-meta">
        {loading ? '搜索中…' : result ? `找到 ${result.total} 道题${result.truncated ? `（显示前 ${result.items.length} 条）` : ''}` : ''}
      </div>

      {result && result.items.length === 0 && (
        <div className="empty" style={{ padding: '32px 16px' }}>
          <div className="empty-icon"><Search size={26} /></div>
          <h3>没有找到匹配的题目</h3>
          <p>换个关键词，或放宽筛选条件试试。</p>
        </div>
      )}

      <div className="search-results">
        {(result?.items ?? []).map((it) => {
          const open = expanded === it.q.id
          return (
            <div key={it.q.id} className="search-item">
              <button className="search-item-head" onClick={() => setExpanded(open ? null : it.q.id)}>
                <div className="grow">
                  <div className="search-item-q">{it.q.content}</div>
                  <div className="search-item-tags">
                    <span className="chip blue">{it.typeLabel}</span>
                    <span className="chip">{it.courseName}</span>
                    {it.pending && <span className="chip orange"><AlertTriangle size={11} /> 待核实</span>}
                    {it.errorCount > 0 && <span className="chip red">错 {it.errorCount} 次</span>}
                    {it.mastered && <span className="chip green"><CheckCircle2 size={11} /> 已掌握</span>}
                  </div>
                </div>
                <ChevronRight size={16} className={`chevron ${open ? 'rot90' : ''}`} />
              </button>
              {open && (
                <div className="search-item-body">
                  {(it.q.options ?? []).length > 0 && (
                    <div className="search-opts">
                      {it.q.options.map((o, i) => <div key={i}><b>{String.fromCharCode(65 + i)}.</b> {o}</div>)}
                    </div>
                  )}
                  <div className="search-field"><span>正确答案：</span>{it.q.correctAnswer || '（暂无）'}</div>
                  {it.q.explanation && <div className="search-field"><span>解析：</span>{it.q.explanation}</div>}
                  <div className="search-field"><span>来源：</span>{it.q.source || '未标注来源'}{it.q.knowledgePoint ? ` · 知识点：${it.q.knowledgePoint}` : ''}</div>
                  <div className="search-field muted">已答 {it.answered} 次 · 答对 {it.correct} 次</div>
                  <div className="sheet-actions" style={{ marginTop: 8 }}>
                    <button className="btn btn-secondary btn-sm fav-question-btn" onClick={() => toggleQ(it)} aria-label="收藏题目">{favIds.has(it.q.id) ? '★ 已收藏' : '☆ 收藏题目'}</button>
                    <button className="btn btn-primary btn-sm" onClick={() => practice(it)}><Play size={14} /> 答这道题</button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
