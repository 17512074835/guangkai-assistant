import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home, BookOpen, Sparkles, BookX, User, Search, BarChart3, Settings } from 'lucide-react'
import { db, importBackup } from './db'
import { HomePage } from './pages/HomePage'
import { CoursesPage } from './pages/CoursesPage'
import { CourseDetailPage } from './pages/CourseDetailPage'
import { AnswerPage } from './pages/AnswerPage'
import { WrongBookPage } from './pages/WrongBookPage'
import { MePage } from './pages/MePage'
import { ExamPage } from './pages/ExamPage'
import { WeakAnalysisPage } from './pages/WeakAnalysisPage'
import { RewardsPage } from './components/Rewards'
import { AdventureHome, PetPage, ChallengePage } from './pages/AdventurePages'
import { AdventureMapPage, MedalsPage, DressPage, AiPartnerPage, YearReportPage } from './pages/AdventureMorePages'
import type { AdventureSub } from './pages/AdventurePages'
import { lazy, Suspense } from 'react'
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const StatsPage = lazy(() => import('./pages/StatsPage').then((m) => ({ default: m.StatsPage })))
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })))
const QualityPages = lazy(() => import('./pages/QualityPages').then((m) => ({ default: m.QualityPages })))
const ReviewCenterPage = lazy(() => import('./pages/ReviewCenterPage').then((m) => ({ default: m.ReviewCenterPage })))
import { APP_VERSION } from './version'
import { loadPrefs, savePrefs, normalizePrefs, applyPrefs, resolveDark, systemDark, type Prefs } from './lib/prefs'

export type Tab = 'home' | 'courses' | 'answer' | 'wrong' | 'me' | 'exam' | 'weak' | 'rewards' | 'adventure' | 'settings' | 'stats' | 'search' | 'quality' | 'review'

const NAV: { tab: Tab; label: string; icon: typeof Home }[] = [
  { tab: 'home', label: '首页', icon: Home },
  { tab: 'courses', label: '我的课程', icon: BookOpen },
  { tab: 'answer', label: '开始刷题', icon: Sparkles },
  { tab: 'wrong', label: '错题本', icon: BookX },
  { tab: 'me', label: '我的', icon: User },
]

