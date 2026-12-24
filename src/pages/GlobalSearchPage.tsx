/** 全局搜索（v1.2）：搜索课程 / 题目 / 错题 / 知识点 / 功能页面 / 收藏内容，结果显示并可直接跳转 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Search, X, Library, Sparkles, BookX, Download, Star, ChevronRight, Clock, Bell } from 'lucide-react'
import { db } from '../db'
import { navigate, back } from '../lib/router'
import { useUIState } from '../lib/router'
import { NAV_PAGES, QUICK_ACTIONS, titleOf, primaryOf } from '../lib/nav'
import { listFavorites, listRecentVisits } from '../db/appdata'
import { inferKnowledgePoint } from '../lib/knowledge'

interface ResultItem { id: string; kind: 'page' | 'course' | 'question' | 'wrong' | 'knowledge' | 'favorite'; title: string; desc: string; path: string; params?: Record<string, any>; icon: React.ReactNode }

const KIND_LABEL: Record<ResultItem['kind'], string> = { page: '功能', course: '课程', question: '题目', wrong: '错题', knowledge: '知识点', favorite: '收藏' }

export function GlobalSearchPage() {
  const [q, setQ] = useUIState<string>('gsearch:q', '')
  const [kind, setKind] = useUIState<'all' | ResultItem['kind']>('gsearch:kind', 'all')
  const [results, setResults] = useState<ResultItem[]>([])
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<any[]>([])
  const [favs, setFavs] = useState<any[]>([])
  const questions = useLiveQuery(() => db.questions.toArray(), [], [])
  const courses = useLiveQuery(() => db.courses.toArray(), [], [])
  const wrongs = useLiveQuery(() => db.wrongQuestions.filter((w) => !w.mastered).toArray(), [], [])
  const seq = useRef(0)

  useEffect(() => { void listRecentVisits().then((l) => setRecent(l.slice(0, 6))); void listFavorites().then(setFavs) }, [])

  useEffect(() => {
    const t = window.setTimeout(async () => {
      const my = ++seq.current
      const kw = q.trim().toLowerCase()
      setBusy(true)
      try {
        const out: ResultItem[] = []
        // 功能页面
        for (const p of NAV_PAGES) {
          if (!kw || p.title.toLowerCase().includes(kw) || (p.desc ?? '').toLowerCase().includes(kw) || p.path.includes(kw)) {
            out.push({ id: 'page:' + p.path, kind: 'page', title: p.title, desc: p.desc ?? '', path: p.path, icon: <Sparkles size={16} /> })
          }
        }
        // 快速入口（常用功能）
        for (const a of QUICK_ACTIONS) {
          if (kw && (a.label.toLowerCase().includes(kw) || a.desc.toLowerCase().includes(kw))) out.push({ id: 'qa:' + a.id, kind: 'page', title: a.label, desc: a.desc, path: a.path, icon: <Sparkles size={16} /> })
        }
        // 课程
        const cm = new Map(courses.map((c) => [c.id, c.name]))
        for (const c of courses) {
          if (!kw || c.name.toLowerCase().includes(kw)) out.push({ id: 'course:' + c.id, kind: 'course', title: c.name, desc: `${questions.filter((x) => x.courseId === c.id).length} 题 · 查看课程与题库`, path: 'learn/course', params: { courseId: c.id }, icon: <Library size={16} /> })
        }
        // 题目
        if (kw) {
          const hitQ = questions.filter((x) => `${x.content}\n${(x.options ?? []).join('\n')}\n${x.explanation ?? ''}`.toLowerCase().includes(kw)).slice(0, 30)
          for (const x of hitQ) out.push({ id: 'q:' + x.id, kind: 'question', title: x.content.slice(0, 80), desc: `${cm.get(x.courseId) ?? ''} · ${({ single: '单选', multiple: '多选', judge: '判断', fill: '填空', short: '简答' } as Record<string, string>)[x.type]} · 答案 ${x.correctAnswer || '（空）'}`, path: 'learn/search', params: { q: x.content.slice(0, 16) }, icon: <Sparkles size={16} /> })
          // 错题
          const qm = new Map(questions.map((x) => [x.id, x]))
          const hitW = wrongs.filter((w) => (qm.get(w.questionId)?.content ?? '').toLowerCase().includes(kw)).slice(0, 12)
          for (const w of hitW) out.push({ id: 'w:' + w.id, kind: 'wrong', title: (qm.get(w.questionId)?.content ?? '').slice(0, 80), desc: `${cm.get(w.courseId) ?? ''} · 错 ${w.errorCount} 次 · 去错题本重做`, path: 'learn/wrong', params: { courseId: w.courseId }, icon: <BookX size={16} /> })
          // 知识点（去重）
          const kpSet = new Set<string>()
          for (const x of questions) {
            if (!(x.content + (x.explanation ?? '')).toLowerCase().includes(kw)) continue
            const kp = inferKnowledgePoint(x)
            if (kpSet.has(x.courseId + ':' + kp)) continue
            kpSet.add(x.courseId + ':' + kp)
            if (out.filter((o) => o.kind === 'knowledge').length >= 12) break
            out.push({ id: 'kp:' + x.courseId + ':' + kp, kind: 'knowledge', title: kp, desc: `${cm.get(x.courseId) ?? ''} · 查看该知识点的题目与薄弱分析`, path: 'grow/weak', params: { courseId: x.courseId }, icon: <Sparkles size={16} /> })
          }
        }
        // 收藏
        for (const f of favs) {
          if (!kw || f.title.toLowerCase().includes(kw)) out.push({ id: 'fav:' + f.id, kind: 'favorite', title: f.title, desc: `${({ feature: '功能', question: '题目', knowledge: '知识点' } as Record<string, string>)[f.kind]}收藏`, path: f.kind === 'feature' ? f.refId : 'me/favorites', icon: <Star size={16} /> })
        }
        if (my === seq.current) setResults(out.filter((r) => kind === 'all' || r.kind === kind))
      } finally { if (my === seq.current) setBusy(false) }
    }, 160)
    return () => window.clearTimeout(t)
  }, [q, kind, questions, courses, wrongs, favs])

  const kinds: ('all' | ResultItem['kind'])[] = ['all', 'page', 'course', 'question', 'wrong', 'knowledge', 'favorite']
  return (
    <div className="page gsearch-page">
      <div className="sub-top">
        <button className="back-btn" onClick={() => back()}>‹ 返回</button>
        <div className="grow"><h1>全局搜索</h1><p className="subtitle">课程 · 题目 · 错题 · 知识点 · 功能页面 · 收藏</p></div>
      </div>
      <div className="search-bar">
        <Search size={18} className="search-ic" />
        <input className="search-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜课程、题目、错题、知识点或功能…" aria-label="全局搜索" autoFocus />
        {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="清空"><X size={16} /></button>}
      </div>
      <div className="seg-scroll" style={{ marginTop: 8 }}>
        {kinds.map((k) => <button key={k} className={`seg-chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>{k === 'all' ? '全部' : KIND_LABEL[k]}</button>)}
      </div>

      {!q.trim() && (
        <>
          {recent.length > 0 && (
            <>
              <div className="section-title"><span>最近访问</span><button className="link-btn" onClick={() => navigate('me/recents')}>全部</button></div>
              <div className="gsearch-quick">{recent.map((r, i) => <button key={i} className="gsearch-chip" onClick={() => navigate(r.path, r.params ?? {})}><Clock size={13} /> {r.title}</button>)}</div>
            </>
          )}
          <div className="section-title"><span>常用功能</span></div>
          <div className="gsearch-quick">{QUICK_ACTIONS.map((a) => <button key={a.id} className="gsearch-chip" onClick={() => navigate(a.path)}>{a.label}</button>)}</div>
          <div className="section-title"><span>全部功能页面</span></div>
        </>
      )}

      <div className="search-meta">{busy ? '搜索中…' : q.trim() ? `找到 ${results.length} 条结果` : `共 ${NAV_PAGES.length} 个页面入口`}</div>

      {results.length === 0 && !busy && (
        <div className="empty"><div className="empty-icon"><Search size={26} /></div><h3>没有找到匹配的内容</h3><p>换个关键词，或到「学习 → 题目搜索」按题型/课程筛选题目。</p></div>
      )}
      <div className="list">
        {results.map((r) => (
          <button key={r.id} className="list-row" onClick={() => navigate(r.path, r.params ?? {})}>
            <span className="icon-badge blue">{r.icon}</span>
            <div className="grow"><div className="title q-list-title">{r.title}</div><div className="sub">{KIND_LABEL[r.kind]} · {r.desc}</div></div>
            <ChevronRight size={16} className="chevron" />
          </button>
        ))}
      </div>
    </div>
  )
}

void Download; void Clock; void Bell; void titleOf; void primaryOf; void useMemo
