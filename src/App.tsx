import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home, BookOpen, Sparkles, BookX, User } from 'lucide-react'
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

export type Tab = 'home' | 'courses' | 'answer' | 'wrong' | 'me' | 'exam' | 'weak' | 'rewards' | 'adventure'

const NAV: { tab: Tab; label: string; icon: typeof Home }[] = [
  { tab: 'home', label: '首页', icon: Home },
  { tab: 'courses', label: '我的课程', icon: BookOpen },
  { tab: 'answer', label: '开始刷题', icon: Sparkles },
  { tab: 'wrong', label: '错题本', icon: BookX },
  { tab: 'me', label: '我的', icon: User },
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
  const [toast, setToast] = useState<string | null>(null)
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('gk-theme')
    if (saved === 'dark') return true
    if (saved === 'light') return false
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  })

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('gk-theme', dark ? 'dark' : 'light')
  }, [dark])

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

  const go = (t: Tab, courseId: string | null = null, _section?: string) => {
    if (t === 'rewards') { setTab('rewards'); window.scrollTo({ top: 0 }); return }
    if (t === 'adventure') {
      if (typeof courseId === 'string' && courseId) { setAdvSub(courseId as AdventureSub); setAdvCourseId(null) }
      else if (courseId && typeof courseId === 'object') { setAdvSub((courseId as any).sub ?? 'home'); setAdvCourseId((courseId as any).courseId ?? null) }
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

  const courseCount = useLiveQuery(() => db.courses.count(), [], 0)

  return (
    <div className="app-shell">
      <aside className="side-nav">
        <div className="side-brand">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
          <div>
            <div className="name">广开智能答题助手</div>
            <div className="en">Open University AI Assistant</div>
          </div>
        </div>
        <nav>
          {NAV.map((n) => (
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
          v0.9.0
          <br />
          共 {courseCount} 门课程 · 数据保存在本机
        </div>
      </aside>

      <div className="main-area">
        {tab === 'home' && <HomePage go={go} />}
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