const DESK_NAV: { tab: Tab; label: string; icon: typeof Home }[] = [
  ...NAV,
  { tab: 'search', label: '题目搜索', icon: Search },
  { tab: 'stats', label: '学习数据', icon: BarChart3 },
  { tab: 'settings', label: '设置', icon: Settings },
]

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null)
  const [answerCourseId, setAnswerCourseId] = useState<string | null>(null)
  const [examCourseId, setExamCourseId] = useState<string | null>(null)
  const [weakCourseId, setWeakCourseId] = useState<string | null>(null)
  const [kpRequest, setKpRequest] = useState<{ courseId: string; knowledgePoint: string; seq: number } | null>(null)
  const [advSub, setAdvSub] = useState<AdventureSub>('home')
  const [advCourseId, setAdvCourseId] = useState<string | null>(null)
  const [qualityArg, setQualityArg] = useState<any>({ sub: 'home' })
  const [reviewQuestionId, setReviewQuestionId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs())
  const [sysDark, setSysDark] = useState<boolean>(() => systemDark())
  const dark = resolveDark(prefs, sysDark)

  // 系统主题变化时跟随（仅 theme = system 时有效果）
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = () => setSysDark(mq.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  // 设置应用到 <html>（主题 / 字号 / 动画 / 行距 / 首页布局 / 宠物开关）
  useEffect(() => {
    applyPrefs(prefs, sysDark)
    savePrefs(prefs)
  }, [prefs, sysDark])

  /** v1.1：升级后首次启动自动跑一次全量质检（只写质量状态，不改答案/选项/解析），让损坏题从一开始就被隔离。
   *  题库存量可能来自异步载入的内置题库，所以轮询等待题目出现（最多约 20 秒）。 */
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        if (localStorage.getItem('gk-quality-audit-v1')) return
        for (let i = 0; i < 40 && !cancelled; i++) {
          const n = await db.questions.count()
          if (n > 0) {
            const { runQualityAudit } = await import('./db/quality')
            if (cancelled) return
            await runQualityAudit()
            if (cancelled) return
            localStorage.setItem('gk-quality-audit-v1', '1')
            window.dispatchEvent(new CustomEvent('gk-quality-audited'))
            return
          }
          await new Promise((r) => setTimeout(r, 500))
        }
      } catch { /* 质检失败不阻塞使用，可手动在题库质量管理里重跑 */ }
    }
    void run()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2400)
    return () => clearTimeout(t)
  }, [toast])

  const notify = (msg: string) => setToast(msg)

  /** 手机端首次打开：自动从随应用发布的内置题库载入 8 门课（每个设备只自动尝试一次） */
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        if (localStorage.getItem('gk-builtin-autoloaded')) return
        const count = await db.courses.count()
        if (count > 0) {
          localStorage.setItem('gk-builtin-autoloaded', '1')
          return
        }
        notify('正在载入内置题库…')
        const res = await fetch(`${import.meta.env.BASE_URL}builtin-backup.json`)
        if (!res.ok) return
        const parsed = await res.json()
        if (cancelled) return
        const r = await importBackup(parsed)
        localStorage.setItem('gk-builtin-autoloaded', '1')
        notify(`已载入内置题库：${r.addedCourses} 门课 · ${r.addedQuestions} 题`)
      } catch {
        /* 首次载入失败不阻塞使用，之后可在「我的」里手动一键载入 */
      }
    }
    run()
    return () => { cancelled = true }
  }, [])

  const go = (t: Tab, courseId: any = null, _section?: string) => {
    if (t === 'rewards') { setTab('rewards'); window.scrollTo({ top: 0 }); return }
    if (t === 'quality') { setQualityArg(typeof courseId === 'object' && courseId ? courseId : { sub: 'home' }); setTab('quality'); window.scrollTo({ top: 0 }); return }
    if (t === 'review') { setReviewQuestionId(typeof courseId === 'string' ? courseId : (courseId?.questionId ?? null)); setTab('review'); window.scrollTo({ top: 0 }); return }
    if (t === 'adventure') {
      if (typeof courseId === 'string' && courseId) { setAdvSub(courseId as AdventureSub); setAdvCourseId(null) }
      else if (courseId && typeof courseId === 'object') { setAdvSub(courseId.sub ?? 'home'); setAdvCourseId(courseId.courseId ?? null) }
      setTab('adventure'); window.scrollTo({ top: 0 }); return
    }
    // 「我的奖励」入口：go('me', 'rewards') 直接打开奖励页
    if (t === 'me' && courseId === 'rewards') { setTab('rewards'); window.scrollTo({ top: 0 }); return }
    if (t === 'answer' && courseId !== null) setAnswerCourseId(courseId)
    if (t === 'exam') { setExamCourseId(courseId); setTab(t); window.scrollTo({ top: 0 }); return }
    if (t === 'weak') { setWeakCourseId(courseId); setTab(t); window.scrollTo({ top: 0 }); return }
    setTab(t)
    if (t === 'courses') setSelectedCourseId(courseId)
    window.scrollTo({ top: 0 })
  }

  // 兼容「我的」页里的 dark/setDark（手动切换 = 固定浅色/深色，不再跟随系统）
  const setDark = (v: boolean) => setPrefs((p) => normalizePrefs({ ...p, theme: v ? 'dark' : 'light' }))

  const courseCount = useLiveQuery(() => db.courses.count(), [], 0)

  return (
    <div className={`app-shell ${tab === 'adventure' ? 'adv-mode' : ''}`} data-adv={tab === 'adventure' ? 'on' : 'off'}>
      <aside className="side-nav">
        <div className="side-brand">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
          <div>
            <div className="name">广开智能答题助手</div>
            <div className="en">Open University AI Assistant</div>
          </div>
        </div>
        <nav>
          {DESK_NAV.map((n) => (
            <button
              key={n.tab}
              className={tab === n.tab ? 'active' : ''}
              onClick={() => go(n.tab)}
            >
              <n.icon size={19} />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          v{APP_VERSION}
          <br />
          共 {courseCount} 门课程 · 数据保存在本机
        </div>
      </aside>

      <div className="main-area">
        <div key={tab} className="tab-transition">
        {tab === 'home' && <HomePage go={go} prefs={prefs} notify={notify} />}
        {tab === 'courses' &&
          (selectedCourseId ? (
            <CourseDetailPage
              courseId={selectedCourseId}
              onBack={() => setSelectedCourseId(null)}
              notify={notify}
              onWeakAnalysis={(id) => go('weak', id)}
            />
          ) : (
            <CoursesPage onOpen={(id) => setSelectedCourseId(id)} notify={notify} />
          ))}
        {tab === 'answer' && (
          <AnswerPage
            initialCourseId={answerCourseId}
            onCourseChange={setAnswerCourseId}
            kpRequest={kpRequest}
            onKpHandled={() => setKpRequest(null)}
            onStartExam={(courseId) => go('exam', courseId)}
          />
        )}
        {tab === 'wrong' && <WrongBookPage go={go} />}
        {tab === 'exam' && <ExamPage initialCourseId={examCourseId} />}
        {tab === 'weak' && weakCourseId && (
          <WeakAnalysisPage
            courseId={weakCourseId}
            onBack={() => { setTab('courses'); setSelectedCourseId(weakCourseId) }}
            onPractice={(courseId, knowledgePoint) => {
              setKpRequest({ courseId, knowledgePoint, seq: Date.now() })
              setTab('answer')
            }}
          />
        )}
        {tab === 'me' && <MePage dark={dark} setDark={setDark} notify={notify} go={go} />}
        {tab === 'rewards' && <RewardsPage onBack={() => go('home')} />}
        {tab === 'settings' && <Suspense fallback={<div className="page"><div className="card muted center">加载设置…</div></div>}><SettingsPage onBack={() => go('home')} notify={notify} /></Suspense>}
        {tab === 'stats' && <Suspense fallback={<div className="page"><div className="card muted center">正在统计…</div></div>}><StatsPage onBack={() => go('home')} go={go} /></Suspense>}
        {tab === 'search' && <Suspense fallback={<div className="page"><div className="card muted center">加载搜索…</div></div>}><SearchPage onBack={() => go('home')} go={go} /></Suspense>}
        {tab === 'quality' && (qualityArg?.sub === 'review'
          ? <Suspense fallback={<div className="page"><div className="card muted center">加载答案审核中心…</div></div>}><ReviewCenterPage go={go} notify={notify} questionId={qualityArg?.questionId ?? null} /></Suspense>
          : <Suspense fallback={<div className="page"><div className="card muted center">加载题库质量管理…</div></div>}><QualityPages sub={qualityArg?.sub ?? 'home'} initialFilter={qualityArg?.filter} initialCourseId={qualityArg?.courseId} go={go} notify={notify} /></Suspense>)}
        {tab === 'review' && <Suspense fallback={<div className="page"><div className="card muted center">加载答案审核中心…</div></div>}><ReviewCenterPage go={go} notify={notify} questionId={reviewQuestionId} /></Suspense>}
        {tab === 'adventure' && (
          advSub === 'pet' ? <PetPage onBack={() => go('adventure', 'home')} /> :
          advSub === 'challenge' ? <ChallengePage onBack={() => go('adventure', 'home')} /> :
          advSub === 'map' && advCourseId ? (
            <AdventureMapPage
              courseId={advCourseId}
              onBack={() => go('adventure', 'home')}
              onPractice={(cid, levelKey) => { try { sessionStorage.setItem('gk-adv-level', JSON.stringify({ courseId: cid, levelKey })) } catch { /* ignore */ } go('answer', cid) }}
            />
          ) :
          advSub === 'medals' ? <MedalsPage onBack={() => go('adventure', 'home')} /> :
          advSub === 'dress' ? <DressPage onBack={() => go('adventure', 'home')} /> :
          advSub === 'ai' ? <AiPartnerPage onBack={() => go('adventure', 'home')} notify={notify} /> :
          advSub === 'report' ? <YearReportPage onBack={() => go('adventure', 'home')} /> :
          <AdventureHome go={go} />
        )}
        </div>

        <nav className="tabbar" aria-label="主导航">
          {NAV.map((n) => (
            <button
              key={n.tab}
              className={tab === n.tab ? 'active' : ''}
              onClick={() => go(n.tab)}
              aria-current={tab === n.tab ? 'page' : undefined}
            >
              <n.icon size={22} />
              {n.label}
            </button>
          ))}
        </nav>
      </div>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
